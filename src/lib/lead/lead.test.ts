import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { inferCriteria, leadTier, rentalLeadSchema, type ViewedListing } from "./shared";
import { buildWebhookPayload, postRentalLead } from "./submit.server";

const view = (over: Partial<ViewedListing>): ViewedListing => ({
  slug: "1-main-st-boca-raton-33432--K1",
  address: "1 Main St",
  city: "Boca Raton",
  rent: 4000,
  beds: 3,
  baths: 2,
  propertyType: "Residential Lease",
  path: "/listings/1-main-st-boca-raton-33432--K1",
  viewedAt: "2026-12-19T12:00:00.000Z",
  ...over,
});

const qualifiedAnswers = {
  moveIn: "Within 30 days",
  leaseType: "Annual (12+ mo)",
  creditRange: "700+",
  moveInFunds: "Ready",
  pets: "No pets",
} as const;

const validBody = (over: Record<string, unknown> = {}) => ({
  name: "Jane Renter",
  email: "Jane@Example.com",
  phone: "(561) 555-0100",
  smsConsent: true,
  qualifiers: qualifiedAnswers,
  viewedListings: [
    view({}),
    view({ slug: "b--K2", path: "/listings/b--K2", city: "Delray Beach", rent: 6000, beds: 4 }),
  ],
  activeFilters: { area: "Boca Raton", minPrice: 3000 },
  pagePath: "/listings/b--K2",
  utm: { utm_source: "facebook", utm_campaign: "boca-rentals" },
  source: "popup",
  website: "",
  ...over,
});

describe("leadTier", () => {
  it("is qualified only with 650+ credit, move-in within 60 days, funds ready, annual lease", () => {
    assert.equal(leadTier(qualifiedAnswers), "qualified");
    assert.equal(
      leadTier({ ...qualifiedAnswers, creditRange: "650–699", moveIn: "30–60 days" }),
      "qualified",
    );
    assert.equal(leadTier({ ...qualifiedAnswers, moveIn: "ASAP" }), "qualified");
  });
  it("is nurture when any rule misses", () => {
    assert.equal(leadTier({ ...qualifiedAnswers, creditRange: "600–649" }), "nurture");
    assert.equal(leadTier({ ...qualifiedAnswers, creditRange: "Under 600 / Not sure" }), "nurture");
    assert.equal(leadTier({ ...qualifiedAnswers, moveIn: "60+ days" }), "nurture");
    assert.equal(leadTier({ ...qualifiedAnswers, moveInFunds: "Working on it" }), "nurture");
    assert.equal(leadTier({ ...qualifiedAnswers, leaseType: "Seasonal / Short-term" }), "nurture");
    assert.equal(leadTier({}), "nurture");
  });
});

describe("inferCriteria", () => {
  it("combines viewed cities, beds, and rent with a 15% buffer plus active filters", () => {
    const c = inferCriteria(
      [view({ rent: 4000, beds: 3 }), view({ city: "Delray Beach", rent: 6000, beds: 4 })],
      { area: "Jupiter", minPrice: 3000, maxBeds: 5 },
    );
    assert.deepEqual(c.cities, ["Boca Raton", "Delray Beach", "Jupiter"]);
    assert.equal(c.minBeds, 3);
    assert.equal(c.maxBeds, 5);
    assert.equal(c.minRent, 3000); // filter min is below 4000 * 0.85 = 3400
    assert.equal(c.maxRent, 6900); // 6000 * 1.15
  });
  it("rounds the rent range to the nearest $100 outward and de-dupes cities", () => {
    const c = inferCriteria([view({ rent: 2750 }), view({ city: "boca raton", rent: 2750 })]);
    assert.deepEqual(c.cities, ["Boca Raton"]);
    assert.equal(c.minRent, 2300); // 2337.5 down
    assert.equal(c.maxRent, 3200); // 3162.5 up
  });
  it("handles a saved search with no views", () => {
    assert.deepEqual(inferCriteria([], {}), {
      cities: [],
      minBeds: undefined,
      maxBeds: undefined,
      minRent: undefined,
      maxRent: undefined,
    });
  });
});

describe("rentalLeadSchema", () => {
  it("requires every qualifier and a 10-digit phone", () => {
    assert.equal(rentalLeadSchema.safeParse(validBody()).success, true);
    assert.equal(rentalLeadSchema.safeParse(validBody({ phone: "555-0100" })).success, false);
    const noPets = validBody({ qualifiers: { ...qualifiedAnswers, pets: undefined } });
    assert.equal(rentalLeadSchema.safeParse(noPets).success, false);
  });
  it("rejects listing links that are not on this site", () => {
    const bad = validBody({ viewedListings: [view({ path: "https://evil.example/x" })] });
    assert.equal(rentalLeadSchema.safeParse(bad).success, false);
  });
});

describe("buildWebhookPayload", () => {
  it("sends the fields HighLevel maps", () => {
    const lead = rentalLeadSchema.parse(validBody());
    const p = buildWebhookPayload(lead, new Date("2026-12-19T15:00:00.000Z"));
    assert.equal(p.email, "jane@example.com");
    assert.equal(p.phone, "+15615550100");
    assert.equal(p.firstName, "Jane");
    assert.equal(p.lastName, "Renter");
    assert.equal(p.leadTier, "qualified");
    assert.equal(p.source, "palmbeachrentalpros.com popup");
    assert.equal(p.viewedListings[1].url, "https://palmbeachrentalpros.com/listings/b--K2");
    assert.equal(p.viewedListings[1].monthlyRent, 6000);
    assert.equal(p.utm_source, "facebook");
    assert.equal(p.utm_medium, null);
    assert.equal(p.pageUrl, "https://palmbeachrentalpros.com/listings/b--K2");
    assert.ok(p.smsConsentText?.includes("Palm Beach Real Estate Pros"));
    assert.deepEqual(p.tags, ["pbrp-rental-lead", "pbrp-qualified"]);
    assert.match(p.viewedListingsSummary, /1 Main St, Boca Raton - \$4,000\/mo/);
  });
});

describe("postRentalLead", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    delete process.env.GHL_WEBHOOK_URL;
    delete process.env.DATABASE_URL;
  });
  const req = (body: unknown) =>
    new Request("https://palmbeachrentalpros.com/api/rental-lead", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  it("returns a real error (not success) when GHL_WEBHOOK_URL is missing", async () => {
    const res = await postRentalLead(req(validBody()));
    assert.equal(res.status, 503);
    const data = await res.json();
    assert.equal(data.ok, false);
    assert.match(data.error, /\(561\) 255-7285/);
  });

  it("returns an error when HighLevel rejects the webhook", async () => {
    process.env.GHL_WEBHOOK_URL = "https://hooks.example/abc";
    globalThis.fetch = (async () => new Response("no", { status: 500 })) as typeof fetch;
    const res = await postRentalLead(req(validBody()));
    assert.equal(res.status, 502);
    assert.equal((await res.json()).ok, false);
  });

  it("forwards the payload and succeeds without alert env vars", async () => {
    process.env.GHL_WEBHOOK_URL = "https://hooks.example/abc";
    let sent: { url?: string; body?: Record<string, unknown> } = {};
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      sent = { url, body: JSON.parse(String(init.body)) };
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    const res = await postRentalLead(req(validBody()));
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.deepEqual(data, { ok: true, leadTier: "qualified", alerts: "skipped" });
    assert.equal(sent.url, "https://hooks.example/abc");
    assert.equal(sent.body?.leadTier, "qualified");
  });

  it("drops honeypot submissions without calling HighLevel", async () => {
    process.env.GHL_WEBHOOK_URL = "https://hooks.example/abc";
    let called = false;
    globalThis.fetch = (async () => {
      called = true;
      return new Response("{}");
    }) as typeof fetch;
    const res = await postRentalLead(req(validBody({ website: "spam.example" })));
    assert.equal(res.status, 200);
    assert.equal(called, false);
  });

  it("rejects invalid input with a clear message", async () => {
    const res = await postRentalLead(req(validBody({ email: "nope" })));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, "Please enter a valid email.");
  });
});
