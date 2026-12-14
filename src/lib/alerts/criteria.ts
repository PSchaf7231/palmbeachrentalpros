import { sparkFilterForMode, type SearchMode } from "../listings";
import { cityMentionedInAddress, looseArea, parseStreetAddress, zip5 } from "./areas";

export type PropertyKind = "rent" | "buy";

export type SearchStatus = "active" | "paused" | "unsubscribed";

export type AlertCriteria = {
  cities: string[];
  zips: string[];
  minBeds?: number;
  maxBeds?: number;
  minBaths?: number;
  maxBaths?: number;
  minPrice?: number;
  maxPrice?: number;
  propertyType: PropertyKind;
  sourceProperty?: string;
};

export type AlertListing = {
  id: string;
  mlsNumber?: string;
  address: string;
  city: string;
  state?: string;
  zip?: string;
  price: number;
  beds?: number;
  baths?: number;
  photoUrl?: string;
  listingBrokerage?: string;
  modifiedAt?: string;
  enteredAt?: string;
  propertyType?: string;
};

export type SentPrice = { listingKey: string; price: number };

export type AlertHit = { listing: AlertListing; reason: "new" | "price_change" };

export type PropertySnapshot = {
  id?: string;
  mlsNumber?: string;
  address?: string;
  city?: string;
  zip?: string;
  beds?: number;
  baths?: number;
  price?: number;
  propertyType?: string;
};

const MAX_PLACES = 30;

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

function intOrUndef(value: number | undefined): number | undefined {
  if (value == null || !Number.isFinite(value)) return undefined;
  const n = Math.floor(value);
  if (n < 0 || n > 100_000_000) return undefined;
  return n;
}

function orderPair(
  min: number | undefined,
  max: number | undefined,
): [number | undefined, number | undefined] {
  if (min != null && max != null && min > max) return [max, min];
  return [min, max];
}

export function normalizeCriteria(input: Partial<AlertCriteria>): AlertCriteria {
  const cities = unique((input.cities ?? []).map((city) => city.trim()).filter(Boolean)).slice(
    0,
    20,
  );
  const zips = unique(
    (input.zips ?? []).map((zip) => zip5(zip)).filter((zip): zip is string => Boolean(zip)),
  ).slice(0, 40);
  const [minBeds, maxBeds] = orderPair(intOrUndef(input.minBeds), intOrUndef(input.maxBeds));
  const [minBaths, maxBaths] = orderPair(intOrUndef(input.minBaths), intOrUndef(input.maxBaths));
  const [minPrice, maxPrice] = orderPair(intOrUndef(input.minPrice), intOrUndef(input.maxPrice));
  const source = input.sourceProperty?.trim();
  return {
    cities,
    zips,
    minBeds,
    maxBeds,
    minBaths,
    maxBaths,
    minPrice,
    maxPrice,
    propertyType: input.propertyType === "buy" ? "buy" : "rent",
    sourceProperty: source || undefined,
  };
}

export function criteriaKey(criteria: AlertCriteria): string {
  return JSON.stringify({
    cities: criteria.cities.map((city) => city.toLowerCase()),
    zips: [...criteria.zips].sort(),
    minBeds: criteria.minBeds ?? null,
    maxBeds: criteria.maxBeds ?? null,
    minBaths: criteria.minBaths ?? null,
    maxBaths: criteria.maxBaths ?? null,
    minPrice: criteria.minPrice ?? null,
    maxPrice: criteria.maxPrice ?? null,
    propertyType: criteria.propertyType,
    sourceProperty: criteria.sourceProperty ?? null,
  });
}

function kindFromListing(propertyType: string | undefined): PropertyKind {
  if (!propertyType) return "rent";
  return /lease/i.test(propertyType) ? "rent" : "buy";
}

/**
 * Loose on purpose: same city plus nearby ZIPs, beds ±1, baths −1 (minimum only),
 * and price ±20%. Leads often reply asking for another bedroom or a nearby town.
 */
export function looseCriteriaFromProperty(listing: PropertySnapshot): AlertCriteria {
  const area = looseArea(listing.city, listing.zip);
  const beds = intOrUndef(listing.beds);
  const baths = intOrUndef(listing.baths);
  const price = intOrUndef(listing.price);
  return normalizeCriteria({
    cities: area.cities,
    zips: area.zips,
    minBeds: beds == null ? undefined : Math.max(0, beds - 1),
    maxBeds: beds == null ? undefined : beds + 1,
    minBaths: baths == null ? undefined : Math.max(0, baths - 1),
    minPrice: price == null || price <= 0 ? undefined : Math.round(price * 0.8),
    maxPrice: price == null || price <= 0 ? undefined : Math.round(price * 1.2),
    propertyType: kindFromListing(listing.propertyType),
    sourceProperty: listing.mlsNumber?.trim() || listing.address?.trim() || listing.id?.trim(),
  });
}

export function criteriaFromSearch(input: {
  mode?: PropertyKind;
  area?: string;
  minBeds?: number;
  maxBeds?: number;
  minBaths?: number;
  maxBaths?: number;
  minPrice?: number;
  maxPrice?: number;
}): AlertCriteria {
  const area = input.area?.trim();
  return normalizeCriteria({
    cities: area ? [area] : [],
    zips: [],
    minBeds: input.minBeds,
    maxBeds: input.maxBeds,
    minBaths: input.minBaths,
    maxBaths: input.maxBaths,
    minPrice: input.minPrice,
    maxPrice: input.maxPrice,
    propertyType: input.mode === "buy" ? "buy" : "rent",
  });
}

function money(value: number): string {
  return `$${value.toLocaleString("en-US")}`;
}

function span(min: number | undefined, max: number | undefined, suffix: string): string {
  const tail = suffix ? ` ${suffix}` : "";
  if (min == null && max == null) return `any${tail}`;
  if (min != null && max != null) return `${min}–${max}${tail}`;
  if (min != null) return `${min}+${tail}`;
  return `up to ${max}${tail}`;
}

export function describeCriteria(criteria: AlertCriteria): string {
  const price =
    criteria.minPrice == null && criteria.maxPrice == null
      ? "any"
      : criteria.minPrice != null && criteria.maxPrice != null
        ? `${money(criteria.minPrice)}–${money(criteria.maxPrice)}`
        : criteria.minPrice != null
          ? `${money(criteria.minPrice)}+`
          : `up to ${money(criteria.maxPrice ?? 0)}`;
  const lines = [
    `Cities: ${criteria.cities.join(", ") || "any in Palm Beach County"}`,
    `Zips: ${criteria.zips.join(", ") || "any"}`,
    `Beds: ${span(criteria.minBeds, criteria.maxBeds, "")}`,
    `Baths: ${span(criteria.minBaths, criteria.maxBaths, "")}`,
    `Price: ${price}`,
    `Type: ${criteria.propertyType}`,
  ];
  if (criteria.sourceProperty) lines.push(`Source property: ${criteria.sourceProperty}`);
  return lines.join("\n");
}

export function listingMatches(
  listing: Pick<AlertListing, "city" | "zip" | "beds" | "baths" | "price">,
  criteria: AlertCriteria,
): boolean {
  if (criteria.cities.length > 0 || criteria.zips.length > 0) {
    const cityOk = criteria.cities.some(
      (city) => city.toLowerCase() === listing.city.toLowerCase(),
    );
    const listingZip = zip5(listing.zip);
    const zipOk = Boolean(listingZip && criteria.zips.includes(listingZip));
    if (!cityOk && !zipOk) return false;
  }
  if (criteria.minBeds != null && (listing.beds ?? -1) < criteria.minBeds) return false;
  if (criteria.maxBeds != null && (listing.beds ?? 99) > criteria.maxBeds) return false;
  if (criteria.minBaths != null && (listing.baths ?? -1) < criteria.minBaths) return false;
  if (criteria.maxBaths != null && (listing.baths ?? 99) > criteria.maxBaths) return false;
  if (criteria.minPrice != null && listing.price < criteria.minPrice) return false;
  if (criteria.maxPrice != null && listing.price > criteria.maxPrice) return false;
  return true;
}

function sparkMode(propertyType: PropertyKind): SearchMode {
  switch (propertyType) {
    case "rent":
      return "rent";
    case "buy":
      return "buy";
    default: {
      const neverType: never = propertyType;
      return neverType;
    }
  }
}

function oq(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function touchesDeerfield(criteria: AlertCriteria): boolean {
  if (criteria.cities.some((city) => city.toLowerCase() === "deerfield beach")) return true;
  return criteria.zips.some((zip) => zip === "33441" || zip === "33442");
}

/** OData $filter for Spark. Caller URL-encodes the whole string. */
export function buildSparkFilter(criteria: AlertCriteria, sinceIso: string | null): string {
  const parts = [
    "StandardStatus eq 'Active'",
    sparkFilterForMode(sparkMode(criteria.propertyType)),
  ];
  if (touchesDeerfield(criteria)) {
    parts.push(
      "(CountyOrParish eq 'Palm Beach' or City eq 'Deerfield Beach' or startswith(PostalCode, '33441') or startswith(PostalCode, '33442'))",
    );
  } else {
    parts.push("CountyOrParish eq 'Palm Beach'");
  }
  const place: string[] = [];
  for (const city of criteria.cities) {
    if (place.length >= MAX_PLACES) break;
    if (city.trim()) place.push(`City eq ${oq(city.trim())}`);
  }
  for (const zip of criteria.zips) {
    if (place.length >= MAX_PLACES) break;
    if (/^\d{5}$/.test(zip)) place.push(`startswith(PostalCode, ${oq(zip)})`);
  }
  if (place.length) parts.push(`(${place.join(" or ")})`);
  if (criteria.minBeds != null) parts.push(`BedroomsTotal ge ${criteria.minBeds}`);
  if (criteria.maxBeds != null) parts.push(`BedroomsTotal le ${criteria.maxBeds}`);
  if (criteria.minBaths != null) parts.push(`BathroomsTotalInteger ge ${criteria.minBaths}`);
  if (criteria.maxBaths != null) parts.push(`BathroomsTotalInteger le ${criteria.maxBaths}`);
  if (criteria.minPrice != null) parts.push(`ListPrice ge ${criteria.minPrice}`);
  if (criteria.maxPrice != null) parts.push(`ListPrice le ${criteria.maxPrice}`);
  if (sinceIso && !Number.isNaN(Date.parse(sinceIso))) {
    const iso = new Date(sinceIso).toISOString().replace(/\.\d{3}Z$/, "Z");
    parts.push(`ModificationTimestamp gt ${iso}`);
  }
  return parts.join(" and ");
}

function time(value: string | undefined): number {
  if (!value) return 0;
  const n = Date.parse(value);
  return Number.isNaN(n) ? 0 : n;
}

function after(value: string | undefined, cutoff: number): boolean {
  const n = value ? Date.parse(value) : NaN;
  return !Number.isNaN(n) && n > cutoff;
}

/**
 * First run (no last send): up to 10 current matches, newest first.
 * Later runs: listings new since the last send, plus ones whose price changed.
 */
export function pickAlertListings(input: {
  listings: AlertListing[];
  sent: SentPrice[];
  lastSentAt: string | null;
  limit?: number;
}): AlertHit[] {
  const limit = input.limit ?? 10;
  const sent = new Map(input.sent.map((row) => [row.listingKey, row.price]));
  const last = input.lastSentAt ? Date.parse(input.lastSentAt) : NaN;
  const hasLast = !Number.isNaN(last);
  const sorted = [...input.listings].sort(
    (a, b) => time(b.modifiedAt) - time(a.modifiedAt) || a.id.localeCompare(b.id),
  );
  const hits: AlertHit[] = [];
  for (const listing of sorted) {
    if (hits.length >= limit) break;
    if (!listing.id) continue;
    const previous = sent.get(listing.id);
    if (previous == null) {
      const stamped = listing.enteredAt != null || listing.modifiedAt != null;
      const isNew =
        !hasLast || !stamped || after(listing.enteredAt, last) || after(listing.modifiedAt, last);
      if (isNew) hits.push({ listing, reason: "new" });
      continue;
    }
    if (previous !== listing.price) hits.push({ listing, reason: "price_change" });
  }
  return hits;
}

export function streetFilter(address: string): { clause: string; city?: string } | null {
  const parsed = parseStreetAddress(address);
  if (!parsed) return null;
  const parts = [`StreetNumber eq ${oq(parsed.number)}`];
  if (parsed.streetWord) parts.push(`contains(StreetName, ${oq(parsed.streetWord)})`);
  const city = cityMentionedInAddress(address);
  if (city) parts.push(`City eq ${oq(city)}`);
  return { clause: parts.join(" and "), city };
}

export { cityMentionedInAddress, parseStreetAddress };
