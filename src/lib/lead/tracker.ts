// Browser-only helpers. Every storage call is wrapped: private windows and
// blocked storage must never break a listing page.
import type { ActiveFilters, ViewedListing } from "./shared";

const VIEWED_KEY = "pbrp:viewedRentals";
const REGISTERED_KEY = "pbrp:registered";
const UTM_KEY = "pbrp:utm";
const MAX_VIEWED = 50;
/** Rentals a visitor can open before the registration pop-up. */
export const FREE_VIEWS = 2;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

export function getViewed(): ViewedListing[] {
  const list = read<ViewedListing[]>(VIEWED_KEY, []);
  return Array.isArray(list) ? list : [];
}

/**
 * Record a rental view (first view order is kept, a repeat view only refreshes
 * the details) and return its position among unique rentals viewed, from 1.
 */
export function trackView(entry: ViewedListing): number {
  const list = getViewed();
  const index = list.findIndex((v) => v.slug === entry.slug);
  if (index >= 0) {
    list[index] = { ...entry, viewedAt: list[index].viewedAt };
    write(VIEWED_KEY, list);
    return index + 1;
  }
  if (list.length >= MAX_VIEWED) return list.length + 1;
  list.push(entry);
  write(VIEWED_KEY, list);
  return list.length;
}

export function isRegistered(): boolean {
  return read<boolean>(REGISTERED_KEY, false) === true;
}

export function markRegistered() {
  write(REGISTERED_KEY, true);
  try {
    window.dispatchEvent(new Event("pbrp:registered"));
  } catch {
    /* ignore */
  }
}

/** Keep the first ad click's utm_* values for the whole visit. */
export function captureUtm() {
  try {
    const params = new URLSearchParams(window.location.search);
    const found: Record<string, string> = {};
    params.forEach((value, key) => {
      if (/^utm_[a-z_]{1,30}$/.test(key) && value) found[key] = value.slice(0, 200);
    });
    if (Object.keys(found).length) write(UTM_KEY, found);
  } catch {
    /* ignore */
  }
}

export function getUtm(): Record<string, string> {
  const utm = read<Record<string, string>>(UTM_KEY, {});
  return utm && typeof utm === "object" ? utm : {};
}

/** The /search filters the visitor last used, from the saved last search. */
export function filtersFromLastSearch(last: Record<string, unknown> | null): ActiveFilters {
  if (!last || last.mode === "buy") return {};
  const n = (v: unknown) => {
    const x = Number(v);
    return Number.isFinite(x) && x > 0 ? x : undefined;
  };
  return {
    area: typeof last.area === "string" && last.area ? last.area : undefined,
    minBeds: n(last.minBeds ?? last.beds),
    maxBeds: n(last.maxBeds),
    minBaths: n(last.minBaths),
    maxBaths: n(last.maxBaths),
    minPrice: n(last.minPrice),
    maxPrice: n(last.maxPrice),
  };
}
