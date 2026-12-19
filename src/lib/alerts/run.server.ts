import process from "node:process";
import { listingMatches, pickAlertListings, type AlertHit } from "./criteria";
import { listingUrl, renderAlertEmail } from "./email";
import { json } from "./respond";
import { alertsSiteUrl, resendConfigured, sendAlertEmail } from "./resend.server";
import { secretsMatch } from "./session";
import {
  claimSearch,
  listActiveSearches,
  listSentPrices,
  markChecked,
  markEmailed,
  releaseSearch,
  type SavedSearch,
} from "./store.server";
import { sparkIsConfigured, sparkMatchAlerts } from "../spark.server";

type SearchRun = {
  id: string;
  email: string;
  wouldSend: number;
  subject: string | null;
  listings: Array<{
    id: string;
    address: string;
    city: string;
    price: number;
    reason: AlertHit["reason"];
    url: string;
  }>;
  status: "emailed" | "empty" | "skipped" | "failed" | "preview";
};

function databaseUrlSet(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim());
}

async function hitsFor(search: SavedSearch): Promise<AlertHit[] | null> {
  const rows = await sparkMatchAlerts(search, search.lastSentAt);
  if (!rows) return null;
  const filtered = rows.filter((listing) => listingMatches(listing, search));
  const sent = await listSentPrices(search.id);
  return pickAlertListings({ listings: filtered, sent, lastSentAt: search.lastSentAt });
}

function previewListings(hits: AlertHit[], site: string): SearchRun["listings"] {
  return hits.map((hit) => ({
    id: hit.listing.id,
    address: hit.listing.address,
    city: hit.listing.city,
    price: hit.listing.price,
    reason: hit.reason,
    url: listingUrl(site, hit.listing),
  }));
}

export async function runAlertCron(dryRun: boolean): Promise<{
  ok: boolean;
  error?: string;
  dryRun: boolean;
  searches: number;
  emailed: number;
  empty: number;
  failed: number;
  results: SearchRun[];
}> {
  const empty = {
    ok: false,
    dryRun,
    searches: 0,
    emailed: 0,
    empty: 0,
    failed: 0,
    results: [] as SearchRun[],
  };
  if (!databaseUrlSet()) {
    console.error("[alerts] cron skipped: DATABASE_URL is not set");
    return { ...empty, error: "Database is not configured." };
  }
  if (!dryRun && !resendConfigured()) {
    console.error("[alerts] cron skipped: RESEND_API_KEY is not set");
    return { ...empty, error: "Email is not configured." };
  }
  if (!sparkIsConfigured()) {
    console.error("[alerts] cron skipped: SPARK_API_TOKEN / SPARK_API_KEY is not set");
    return { ...empty, error: "Spark is not configured." };
  }
  const searches = await listActiveSearches();
  if (!searches) return { ...empty, error: "Database is not available." };

  const site = alertsSiteUrl();
  const results: SearchRun[] = [];
  let emailed = 0;
  let quiet = 0;
  let failed = 0;

  for (const search of searches) {
    if (!dryRun) {
      const claimed = await claimSearch(search.id);
      if (!claimed) {
        results.push({
          id: search.id,
          email: search.email,
          wouldSend: 0,
          subject: null,
          listings: [],
          status: "skipped",
        });
        continue;
      }
    }
    const hits = await hitsFor(search);
    if (!hits) {
      if (!dryRun) await releaseSearch(search.id);
      failed += 1;
      results.push({
        id: search.id,
        email: search.email,
        wouldSend: 0,
        subject: null,
        listings: [],
        status: "failed",
      });
      continue;
    }
    const listings = previewListings(hits, site);
    if (hits.length === 0) {
      if (!dryRun) await markChecked(search.id);
      quiet += 1;
      results.push({
        id: search.id,
        email: search.email,
        wouldSend: 0,
        subject: null,
        listings: [],
        status: "empty",
      });
      continue;
    }
    const unsubscribeUrl = `${site}/alerts/unsubscribe?token=${encodeURIComponent(search.unsubscribeToken)}`;
    const message = renderAlertEmail({
      name: search.name,
      criteria: search,
      hits,
      unsubscribeUrl,
      siteUrl: site,
    });
    if (dryRun) {
      results.push({
        id: search.id,
        email: search.email,
        wouldSend: hits.length,
        subject: message.subject,
        listings,
        status: "preview",
      });
      continue;
    }
    const sent = await sendAlertEmail({
      to: search.email,
      subject: message.subject,
      html: message.html,
      text: message.text,
      unsubscribeUrl,
    });
    if (!sent.ok) {
      await releaseSearch(search.id);
      failed += 1;
      results.push({
        id: search.id,
        email: search.email,
        wouldSend: hits.length,
        subject: message.subject,
        listings,
        status: "failed",
      });
      if (sent.reason === "not_configured") break;
      continue;
    }
    await markEmailed(
      search.id,
      hits.map((hit) => ({ listingKey: hit.listing.id, price: hit.listing.price })),
    );
    emailed += 1;
    console.log(`[alerts] emailed search ${search.id} (${hits.length} listings)`);
    results.push({
      id: search.id,
      email: search.email,
      wouldSend: hits.length,
      subject: message.subject,
      listings,
      status: "emailed",
    });
  }

  return { ok: true, dryRun, searches: searches.length, emailed, empty: quiet, failed, results };
}

function cronAuthorized(request: Request): boolean {
  const expected = [process.env.CRON_SECRET?.trim(), process.env.ALERTS_API_SECRET?.trim()].filter(
    (value): value is string => Boolean(value),
  );
  if (!expected.length) return false;
  const auth = request.headers.get("authorization") ?? "";
  const bearer = /^bearer\s+/i.test(auth) ? auth.replace(/^bearer\s+/i, "").trim() : "";
  const header = request.headers.get("x-alerts-secret");
  return [bearer, header].some((provided) =>
    expected.some((secret) => secretsMatch(provided, secret)),
  );
}

export async function handleCron(request: Request): Promise<Response> {
  if (!process.env.CRON_SECRET?.trim() && !process.env.ALERTS_API_SECRET?.trim()) {
    console.error("[alerts] cron skipped: CRON_SECRET and ALERTS_API_SECRET are not set");
    return json({ ok: false, error: "Cron is not configured." }, 503);
  }
  if (!cronAuthorized(request)) return json({ ok: false, error: "Unauthorized." }, 401);
  const dryRun = new URL(request.url).searchParams.get("dry") === "1";
  // 200 even when a dependency is missing so Vercel does not retry the cron all day.
  return json(await runAlertCron(dryRun));
}
