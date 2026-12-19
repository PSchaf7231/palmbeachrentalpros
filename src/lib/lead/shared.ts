import { z } from "zod";

// Shared by the browser form and the /api/rental-lead server route.
// Keep this file free of secrets and server-only imports.

export const MOVE_IN = ["ASAP", "Within 30 days", "30–60 days", "60+ days"] as const;
export const LEASE_TYPE = ["Annual (12+ mo)", "Seasonal / Short-term"] as const;
export const CREDIT = ["700+", "650–699", "600–649", "Under 600 / Not sure"] as const;
export const FUNDS = ["Ready", "Working on it"] as const;
export const PETS = ["No pets", "Small pet", "Large dog / Multiple"] as const;

export const QUALIFIER_QUESTIONS = [
  { key: "moveIn", label: "Move-in timing", options: MOVE_IN },
  { key: "leaseType", label: "Lease length", options: LEASE_TYPE },
  { key: "creditRange", label: "Credit score", options: CREDIT },
  { key: "moveInFunds", label: "Move-in funds (First, Last & Security)", options: FUNDS },
  { key: "pets", label: "Pets", options: PETS },
] as const;

export type QualifierKey = (typeof QUALIFIER_QUESTIONS)[number]["key"];

/** Exact consent text shown next to the (unchecked by default) SMS checkbox. */
export const SMS_CONSENT_TEXT =
  "By checking this box, I agree to receive text messages from Palm Beach Real Estate Pros at the number above about rental listings, showings, and my search. Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is not a condition of renting.";

export const LEAD_SOURCES = {
  popup: "palmbeachrentalpros.com popup",
  savedSearch: "palmbeachrentalpros.com saved search",
} as const;

export type ViewedListing = {
  slug: string;
  address: string;
  city: string;
  rent: number;
  beds?: number;
  baths?: number;
  propertyType?: string;
  /** Site path, e.g. /listings/123-main-st-boca-raton-33432--ABC123 */
  path: string;
  viewedAt: string;
};

export type ActiveFilters = {
  area?: string;
  minBeds?: number;
  maxBeds?: number;
  minBaths?: number;
  maxBaths?: number;
  minPrice?: number;
  maxPrice?: number;
};

export type InferredCriteria = {
  cities: string[];
  minBeds?: number;
  maxBeds?: number;
  minRent?: number;
  maxRent?: number;
};

const RENT_BUFFER = 0.15;
const roundDown = (n: number) => Math.max(0, Math.floor(n / 100) * 100);
const roundUp = (n: number) => Math.ceil(n / 100) * 100;
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

/**
 * What the renter seems to want, from the rentals they opened plus any active
 * /search filters: every city they looked at, the bedroom range, and the rent
 * range widened by about 15% on each side.
 */
export function inferCriteria(
  viewed: ViewedListing[],
  filters: ActiveFilters = {},
): InferredCriteria {
  const cities: string[] = [];
  const seen = new Set<string>();
  for (const city of [...viewed.map((v) => v.city), filters.area ?? ""]) {
    const name = city.trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    cities.push(name);
  }

  const beds = viewed.map((v) => v.beds).filter(finite);
  const lowBeds = [...beds, filters.minBeds].filter(finite);
  const highBeds = [...beds, filters.maxBeds].filter(finite);

  const rents = viewed.map((v) => v.rent).filter(finite);
  const lows = [...rents.map((r) => r * (1 - RENT_BUFFER)), filters.minPrice].filter(finite);
  const highs = [...rents.map((r) => r * (1 + RENT_BUFFER)), filters.maxPrice].filter(finite);

  return {
    cities,
    minBeds: lowBeds.length ? Math.min(...lowBeds) : undefined,
    maxBeds: highBeds.length ? Math.max(...highBeds) : undefined,
    minRent: lows.length ? roundDown(Math.min(...lows)) : undefined,
    maxRent: highs.length ? roundUp(Math.max(...highs)) : undefined,
  };
}

export type LeadTier = "qualified" | "nurture";

/**
 * "qualified": credit 650+, moving within 60 days, move-in funds ready, and an
 * annual lease. Everyone else is "nurture".
 */
export function leadTier(q: {
  moveIn?: string;
  leaseType?: string;
  creditRange?: string;
  moveInFunds?: string;
}): LeadTier {
  const credit = q.creditRange === "700+" || q.creditRange === "650–699";
  const timing = q.moveIn === "ASAP" || q.moveIn === "Within 30 days" || q.moveIn === "30–60 days";
  const funds = q.moveInFunds === "Ready";
  const annual = q.leaseType === "Annual (12+ mo)";
  return credit && timing && funds && annual ? "qualified" : "nurture";
}

const optNum = z.number().finite().min(0).max(100_000_000).optional();
const shortText = (max: number) => z.string().trim().max(max);

export const viewedListingSchema = z.object({
  slug: shortText(200),
  address: shortText(200),
  city: shortText(80),
  rent: z.number().finite().min(0).max(10_000_000),
  beds: optNum,
  baths: optNum,
  propertyType: shortText(60).optional(),
  path: shortText(260).regex(/^\/listings\/[A-Za-z0-9%._~-]+$/, "Invalid listing path"),
  viewedAt: shortText(40),
});

export const rentalLeadSchema = z.object({
  name: shortText(120).min(1, "Please enter your name."),
  email: shortText(200).email("Please enter a valid email."),
  phone: shortText(40).refine((v) => {
    const digits = v.replace(/\D/g, "");
    return digits.length === 10 || (digits.length === 11 && digits.startsWith("1"));
  }, "Please enter a valid 10-digit phone number."),
  smsConsent: z.boolean(),
  qualifiers: z.object({
    moveIn: z.enum(MOVE_IN, {
      errorMap: () => ({ message: "Please choose your move-in timing." }),
    }),
    leaseType: z.enum(LEASE_TYPE, {
      errorMap: () => ({ message: "Please choose a lease length." }),
    }),
    creditRange: z.enum(CREDIT, { errorMap: () => ({ message: "Please choose a credit range." }) }),
    moveInFunds: z.enum(FUNDS, {
      errorMap: () => ({ message: "Please choose your move-in funds status." }),
    }),
    pets: z.enum(PETS, { errorMap: () => ({ message: "Please choose a pets option." }) }),
  }),
  viewedListings: z.array(viewedListingSchema).max(50).default([]),
  activeFilters: z
    .object({
      area: shortText(80).optional(),
      minBeds: optNum,
      maxBeds: optNum,
      minBaths: optNum,
      maxBaths: optNum,
      minPrice: optNum,
      maxPrice: optNum,
    })
    .default({}),
  pagePath: shortText(500).default("/"),
  utm: z.record(z.string().regex(/^utm_[a-z_]{1,30}$/), shortText(200)).default({}),
  source: z.enum(["popup", "savedSearch"]),
  /** Honeypot. Real people never see or fill this field. */
  website: z.string().max(200).optional().default(""),
});

export type RentalLeadInput = z.infer<typeof rentalLeadSchema>;
