import process from "node:process";

const BASE = "https://services.leadconnectorhq.com";
const LOCATION_DEFAULT = "IKnfpk7gJJJP5vsYdVt2";
const TAG = "pbrp-alert";

export type HighLevelPush = { status: "ok" | "skipped" | "failed"; contactId: string | null };

function token(): string | null {
  return process.env.HIGHLEVEL_API_TOKEN?.trim() || process.env.GHL_API_KEY?.trim() || null;
}

function locationId(): string {
  return process.env.HIGHLEVEL_LOCATION_ID?.trim() || LOCATION_DEFAULT;
}

export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  const digits = input.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  const trimmed = input.trim();
  return trimmed || null;
}

function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? name.trim(), lastName: parts.slice(1).join(" ") };
}

async function ghl(path: string, body: unknown): Promise<Response> {
  const key = token();
  if (!key) throw new Error("missing token");
  return fetch(`${BASE}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      Version: "2021-07-28",
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12_000),
  });
}

/**
 * Upsert a contact on the PB Real Estate Pros location, tag it pbrp-alert,
 * and attach the search criteria as a note. Tags are added with the add-tags
 * call so an existing contact does not lose its other tags.
 */
export async function pushSavedSearchToHighLevel(input: {
  name: string;
  email: string;
  phone: string | null;
  city?: string;
  postalCode?: string;
  note: string;
}): Promise<HighLevelPush> {
  if (!token()) return { status: "skipped", contactId: null };
  const { firstName, lastName } = splitName(input.name);
  const phone = normalizePhone(input.phone);
  const body: Record<string, string> = {
    locationId: locationId(),
    firstName,
    name: input.name.trim(),
    email: input.email,
    source: "palmbeachrentalpros.com alerts",
    country: "US",
  };
  if (lastName) body.lastName = lastName;
  if (phone) body.phone = phone;
  if (input.city) body.city = input.city;
  if (input.postalCode) body.postalCode = input.postalCode;

  try {
    const upsert = await ghl("/contacts/upsert", body);
    const upsertText = await upsert.text();
    if (!upsert.ok) {
      console.error(
        `[alerts] HighLevel upsert failed HTTP ${upsert.status} ${upsertText.slice(0, 300)}`,
      );
      return { status: "failed", contactId: null };
    }
    let contactId: string | null = null;
    try {
      const parsed = JSON.parse(upsertText) as { contact?: { id?: string } };
      contactId = parsed.contact?.id ?? null;
    } catch {
      contactId = null;
    }
    if (!contactId) {
      console.error("[alerts] HighLevel upsert returned no contact id");
      return { status: "failed", contactId: null };
    }

    const tagged = await ghl(`/contacts/${encodeURIComponent(contactId)}/tags`, { tags: [TAG] });
    if (!tagged.ok) {
      const detail = await tagged.text().catch(() => "");
      console.error(`[alerts] HighLevel tag failed HTTP ${tagged.status} ${detail.slice(0, 200)}`);
      return { status: "failed", contactId };
    }

    const noted = await ghl(`/contacts/${encodeURIComponent(contactId)}/notes`, {
      body: input.note.slice(0, 5000),
    });
    if (!noted.ok) {
      const detail = await noted.text().catch(() => "");
      console.error(`[alerts] HighLevel note failed HTTP ${noted.status} ${detail.slice(0, 200)}`);
      return { status: "failed", contactId };
    }
    return { status: "ok", contactId };
  } catch (error) {
    console.error(
      "[alerts] HighLevel request failed",
      error instanceof Error ? error.message : "error",
    );
    return { status: "failed", contactId: null };
  }
}
