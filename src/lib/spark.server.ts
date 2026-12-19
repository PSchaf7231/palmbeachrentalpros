import process from "node:process";
import type { AlertCriteria, AlertListing } from "./alerts/criteria";
import { buildSparkFilter, streetFilter } from "./alerts/criteria";
import { sparkFilterForMode, type Listing, type SearchParams, type SearchResult } from "./listings";

// Server-only Spark client using the RESO Web API (OData) on
// replication.sparkapi.com — the same endpoint/auth the Hobson site uses
// successfully with this key. The key is never logged or returned.
const BASE = process.env.SPARK_API_BASE || "https://replication.sparkapi.com/Version/3/Reso/OData";
const PAGE_SIZE = 24;
const SELECT = [
  "ListingKey",
  "ListingId",
  "ListPrice",
  "StandardStatus",
  "BedroomsTotal",
  "BathroomsTotalInteger",
  "LivingArea",
  "StreetNumber",
  "StreetName",
  "StreetSuffix",
  "UnitNumber",
  "City",
  "StateOrProvince",
  "PostalCode",
  "PublicRemarks",
  "PropertyType",
  "PropertySubType",
  "ListAgentFirstName",
  "ListAgentLastName",
  "ListOfficeName",
  "ModificationTimestamp",
].join(",");

type Reso = Record<string, unknown> & { Media?: Array<{ MediaURL?: string; Order?: number }> };
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const numv = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

function toListing(r: Reso): Listing {
  const media = Array.isArray(r.Media)
    ? [...r.Media].sort((a, b) => (a.Order ?? 0) - (b.Order ?? 0))
    : [];
  const urls = media.map((m) => m.MediaURL).filter(Boolean) as string[];
  const street = [
    r.StreetNumber,
    r.StreetName,
    r.StreetSuffix,
    r.UnitNumber ? `#${r.UnitNumber}` : null,
  ]
    .filter(Boolean)
    .join(" ")
    .trim();
  const agent = [r.ListAgentFirstName, r.ListAgentLastName].filter(Boolean).join(" ");
  return {
    id: String(r.ListingKey ?? ""),
    mlsNumber: str(r.ListingId),
    address: street || "Address withheld",
    city: str(r.City) ?? "",
    state: str(r.StateOrProvince),
    zip: str(r.PostalCode),
    price: numv(r.ListPrice) ?? 0,
    beds: numv(r.BedroomsTotal),
    baths: numv(r.BathroomsTotalInteger),
    sqft: numv(r.LivingArea),
    photoUrl: urls[0],
    photos: urls,
    remarks: str(r.PublicRemarks),
    listingBrokerage: str(r.ListOfficeName),
    listingAgent: agent || undefined,
    propertyType: str(r.PropertyType),
    standardStatus: str(r.StandardStatus),
  };
}

async function sparkGet(query: string): Promise<{ value?: Reso[] } | null> {
  const key = process.env.SPARK_API_TOKEN || process.env.SPARK_API_KEY;
  if (!key) {
    console.error("[spark] no SPARK_API_TOKEN / SPARK_API_KEY set");
    return null;
  }
  try {
    const res = await fetch(`${BASE}/Property?${query}`, {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    });
    if (!res.ok) {
      const body = (await res.text().catch(() => "")).slice(0, 500);
      console.error(`[spark] request failed: HTTP ${res.status} ${body}`);
      return null;
    }
    return await res.json();
  } catch (e) {
    console.error(`[spark] request failed: network error ${(e as Error)?.message ?? ""}`);
    return null;
  }
}

const enc = encodeURIComponent;

export async function sparkSearch(p: SearchParams & { page?: number }): Promise<SearchResult> {
  const f = ["StandardStatus eq 'Active'", sparkFilterForMode(p.mode)];
  f.push("CountyOrParish eq 'Palm Beach'");
  if (p.area) f.push(`City eq ${q(p.area)}`);
  const minBeds = p.minBeds ?? p.beds;
  if (minBeds) f.push(`BedroomsTotal ge ${Math.floor(minBeds)}`);
  if (p.maxBeds) f.push(`BedroomsTotal le ${Math.floor(p.maxBeds)}`);
  if (p.minBaths) f.push(`BathroomsTotalInteger ge ${Math.floor(p.minBaths)}`);
  if (p.maxBaths) f.push(`BathroomsTotalInteger le ${Math.floor(p.maxBaths)}`);
  if (p.minPrice) f.push(`ListPrice ge ${Math.floor(p.minPrice)}`);
  if (p.maxPrice) f.push(`ListPrice le ${Math.floor(p.maxPrice)}`);
  const skip = ((p.page ?? 1) - 1) * PAGE_SIZE;
  const json = await sparkGet(
    `$top=${PAGE_SIZE}&$skip=${skip}&$filter=${enc(f.join(" and "))}&$select=${enc(SELECT)}` +
      `&$expand=Media&$orderby=${enc("ModificationTimestamp desc,ListingKey desc")}`,
  );
  if (!json) return { status: "unavailable", listings: [] };
  return { status: "ok", listings: (json.value ?? []).map(toListing).filter((l) => l.id) };
}

export async function sparkListing(id: string): Promise<Listing | null> {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return null;
  const json = await sparkGet(
    `$top=1&$filter=${enc(`ListingKey eq ${q(id)}`)}&$select=${enc(SELECT)}&$expand=Media`,
  );
  const row = json?.value?.[0];
  return row ? toListing(row) : null;
}

const ALERT_SELECT = [SELECT, "OriginalEntryTimestamp"].join(",");

const ALERT_SELECT_FALLBACK = SELECT;

export function sparkIsConfigured(): boolean {
  return Boolean(process.env.SPARK_API_TOKEN?.trim() || process.env.SPARK_API_KEY?.trim());
}

function toAlertListing(r: Reso): AlertListing {
  const listing = toListing(r);
  return {
    id: listing.id,
    mlsNumber: listing.mlsNumber,
    address: listing.address,
    city: listing.city,
    state: listing.state,
    zip: listing.zip,
    price: listing.price,
    beds: listing.beds,
    baths: listing.baths,
    photoUrl: listing.photoUrl,
    listingBrokerage: listing.listingBrokerage,
    modifiedAt: str(r.ModificationTimestamp),
    enteredAt: str(r.OriginalEntryTimestamp),
    propertyType: str(r.PropertyType),
  };
}

function alertQuery(filter: string, select: string, top: number): string {
  return (
    `$top=${top}&$filter=${enc(filter)}&$select=${enc(select)}&$expand=Media` +
    `&$orderby=${enc("ModificationTimestamp desc,ListingKey desc")}`
  );
}

async function fetchAlertRows(
  filter: string,
  top: number,
): Promise<AlertListing[] | "unavailable"> {
  if (!sparkIsConfigured()) return "unavailable";
  let json = await sparkGet(alertQuery(filter, ALERT_SELECT, top));
  if (!json) json = await sparkGet(alertQuery(filter, ALERT_SELECT_FALLBACK, top));
  if (!json) return "unavailable";
  return (json.value ?? []).map(toAlertListing).filter((listing) => listing.id);
}

function preferAddressMatch(rows: AlertListing[], address: string): AlertListing | null {
  if (!rows.length) return null;
  const lower = address.toLowerCase();
  return (
    rows.find((row) => row.city && lower.includes(row.city.toLowerCase())) ??
    rows.find((row) => /lease/i.test(row.propertyType ?? "")) ??
    rows[0]
  );
}

/** Active rentals or sales that match a saved search. Null when Spark is unavailable. */
export async function sparkMatchAlerts(
  criteria: AlertCriteria,
  sinceIso: string | null,
): Promise<AlertListing[] | null> {
  const rows = await fetchAlertRows(buildSparkFilter(criteria, sinceIso), 30);
  return rows === "unavailable" ? null : rows;
}

/**
 * Find one property by MLS number (ListingId or ListingKey) or street address.
 * "unavailable" means the Spark key is missing or the request failed.
 */
export async function sparkFindProperty(input: {
  mlsNumber?: string;
  address?: string;
}): Promise<AlertListing | "unavailable" | null> {
  const mls = input.mlsNumber?.trim();
  if (mls) {
    const byId = await fetchAlertRows(`ListingId eq ${q(mls)}`, 1);
    if (byId === "unavailable") return "unavailable";
    if (byId[0]) return byId[0];
    if (/^[A-Za-z0-9_-]{1,40}$/.test(mls)) {
      const byKey = await fetchAlertRows(`ListingKey eq ${q(mls)}`, 1);
      if (byKey === "unavailable") return "unavailable";
      if (byKey[0]) return byKey[0];
    }
  }
  const address = input.address?.trim();
  if (!address) return null;
  const parsed = streetFilter(address);
  if (parsed) {
    const rows = await fetchAlertRows(parsed.clause, 5);
    if (rows === "unavailable") return "unavailable";
    const picked = preferAddressMatch(rows, address);
    if (picked) return picked;
  }
  const snippet = address.replace(/\s+/g, " ").trim().slice(0, 80);
  const loose = await fetchAlertRows(`contains(UnparsedAddress, ${q(snippet)})`, 5);
  if (loose === "unavailable") return "unavailable";
  return preferAddressMatch(loose, address);
}

/** Lightweight active inventory used by the dynamic listing sitemap. */
export async function sparkSitemapListings(limit = 5000): Promise<Listing[] | null> {
  const filter = enc(
    [
      "StandardStatus eq 'Active'",
      "CountyOrParish eq 'Palm Beach'",
      // Rentals only (same filter as rent mode), so for-sale homes stay out of sitemap.xml.
      sparkFilterForMode("rent"),
    ].join(" and "),
  );
  const select = enc(
    [
      "ListingKey",
      "ListingId",
      "ListPrice",
      "StreetNumber",
      "StreetName",
      "StreetSuffix",
      "UnitNumber",
      "City",
      "StateOrProvince",
      "PostalCode",
      "PropertyType",
      "ModificationTimestamp",
      "ListOfficeName",
    ].join(","),
  );
  const key = process.env.SPARK_API_TOKEN || process.env.SPARK_API_KEY;
  if (!key) return null;
  let url: string | null =
    `${BASE}/Property?$top=200&$filter=${filter}&$select=${select}&$orderby=${enc("ModificationTimestamp desc,ListingKey desc")}`;
  const rows: Reso[] = [];
  try {
    while (url && rows.length < limit) {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { value?: Reso[]; "@odata.nextLink"?: string };
      rows.push(...(data.value ?? []));
      url = data["@odata.nextLink"] ?? null;
    }
    return rows
      .slice(0, limit)
      .map(toListing)
      .filter((listing) => listing.id);
  } catch {
    return null;
  }
}
