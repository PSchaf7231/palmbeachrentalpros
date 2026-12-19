import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { IDX_DISCLAIMER } from "../listings";
import { cityMentionedInAddress, parseStreetAddress } from "./areas";
import {
  buildSparkFilter,
  criteriaFromSearch,
  describeCriteria,
  listingMatches,
  looseCriteriaFromProperty,
  pickAlertListings,
  type AlertListing,
} from "./criteria";
import { CALL_CTA, POSTAL_ADDRESS, REPLY_LINE, renderAlertEmail, SIGNATURE } from "./email";
import { adminSessionValid, mintAdminCookie, secretsMatch } from "./session";

const listing = (over: Partial<AlertListing> & Pick<AlertListing, "id">): AlertListing => ({
  address: "1 Main St",
  city: "Delray Beach",
  price: 5000,
  beds: 3,
  baths: 2,
  ...over,
});

describe("loose criteria from a property", () => {
  const criteria = looseCriteriaFromProperty({
    city: "Delray Beach",
    zip: "33444",
    beds: 3,
    baths: 2,
    price: 5000,
    propertyType: "Residential Lease",
    mlsNumber: "RX-1",
  });

  it("keeps the city and adds nearby zips", () => {
    assert.deepEqual(criteria.cities, ["Delray Beach"]);
    assert.ok(criteria.zips.includes("33444"));
    assert.ok(criteria.zips.includes("33431"));
    assert.equal(criteria.zips.includes("33401"), false);
  });

  it("widens beds by one, drops the bath minimum by one, and swings price 20%", () => {
    assert.equal(criteria.minBeds, 2);
    assert.equal(criteria.maxBeds, 4);
    assert.equal(criteria.minBaths, 1);
    assert.equal(criteria.maxBaths, undefined);
    assert.equal(criteria.minPrice, 4000);
    assert.equal(criteria.maxPrice, 6000);
    assert.equal(criteria.propertyType, "rent");
    assert.equal(criteria.sourceProperty, "RX-1");
  });

  it("treats a sale as a buy search", () => {
    const sale = looseCriteriaFromProperty({
      city: "Boca Raton",
      price: 800000,
      beds: 4,
      baths: 3,
      propertyType: "Residential",
    });
    assert.equal(sale.propertyType, "buy");
    assert.equal(sale.minPrice, 640000);
    assert.equal(sale.maxPrice, 960000);
  });
});

describe("matching", () => {
  const criteria = looseCriteriaFromProperty({
    city: "Delray Beach",
    zip: "33444",
    beds: 3,
    baths: 2,
    price: 5000,
    propertyType: "Residential Lease",
  });

  it("accepts a nearby zip outside the source city", () => {
    assert.equal(
      listingMatches(
        listing({ id: "boca", city: "Boca Raton", zip: "33431", beds: 2, baths: 1, price: 4200 }),
        criteria,
      ),
      true,
    );
  });

  it("rejects a far city and a price outside the window", () => {
    assert.equal(
      listingMatches(listing({ id: "wpb", city: "West Palm Beach", zip: "33401" }), criteria),
      false,
    );
    assert.equal(listingMatches(listing({ id: "dear", price: 9000 }), criteria), false);
  });

  it("saves the search-page filters as given", () => {
    const saved = criteriaFromSearch({
      mode: "rent",
      area: "Jupiter",
      minBeds: 4,
      maxBeds: 2,
      minPrice: 8000,
      maxPrice: 3000,
    });
    assert.deepEqual(saved.cities, ["Jupiter"]);
    assert.equal(saved.minBeds, 2);
    assert.equal(saved.maxBeds, 4);
    assert.equal(saved.minPrice, 3000);
    assert.equal(saved.maxPrice, 8000);
  });
});

describe("what gets emailed", () => {
  it("caps the first send at 10 newest listings", () => {
    const listings = Array.from({ length: 12 }, (_, index) =>
      listing({
        id: `id-${index}`,
        modifiedAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
      }),
    );
    const hits = pickAlertListings({ listings, sent: [], lastSentAt: null });
    assert.equal(hits.length, 10);
    assert.equal(hits[0]?.listing.id, "id-11");
    assert.equal(hits[0]?.reason, "new");
  });

  it("sends nothing when every match was already emailed at the same price", () => {
    const hits = pickAlertListings({
      listings: [listing({ id: "a", price: 5000, modifiedAt: "2026-12-02T00:00:00Z" })],
      sent: [{ listingKey: "a", price: 5000 }],
      lastSentAt: "2026-12-01T00:00:00Z",
    });
    assert.deepEqual(hits, []);
  });

  it("includes a price change and a listing that came on after the last send", () => {
    const hits = pickAlertListings({
      listings: [
        listing({
          id: "old",
          modifiedAt: "2026-11-01T00:00:00Z",
          enteredAt: "2026-10-01T00:00:00Z",
        }),
        listing({ id: "changed", price: 4500, modifiedAt: "2026-12-02T00:00:00Z" }),
        listing({
          id: "fresh",
          enteredAt: "2026-12-03T00:00:00Z",
          modifiedAt: "2026-12-03T00:00:00Z",
        }),
      ],
      sent: [{ listingKey: "changed", price: 5000 }],
      lastSentAt: "2026-12-01T00:00:00Z",
    });
    assert.deepEqual(
      hits.map((hit) => [hit.listing.id, hit.reason]),
      [
        ["fresh", "new"],
        ["changed", "price_change"],
      ],
    );
  });
});

describe("spark filter", () => {
  it("escapes quotes and requests the loose bed and price window", () => {
    const filter = buildSparkFilter(
      looseCriteriaFromProperty({
        city: "O'Brien",
        beds: 3,
        baths: 2,
        price: 5000,
        propertyType: "Residential Lease",
      }),
      "2026-12-01T00:00:00.000Z",
    );
    assert.match(filter, /PropertyType eq 'Residential Lease'/);
    assert.match(filter, /City eq 'O''Brien'/);
    assert.match(filter, /BedroomsTotal ge 2/);
    assert.match(filter, /BedroomsTotal le 4/);
    assert.match(filter, /ListPrice ge 4000/);
    assert.match(filter, /ListPrice le 6000/);
    assert.match(filter, /ModificationTimestamp gt 2026-12-01T00:00:00Z/);
  });

  it("does not require Palm Beach county alone when the search touches Deerfield", () => {
    const filter = buildSparkFilter(
      criteriaFromSearch({ mode: "rent", area: "Deerfield Beach" }),
      null,
    );
    assert.match(filter, /Deerfield Beach/);
    assert.match(filter, /CountyOrParish eq 'Palm Beach' or City eq 'Deerfield Beach'/);
  });
});

describe("address parsing", () => {
  it("skips a direction and keeps the street word", () => {
    assert.deepEqual(parseStreetAddress("100 SE 5th Ave"), { number: "100", streetWord: "5th" });
    assert.equal(
      cityMentionedInAddress("10 Ocean Blvd, Palm Beach Gardens, FL 33410"),
      "Palm Beach Gardens",
    );
  });
});

describe("alert email", () => {
  it("includes the photo, our listing link, courtesy, disclaimer, reply line, and unsubscribe", () => {
    const criteria = looseCriteriaFromProperty({
      city: "Delray Beach",
      beds: 3,
      baths: 2,
      price: 5000,
      propertyType: "Residential Lease",
    });
    const rendered = renderAlertEmail({
      name: "Jane Doe",
      criteria,
      hits: [
        {
          reason: "new",
          listing: listing({
            id: "abc",
            address: "100 SE 5th Ave",
            photoUrl: "https://example.com/photo.jpg",
            listingBrokerage: "Example Brokerage",
            mlsNumber: "RX-9",
          }),
        },
      ],
      unsubscribeUrl: "https://palmbeachrentalpros.com/alerts/unsubscribe?token=abc",
      siteUrl: "https://palmbeachrentalpros.com",
    });
    assert.match(rendered.subject, /1 new rental in Delray Beach/);
    assert.match(rendered.html, /https:\/\/example.com\/photo.jpg/);
    assert.match(rendered.html, /Listing courtesy of Example Brokerage/);
    assert.match(rendered.html, /palmbeachrentalpros.com\/listings\//);
    assert.match(
      rendered.html,
      new RegExp(IDX_DISCLAIMER.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    );
    assert.match(rendered.text, new RegExp(REPLY_LINE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(rendered.html, /Unsubscribe/);
    assert.ok(rendered.text.includes("Paul Schafranick · Palm Beach Rental Pros"));
    assert.ok(rendered.text.includes("Call or text (561) 255-7285"));
    assert.ok(rendered.html.includes('href="tel:+15612557285"'));
    assert.equal(SIGNATURE, "Paul Schafranick · Palm Beach Rental Pros");
    assert.equal(CALL_CTA, "Call or text (561) 255-7285");
    assert.match(rendered.text, new RegExp(POSTAL_ADDRESS.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(describeCriteria(criteria), /Delray Beach/);
  });
});

describe("admin session", () => {
  it("accepts the cookie it just minted and rejects a different password", async () => {
    const cookie = await mintAdminCookie("correct horse");
    assert.equal(await adminSessionValid(cookie, "correct horse"), true);
    assert.equal(await adminSessionValid(cookie, "wrong"), false);
    assert.equal(secretsMatch("abc", "abc"), true);
    assert.equal(secretsMatch("abc", "abd"), false);
    assert.equal(secretsMatch("abc", "abcd"), false);
    assert.equal(secretsMatch(null, "abc"), false);
  });
});
