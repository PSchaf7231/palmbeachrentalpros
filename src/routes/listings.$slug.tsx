import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, Phone, MessageSquare, Lock } from "lucide-react";
import { getListing } from "@/lib/api/listings.functions";
import {
  IDX_DISCLAIMER,
  isRental,
  listingIdFromSlug,
  listingSlug,
  type Listing,
} from "@/lib/listings";
import { loadLastSearch, type LastSearch } from "@/lib/lastSearch";
import { FREE_VIEWS, captureUtm, isRegistered, trackView } from "@/lib/lead/tracker";
import { RentalLeadDialog } from "@/components/site/RentalLeadDialog";

const BASE_URL = "https://palmbeachrentalpros.com";

const priceText = (l: Pick<Listing, "price" | "propertyType">) =>
  `$${l.price.toLocaleString()}${isRental(l) ? "/mo" : ""}`;

export const Route = createFileRoute("/listings/$slug")({
  loader: async ({ params }) => {
    const id = listingIdFromSlug(params.slug);
    if (!id) return null;
    const listing = await getListing({ data: { id } }).catch(() => null);
    if (listing && listingSlug(listing) !== params.slug)
      throw redirect({
        to: "/listings/$slug",
        params: { slug: listingSlug(listing) },
        statusCode: 301,
      });
    return listing;
  },
  head: ({ loaderData }) => {
    if (!loaderData)
      return {
        meta: [
          { title: "Listing unavailable | Palm Beach Rental Pros" },
          { name: "robots", content: "noindex" },
        ],
      };
    const rental = isRental(loaderData);
    const facts = [
      loaderData.beds && `${loaderData.beds} beds`,
      loaderData.baths && `${loaderData.baths} baths`,
      loaderData.sqft && `${loaderData.sqft.toLocaleString()} sq ft`,
    ]
      .filter(Boolean)
      .join(", ");
    const place = `${loaderData.address}, ${loaderData.city}`;
    const title = `${rental ? "For Rent: " : ""}${place} | Palm Beach Rental Pros`;
    const description = rental
      ? `For rent: ${place}${facts ? `, ${facts}` : ""}. ${priceText(loaderData)}. Call or text Paul Schafranick at (561) 255-7285 for availability and showings.`
      : `${place}${facts ? `: ${facts}` : ""}. Listed at ${priceText(loaderData)}. Call or text Paul Schafranick at (561) 255-7285 for current availability.`;
    const url = `${BASE_URL}/listings/${listingSlug(loaderData)}`;
    const image = loaderData.photos?.[0];
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: url },
        ...(image
          ? [
              { property: "og:image", content: image },
              { name: "twitter:image", content: image },
            ]
          : []),
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "RealEstateListing",
            name: loaderData.address,
            url,
            description: loaderData.remarks?.slice(0, 500) || description,
            image: loaderData.photos,
            offers: {
              "@type": "Offer",
              price: loaderData.price,
              priceCurrency: "USD",
              ...(rental
                ? {
                    businessFunction: "http://purl.org/goodrelations/v1#LeaseOut",
                    priceSpecification: {
                      "@type": "UnitPriceSpecification",
                      price: loaderData.price,
                      priceCurrency: "USD",
                      unitText: "MONTH",
                    },
                  }
                : {}),
            },
            about: {
              "@type": "Residence",
              address: {
                "@type": "PostalAddress",
                streetAddress: loaderData.address,
                addressLocality: loaderData.city,
                addressRegion: loaderData.state,
                postalCode: loaderData.zip,
                addressCountry: "US",
              },
              numberOfBedrooms: loaderData.beds,
              numberOfBathroomsTotal: loaderData.baths,
            },
          }),
        },
      ],
    };
  },
  component: ListingPage,
});

/** Last search with its filters, or plain rentals search. */
function useBackSearch(): LastSearch {
  const [search, setSearch] = useState<LastSearch>({ mode: "rent" });
  useEffect(() => {
    const last = loadLastSearch();
    if (last && typeof last === "object")
      setSearch({ ...last, mode: last.mode === "buy" ? "buy" : "rent" });
  }, []);
  return search;
}

/** Track the rental view and decide whether this one needs registration. */
function useRentalGate(l: Listing | null) {
  const [locked, setLocked] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  useEffect(() => {
    captureUtm();
    if (!l || !isRental(l)) return;
    const position = trackView({
      slug: listingSlug(l),
      address: l.address,
      city: l.city,
      rent: l.price,
      beds: l.beds,
      baths: l.baths,
      propertyType: l.propertyType,
      path: `/listings/${listingSlug(l)}`,
      viewedAt: new Date().toISOString(),
    });
    const needsSignup = position > FREE_VIEWS && !isRegistered();
    setLocked(needsSignup);
    setDialogOpen(needsSignup);
    const unlock = () => setLocked(false);
    window.addEventListener("pbrp:registered", unlock);
    return () => window.removeEventListener("pbrp:registered", unlock);
  }, [l?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return { locked, dialogOpen, setDialogOpen, unlock: () => setLocked(false) };
}

function ListingPage() {
  const l = Route.useLoaderData();
  const backSearch = useBackSearch();
  const gate = useRentalGate(l);

  if (!l)
    return (
      <div className="min-h-screen bg-background text-foreground font-body">
        <main className="max-w-5xl mx-auto px-4 py-8">
          <div className="rounded-xl border border-gold/20 bg-card p-6">
            <h1 className="font-display text-xl font-semibold mb-2">
              This listing isn&apos;t available right now
            </h1>
            <p className="text-sm text-muted-foreground mb-4">
              Call or text Paul and he&apos;ll find you similar options.
            </p>
            <div className="flex flex-wrap gap-3">
              <a
                href="tel:+15612557285"
                className="inline-flex items-center gap-2 rounded-md bg-gold px-5 py-2.5 text-sm font-bold text-navy"
              >
                <Phone className="h-4 w-4" /> Call Paul (561) 255-7285
              </a>
              <a
                href="sms:+15612557285"
                className="inline-flex items-center gap-2 rounded-md border border-gold/40 px-5 py-2.5 text-sm font-semibold text-gold"
              >
                <MessageSquare className="h-4 w-4" /> Text Paul
              </a>
            </div>
          </div>
        </main>
      </div>
    );

  const rental = isRental(l);
  const where = `${l.address}, ${l.city}${l.mlsNumber ? ` (MLS# ${l.mlsNumber})` : ""}`;
  const smsBody = encodeURIComponent(`Hi Paul, I'm interested in ${where}. Is it still available?`);
  const photos = l.photos ?? [];

  return (
    <div className="min-h-screen bg-background text-foreground font-body">
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <Link
          to="/search"
          search={backSearch as never}
          className="inline-flex items-center gap-1.5 text-sm text-gold hover:text-gold-light mb-6"
        >
          <ArrowLeft className="h-4 w-4" /> Back to search
        </Link>
        <article>
          {rental ? (
            <span className="inline-block rounded-full border border-gold/40 bg-gold/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-gold">
              For Rent
            </span>
          ) : null}
          <p className="mt-1 text-3xl font-bold text-gold">{priceText(l)}</p>
          <h1 className="font-display text-2xl font-bold mt-1">{l.address}</h1>
          <p className="text-muted-foreground">
            {[l.city, l.state, l.zip].filter(Boolean).join(", ")}
          </p>
          <p className="mt-2 text-sm">
            {l.beds ? `${l.beds} beds` : ""}
            {l.baths ? ` · ${l.baths} baths` : ""}
            {l.sqft ? ` · ${l.sqft.toLocaleString()} sq ft` : ""}
            {l.mlsNumber ? ` · MLS# ${l.mlsNumber}` : ""}
          </p>
          <div className="flex flex-wrap gap-3 my-6">
            <a
              href="tel:+15612557285"
              className="inline-flex items-center gap-2 rounded-md bg-gold px-5 py-3 text-sm font-bold text-navy hover:bg-gold-light"
            >
              <Phone className="h-4 w-4" /> Call (561) 255-7285
            </a>
            <a
              href={`sms:+15612557285?&body=${smsBody}`}
              className="inline-flex items-center gap-2 rounded-md border border-gold/40 px-5 py-3 text-sm font-semibold text-gold hover:bg-gold/10"
            >
              <MessageSquare className="h-4 w-4" /> Text (561) 255-7285
            </a>
          </div>

          {photos.length ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-6 mt-2">
              {photos.slice(0, 9).map((src, i) => (
                <img
                  key={src}
                  src={src}
                  alt={`${l.address} photo ${i + 1}`}
                  loading={i ? "lazy" : "eager"}
                  className={`w-full object-cover rounded ${i === 0 ? "col-span-2 sm:col-span-3 h-72 sm:h-96" : "h-32 sm:h-40"} ${
                    gate.locked && i > 0 ? "blur-md select-none pointer-events-none" : ""
                  }`}
                />
              ))}
            </div>
          ) : null}

          {gate.locked ? (
            <div className="mb-6 overflow-hidden rounded-xl border border-gold/30 bg-card p-6 text-center">
              {l.remarks ? (
                <p
                  aria-hidden="true"
                  className="pointer-events-none select-none text-sm leading-relaxed blur-sm"
                >
                  {l.remarks.slice(0, 280)}
                </p>
              ) : null}
              <div className="mt-4 flex flex-col items-center gap-3">
                <Lock className="h-5 w-5 text-gold" />
                <p className="font-display text-lg font-semibold">Unlock all rental details</p>
                <button
                  type="button"
                  onClick={() => gate.setDialogOpen(true)}
                  className="rounded-md bg-gold px-6 py-3 text-sm font-bold text-navy hover:bg-gold-light"
                >
                  Unlock free
                </button>
              </div>
            </div>
          ) : l.remarks ? (
            <p className="text-sm leading-relaxed whitespace-pre-line">{l.remarks}</p>
          ) : null}

          {l.listingBrokerage && (
            <p className="mt-6 text-xs text-muted-foreground">
              Listing courtesy of {l.listingBrokerage}
              {l.listingAgent ? ` (${l.listingAgent})` : ""}.
            </p>
          )}
          <p className="mt-2 text-[11px] text-muted-foreground">{IDX_DISCLAIMER}</p>
        </article>
      </main>
      {rental ? (
        <RentalLeadDialog
          open={gate.dialogOpen}
          onOpenChange={gate.setDialogOpen}
          source="popup"
          onRegistered={gate.unlock}
        />
      ) : null}
    </div>
  );
}
