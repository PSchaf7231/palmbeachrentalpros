import process from "node:process";
import { json } from "../alerts/respond";
import {
  LEAD_SOURCES,
  SMS_CONSENT_TEXT,
  inferCriteria,
  leadTier,
  rentalLeadSchema,
  type InferredCriteria,
  type RentalLeadInput,
} from "./shared";

const PHONE_FALLBACK =
  "We couldn't send that just now. Please call or text Paul at (561) 255-7285 and he'll set it up for you.";

function siteUrl(): string {
  return (process.env.ALERTS_SITE_URL?.trim() || "https://palmbeachrentalpros.com").replace(
    /\/$/,
    "",
  );
}

function e164(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length === 10 ? `+1${digits}` : `+${digits}`;
}

function splitName(name: string) {
  const parts = name.trim().split(/\s+/);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** The exact JSON HighLevel receives. Exported for tests and documentation. */
export function buildWebhookPayload(lead: RentalLeadInput, now = new Date()) {
  const base = siteUrl();
  const inferredCriteria: InferredCriteria = inferCriteria(lead.viewedListings, lead.activeFilters);
  const tier = leadTier(lead.qualifiers);
  const viewedListings = lead.viewedListings.map((v) => ({
    address: v.address,
    city: v.city,
    monthlyRent: v.rent,
    beds: v.beds ?? null,
    baths: v.baths ?? null,
    propertyType: v.propertyType ?? null,
    url: `${base}${v.path}`,
    viewedAt: v.viewedAt,
  }));
  const { firstName, lastName } = splitName(lead.name);
  const summary = viewedListings.length
    ? viewedListings
        .map((v) => `${v.address}, ${v.city} - ${money(v.monthlyRent)}/mo - ${v.url}`)
        .join("\n")
    : "No listings viewed yet (saved search).";
  return {
    name: lead.name,
    firstName,
    lastName,
    email: lead.email.toLowerCase(),
    phone: e164(lead.phone),
    smsConsent: lead.smsConsent,
    smsConsentText: lead.smsConsent ? SMS_CONSENT_TEXT : null,
    qualifiers: { ...lead.qualifiers },
    leadTier: tier,
    viewedListings,
    viewedListingsSummary: summary,
    inferredCriteria: {
      cities: inferredCriteria.cities,
      minBeds: inferredCriteria.minBeds ?? null,
      maxBeds: inferredCriteria.maxBeds ?? null,
      minRent: inferredCriteria.minRent ?? null,
      maxRent: inferredCriteria.maxRent ?? null,
    },
    activeFilters: lead.activeFilters,
    pageUrl: `${base}${lead.pagePath.startsWith("/") ? lead.pagePath : "/"}`,
    utm_source: lead.utm.utm_source ?? null,
    utm_medium: lead.utm.utm_medium ?? null,
    utm_campaign: lead.utm.utm_campaign ?? null,
    utm_term: lead.utm.utm_term ?? null,
    utm_content: lead.utm.utm_content ?? null,
    source: LEAD_SOURCES[lead.source],
    tags: ["pbrp-rental-lead", `pbrp-${tier}`],
    submittedAt: now.toISOString(),
  };
}

export type WebhookPayload = ReturnType<typeof buildWebhookPayload>;

/** Best effort: start BeachesMLS email alerts. Never blocks the lead. */
async function startAlerts(
  payload: WebhookPayload,
): Promise<"created" | "existing" | "skipped" | "failed"> {
  if (!process.env.DATABASE_URL?.trim() && !process.env.POSTGRES_URL?.trim()) return "skipped";
  try {
    const { createSavedSearch } = await import("../alerts/create.server");
    const c = payload.inferredCriteria;
    const result = await createSavedSearch({
      name: payload.name,
      email: payload.email,
      phone: payload.phone,
      criteria: {
        cities: c.cities,
        zips: [],
        minBeds: c.minBeds ?? undefined,
        maxBeds: c.maxBeds ?? undefined,
        minPrice: c.minRent ?? undefined,
        maxPrice: c.maxRent ?? undefined,
        propertyType: "rent",
      },
      source: payload.source.includes("popup") ? "popup" : "saved-search",
      rateLimit: true,
    });
    if (!result.ok) return "failed";
    return result.existing ? "existing" : "created";
  } catch (error) {
    console.error(`[rental-lead] alerts failed: ${(error as Error)?.message ?? "unknown"}`);
    return "failed";
  }
}

export async function postRentalLead(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid request." }, 400);
  }
  const parsed = rentalLeadSchema.safeParse(raw);
  if (!parsed.success) {
    return json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Please check the form." },
      400,
    );
  }
  // Honeypot filled in: answer like a success so bots learn nothing, send nothing.
  if (parsed.data.website) return json({ ok: true });

  const webhook = process.env.GHL_WEBHOOK_URL?.trim();
  if (!webhook) {
    console.error("[rental-lead] GHL_WEBHOOK_URL is not set");
    return json({ ok: false, error: PHONE_FALLBACK }, 503);
  }

  const payload = buildWebhookPayload(parsed.data);
  try {
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error(`[rental-lead] webhook returned HTTP ${res.status}`);
      return json({ ok: false, error: PHONE_FALLBACK }, 502);
    }
  } catch (error) {
    console.error(`[rental-lead] webhook failed: ${(error as Error)?.message ?? "network error"}`);
    return json({ ok: false, error: PHONE_FALLBACK }, 502);
  }

  const alerts = await startAlerts(payload);
  return json({ ok: true, leadTier: payload.leadTier, alerts });
}
