import process from "node:process";
import { cityMentionedInAddress } from "../src/lib/alerts/areas";
import {
  describeCriteria,
  listingMatches,
  looseCriteriaFromProperty,
  normalizeCriteria,
  pickAlertListings,
  type AlertCriteria,
} from "../src/lib/alerts/criteria";
import { listingUrl } from "../src/lib/alerts/email";
import { sparkFindProperty, sparkIsConfigured, sparkMatchAlerts } from "../src/lib/spark.server";

function flag(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  const value = process.argv[index + 1];
  return value && !value.startsWith("--") ? value : undefined;
}

function numFlag(name: string): number | undefined {
  const value = flag(name);
  if (!value) return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function sampleCriteria(): AlertCriteria {
  return looseCriteriaFromProperty({
    address: "100 SE 5th Ave",
    city: "Delray Beach",
    zip: "33444",
    beds: 3,
    baths: 2,
    price: 5000,
    propertyType: "Residential Lease",
    mlsNumber: "SAMPLE",
  });
}

function criteriaFromFlags(): AlertCriteria | null {
  const city = flag("--city");
  const zip = flag("--zip");
  const hasBounds = [
    "--min-beds",
    "--max-beds",
    "--min-baths",
    "--max-baths",
    "--min-price",
    "--max-price",
    "--city",
    "--zip",
  ].some((name) => process.argv.includes(name));
  if (!hasBounds) return null;
  return normalizeCriteria({
    cities: city ? [city] : [],
    zips: zip ? [zip] : [],
    minBeds: numFlag("--min-beds"),
    maxBeds: numFlag("--max-beds"),
    minBaths: numFlag("--min-baths"),
    maxBaths: numFlag("--max-baths"),
    minPrice: numFlag("--min-price"),
    maxPrice: numFlag("--max-price"),
    propertyType: process.argv.includes("--buy") ? "buy" : "rent",
  });
}

async function criteriaFromProperty(): Promise<AlertCriteria | null> {
  const mls = flag("--mls");
  const address = flag("--address");
  if (!mls && !address) return null;
  if (!sparkIsConfigured()) {
    console.log("Cannot look up a property because SPARK_API_TOKEN / SPARK_API_KEY is not set.");
    return null;
  }
  const found = await sparkFindProperty({ mlsNumber: mls, address });
  if (found === "unavailable") {
    console.error("Spark request failed while looking up the property.");
    process.exitCode = 1;
    return null;
  }
  if (!found) {
    console.error("No listing matched that MLS number or address.");
    process.exitCode = 1;
    return null;
  }
  console.log(
    `Found ${found.address}, ${found.city} ${found.zip ?? ""} (MLS ${found.mlsNumber ?? found.id}).`,
  );
  if (address)
    console.log(`City read from the address: ${cityMentionedInAddress(address) ?? "(none)"}`);
  return looseCriteriaFromProperty(found);
}

async function main(): Promise<void> {
  console.log("Sample loose criteria for a 3 bed / 2 bath $5,000 Delray Beach rental:");
  console.log(describeCriteria(sampleCriteria()));
  console.log("");

  const criteria = (await criteriaFromProperty()) ?? criteriaFromFlags() ?? sampleCriteria();
  const since = flag("--since") ?? null;
  console.log(
    since ? `Preview since ${since}:` : "Preview as a first email (up to 10 current matches):",
  );
  console.log(describeCriteria(criteria));
  console.log("");

  if (!sparkIsConfigured()) {
    console.log(
      "Spark: SPARK_API_TOKEN / SPARK_API_KEY is not set, so no live listings were loaded.",
    );
    console.log("Set the key and run this again to print the listings that email would include.");
    return;
  }

  const rows = await sparkMatchAlerts(criteria, since);
  if (!rows) {
    console.error("Spark request failed. Nothing would be emailed.");
    process.exitCode = 1;
    return;
  }
  const hits = pickAlertListings({
    listings: rows.filter((row) => listingMatches(row, criteria)),
    sent: [],
    lastSentAt: since,
  });
  if (hits.length === 0) {
    console.log("No matches. The daily job would send nothing.");
    return;
  }
  console.log(`Would email ${hits.length} listing${hits.length === 1 ? "" : "s"}:`);
  for (const hit of hits) {
    const listing = hit.listing;
    const facts = [
      listing.beds != null ? `${listing.beds} bd` : "",
      listing.baths != null ? `${listing.baths} ba` : "",
    ]
      .filter(Boolean)
      .join(", ");
    console.log(
      `- ${hit.reason} $${listing.price.toLocaleString("en-US")} ${listing.address}, ${listing.city} ${facts}`,
    );
    console.log(`  ${listingUrl("https://palmbeachrentalpros.com", listing)}`);
    console.log(`  Listing courtesy of ${listing.listingBrokerage ?? "the listing brokerage."}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Dry run failed");
  process.exitCode = 1;
});
