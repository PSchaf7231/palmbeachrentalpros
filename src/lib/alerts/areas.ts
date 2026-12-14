/**
 * Palm Beach County cities, their ZIP codes, and one-hop neighbors.
 * Used only to loosen a saved search that started from a single property.
 */

const CITY_ZIPS: Record<string, readonly string[]> = {
  atlantis: ["33462"],
  "boca raton": ["33428", "33431", "33432", "33433", "33434", "33486", "33487", "33496", "33498"],
  "boynton beach": ["33426", "33435", "33436", "33437", "33472", "33473"],
  "deerfield beach": ["33441", "33442"],
  "delray beach": ["33444", "33445", "33446", "33483", "33484"],
  greenacres: ["33463", "33467"],
  "gulf stream": ["33483"],
  "highland beach": ["33487"],
  hypoluxo: ["33462"],
  "juno beach": ["33408"],
  jupiter: ["33458", "33469", "33477", "33478"],
  "lake worth": ["33460", "33461", "33462", "33463", "33467"],
  "lake worth beach": ["33460"],
  lantana: ["33462"],
  loxahatchee: ["33470"],
  manalapan: ["33462"],
  "north palm beach": ["33408", "33410"],
  "ocean ridge": ["33435"],
  "palm beach": ["33480"],
  "palm beach gardens": ["33410", "33412", "33418"],
  "palm springs": ["33461"],
  "riviera beach": ["33404", "33407"],
  "royal palm beach": ["33411", "33414"],
  tequesta: ["33469"],
  wellington: ["33414", "33449"],
  "west palm beach": [
    "33401",
    "33403",
    "33404",
    "33405",
    "33406",
    "33407",
    "33409",
    "33411",
    "33412",
    "33415",
    "33417",
  ],
  westlake: ["33470"],
};

const NEARBY_CITIES: Record<string, readonly string[]> = {
  atlantis: ["lantana", "lake worth beach"],
  "boca raton": ["delray beach", "highland beach", "deerfield beach"],
  "boynton beach": ["delray beach", "ocean ridge", "lantana", "lake worth beach", "hypoluxo"],
  "deerfield beach": ["boca raton"],
  "delray beach": ["boca raton", "boynton beach", "highland beach", "gulf stream"],
  greenacres: ["lake worth", "palm springs", "wellington"],
  "gulf stream": ["delray beach", "boynton beach"],
  "highland beach": ["boca raton", "delray beach"],
  hypoluxo: ["lantana", "boynton beach", "lake worth beach"],
  "juno beach": ["north palm beach", "jupiter", "palm beach gardens"],
  jupiter: ["tequesta", "juno beach", "palm beach gardens"],
  "lake worth": ["lake worth beach", "greenacres", "wellington", "west palm beach"],
  "lake worth beach": ["lantana", "lake worth", "palm springs", "west palm beach"],
  lantana: ["boynton beach", "lake worth beach", "hypoluxo", "atlantis"],
  loxahatchee: ["wellington", "westlake"],
  manalapan: ["ocean ridge", "lantana", "hypoluxo"],
  "north palm beach": ["riviera beach", "palm beach gardens", "juno beach"],
  "ocean ridge": ["boynton beach", "manalapan"],
  "palm beach": ["west palm beach"],
  "palm beach gardens": ["north palm beach", "jupiter", "riviera beach"],
  "palm springs": ["lake worth", "lake worth beach", "greenacres"],
  "riviera beach": ["west palm beach", "north palm beach", "palm beach gardens"],
  "royal palm beach": ["wellington", "west palm beach"],
  tequesta: ["jupiter"],
  wellington: ["royal palm beach", "greenacres", "lake worth", "westlake"],
  "west palm beach": [
    "palm beach",
    "lake worth beach",
    "riviera beach",
    "palm springs",
    "royal palm beach",
  ],
  westlake: ["loxahatchee", "wellington"],
};

const ALIASES: Record<string, string> = {
  delray: "delray beach",
  boynton: "boynton beach",
  boca: "boca raton",
  "west palm": "west palm beach",
  wpb: "west palm beach",
  pbg: "palm beach gardens",
};

const CITY_KEYS_BY_LENGTH = Object.keys(CITY_ZIPS).sort((a, b) => b.length - a.length);

function titleCity(key: string): string {
  return key.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function canonicalCity(input: string | undefined): string | undefined {
  if (!input) return undefined;
  const first = input.toLowerCase().replace(/\./g, " ").split(",")[0] ?? "";
  const stripped = first
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s+(fl|florida)$/, "");
  if (!stripped) return undefined;
  if (CITY_ZIPS[stripped]) return stripped;
  return ALIASES[stripped];
}

export function zip5(input: string | undefined): string | undefined {
  const match = input?.match(/\d{5}/);
  return match?.[0];
}

/** Same city, that city's ZIPs, and ZIPs from adjacent cities. */
export function looseArea(
  city: string | undefined,
  zip: string | undefined,
): { cities: string[]; zips: string[] } {
  const key = canonicalCity(city);
  const own = zip5(zip);
  if (!key) {
    const label = city?.trim();
    return { cities: label ? [label] : [], zips: own ? [own] : [] };
  }
  const nearby = NEARBY_CITIES[key] ?? [];
  const zips = [
    ...new Set([
      ...(own ? [own] : []),
      ...(CITY_ZIPS[key] ?? []),
      ...nearby.flatMap((name) => CITY_ZIPS[name] ?? []),
    ]),
  ].sort();
  return { cities: [titleCity(key)], zips };
}

/** Longest known city name contained in a free-text address. */
export function cityMentionedInAddress(address: string): string | undefined {
  const lower = address.toLowerCase();
  const key = CITY_KEYS_BY_LENGTH.find((city) => lower.includes(city));
  return key ? titleCity(key) : undefined;
}

const DIRECTION = /^(n|s|e|w|ne|nw|se|sw|north|south|east|west)$/i;
const SUFFIX =
  /^(st|street|ave|avenue|blvd|boulevard|rd|road|dr|drive|ln|lane|ct|court|way|pl|place|ter|terrace|cir|circle|hwy|highway)$/i;

export function parseStreetAddress(
  address: string,
): { number: string; streetWord: string | null } | null {
  const cleaned = address.replace(/#/g, " ").replace(/,/g, " ").replace(/\s+/g, " ").trim();
  const match = cleaned.match(/^(\d+)\s+(.+)$/);
  if (!match) return null;
  const streetWord = match[2]
    .split(" ")
    .find(
      (word) =>
        word.length > 1 && !DIRECTION.test(word) && !SUFFIX.test(word) && !/^\d{5}$/.test(word),
    );
  return { number: match[1], streetWord: streetWord ?? null };
}
