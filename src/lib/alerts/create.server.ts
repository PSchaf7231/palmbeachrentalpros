import process from "node:process";
import {
  criteriaFromSearch,
  describeCriteria,
  looseCriteriaFromProperty,
  normalizeCriteria,
  type AlertCriteria,
} from "./criteria";
import { pushSavedSearchToHighLevel } from "./highlevel.server";
import { json } from "./respond";
import { alertApiSchema, saveSearchSchema } from "./schema";
import { newToken, secretsMatch } from "./session";
import {
  findDuplicate,
  insertSearch,
  recentSearchCount,
  setHighLevel,
  type SavedSearch,
} from "./store.server";
import { sparkFindProperty, sparkIsConfigured } from "../spark.server";

export type CreateOutcome =
  | { ok: true; id: string; existing: boolean; highlevel: "ok" | "skipped" | "failed" }
  | { ok: false; status: number; error: string };

function safeSource(value: string | undefined, fallback: string): string {
  const cleaned = (value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9_.:-]/g, "")
    .slice(0, 40);
  return cleaned || fallback;
}

async function syncHighLevel(row: SavedSearch, note: string): Promise<"ok" | "skipped" | "failed"> {
  if (row.highlevelStatus === "ok" && row.highlevelContactId) return "ok";
  const result = await pushSavedSearchToHighLevel({
    name: row.name,
    email: row.email,
    phone: row.phone,
    city: row.cities[0],
    postalCode: row.zips[0],
    note,
  });
  await setHighLevel(row.id, result.status, result.contactId ?? row.highlevelContactId);
  return result.status;
}

export async function createSavedSearch(input: {
  name: string;
  email: string;
  phone: string | null;
  criteria: AlertCriteria;
  source: string;
  rateLimit: boolean;
}): Promise<CreateOutcome> {
  const email = input.email.trim().toLowerCase();
  const criteria = normalizeCriteria(input.criteria);
  const existing = await findDuplicate(email, criteria);
  if (existing) {
    const highlevel = await syncHighLevel(
      existing,
      [
        "Listing alert confirmed again on palmbeachrentalpros.com",
        describeCriteria(existing),
        `Search id: ${existing.id}`,
      ].join("\n"),
    );
    return { ok: true, id: existing.id, existing: true, highlevel };
  }
  if (!process.env.DATABASE_URL?.trim() && !process.env.POSTGRES_URL?.trim()) {
    return {
      ok: false,
      status: 503,
      error: "Listing alerts aren't available right now. Please call Paul.",
    };
  }
  if (input.rateLimit) {
    const recent = await recentSearchCount(email);
    if (recent != null && recent >= 5) {
      return {
        ok: false,
        status: 429,
        error: "Too many saves from this email. Try again in an hour, or call Paul.",
      };
    }
  }
  const row = await insertSearch({
    name: input.name.trim(),
    email,
    phone: input.phone?.trim() || null,
    criteria,
    source: input.source,
    token: newToken(),
    consentAt: new Date().toISOString(),
  });
  if (!row) {
    return {
      ok: false,
      status: 503,
      error: "Listing alerts aren't available right now. Please call Paul.",
    };
  }
  const highlevel = await syncHighLevel(
    row,
    [
      "Listing alert saved on palmbeachrentalpros.com",
      describeCriteria(row),
      `Search id: ${row.id}`,
      `Source: ${row.source}`,
    ].join("\n"),
  );
  return { ok: true, id: row.id, existing: false, highlevel };
}

function blank(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export async function postAlertRequest(request: Request): Promise<Response> {
  const secret = process.env.ALERTS_API_SECRET?.trim();
  if (!secret) return json({ ok: false, error: "Alerts API is not configured." }, 503);
  if (!secretsMatch(request.headers.get("x-alerts-secret"), secret)) {
    return json({ ok: false, error: "Unauthorized." }, 401);
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid request." }, 400);
  }
  const parsed = alertApiSchema.safeParse(raw);
  if (!parsed.success) {
    return json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Please check the request." },
      400,
    );
  }
  const data = parsed.data;
  const mls = blank(data.property?.mlsNumber) || blank(data.mlsNumber);
  const address = blank(data.property?.address) || blank(data.address);
  let criteria: AlertCriteria | null = data.criteria
    ? normalizeCriteria({
        cities: data.criteria.cities,
        zips: data.criteria.zips,
        minBeds: data.criteria.minBeds,
        maxBeds: data.criteria.maxBeds,
        minBaths: data.criteria.minBaths,
        maxBaths: data.criteria.maxBaths,
        minPrice: data.criteria.minPrice,
        maxPrice: data.criteria.maxPrice,
        propertyType: data.criteria.propertyType,
        sourceProperty: mls || address,
      })
    : null;
  if (!criteria) {
    if (!sparkIsConfigured())
      return json({ ok: false, error: "Listing search is not configured." }, 503);
    const listing = await sparkFindProperty({ mlsNumber: mls, address });
    if (listing === "unavailable") {
      return json({ ok: false, error: "Listing search is unavailable right now." }, 503);
    }
    if (!listing)
      return json({ ok: false, error: "No listing matched that MLS number or address." }, 404);
    criteria = looseCriteriaFromProperty(listing);
  }
  const result = await createSavedSearch({
    name: data.name,
    email: data.email,
    phone: blank(data.phone) ?? null,
    criteria,
    source: safeSource(blank(data.source), "api"),
    rateLimit: false,
  });
  if (!result.ok) return json({ ok: false, error: result.error }, result.status);
  return json({ ok: true, id: result.id, existing: result.existing, highlevel: result.highlevel });
}

export async function postSaveRequest(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid request." }, 400);
  }
  const parsed = saveSearchSchema.safeParse(raw);
  if (!parsed.success) {
    return json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Please check the form." },
      400,
    );
  }
  if (parsed.data.website) return json({ ok: true });
  const result = await createSavedSearch({
    name: parsed.data.name,
    email: parsed.data.email,
    phone: parsed.data.phone,
    criteria: criteriaFromSearch({
      mode: parsed.data.mode,
      area: blank(parsed.data.area),
      minBeds: parsed.data.minBeds,
      maxBeds: parsed.data.maxBeds,
      minBaths: parsed.data.minBaths,
      maxBaths: parsed.data.maxBaths,
      minPrice: parsed.data.minPrice,
      maxPrice: parsed.data.maxPrice,
    }),
    source: "search",
    rateLimit: true,
  });
  if (!result.ok) return json({ ok: false, error: result.error }, result.status);
  return json({ ok: true });
}
