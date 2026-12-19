import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { saveLastSearch } from "@/lib/lastSearch";
import { ArrowLeft, Bell, Phone, MessageSquare } from "lucide-react";
import { SaveSearch } from "@/components/site/SaveSearch";
import { RentalLeadDialog } from "@/components/site/RentalLeadDialog";
import { captureUtm, isRegistered } from "@/lib/lead/tracker";
import { SearchBox } from "@/components/site/SearchBox";
import {
  IDX_DISCLAIMER,
  getListingsProvider,
  listingSlug,
  type SearchMode,
  type RentalTerm,
} from "@/lib/listings";

interface SearchSchema {
  mode: SearchMode;
  area?: string;
  term?: RentalTerm;
  beds?: number;
  minBeds?: number;
  maxBeds?: number;
  minBaths?: number;
  maxBaths?: number;
  minPrice?: number;
  maxPrice?: number;
  page?: number;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

export const Route = createFileRoute("/search")({
  validateSearch: (s: Record<string, unknown>): SearchSchema => ({
    mode: s.mode === "buy" ? "buy" : "rent",
    area: typeof s.area === "string" && s.area ? s.area : undefined,
    term: s.term === "annual" || s.term === "seasonal" ? s.term : undefined,
    beds: num(s.beds),
    minBeds: num(s.minBeds),
    maxBeds: num(s.maxBeds),
    minBaths: num(s.minBaths),
    maxBaths: num(s.maxBaths),
    minPrice: num(s.minPrice),
    maxPrice: num(s.maxPrice),
    page: num(s.page),
  }),
  head: () => ({
    meta: [{ title: "Search | Palm Beach Rental Pros" }, { name: "robots", content: "noindex" }],
  }),
  component: SearchPage,
});

function SearchPage() {
  const params = Route.useSearch();
  const navigate = useNavigate();
  useEffect(() => saveLastSearch(params), [params]);
  const [saveOpen, setSaveOpen] = useState(false);
  const [registered, setRegistered] = useState(false);
  useEffect(() => {
    captureUtm();
    setRegistered(isRegistered());
  }, []);
  const page = params.page ?? 1;
  const goPage = (n: number) => {
    navigate({ to: "/search", search: { ...params, page: n > 1 ? n : undefined } });
    window.scrollTo({ top: 0 });
  };
  const { data, isLoading } = useQuery({
    queryKey: ["listings", params],
    staleTime: 5 * 60 * 1000,
    queryFn: () => getListingsProvider().search(params),
  });

  const label = params.mode === "rent" ? "rentals" : "homes for sale";
  const rentMode = params.mode === "rent";

  return (
    <div className="min-h-screen bg-background text-foreground font-body">
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm text-gold hover:text-gold-light mb-6"
        >
          <ArrowLeft className="h-4 w-4" /> Palm Beach Rental Pros
        </Link>
        {rentMode && !registered ? (
          <div className="mb-6 flex flex-col gap-3 rounded-xl border border-gold/30 bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Bell className="h-4 w-4 flex-shrink-0 text-gold" />
              Get new rentals that match this search before they&apos;re gone.
            </p>
            <button
              type="button"
              onClick={() => setSaveOpen(true)}
              className="rounded-md bg-gold px-4 py-2.5 text-sm font-bold text-navy hover:bg-gold-light"
            >
              Save this search — get new matches
            </button>
          </div>
        ) : null}
        {rentMode ? (
          <RentalLeadDialog
            open={saveOpen}
            onOpenChange={setSaveOpen}
            source="savedSearch"
            onRegistered={() => setRegistered(true)}
          />
        ) : null}
        <div className="grid md:grid-cols-[360px_1fr] gap-8 items-start">
          <div>
            <SearchBox initialMode={params.mode} initial={params} />
            {rentMode ? null : (
              <SaveSearch
                filters={{
                  mode: params.mode,
                  area: params.area,
                  minBeds: params.minBeds,
                  maxBeds: params.maxBeds,
                  minBaths: params.minBaths,
                  maxBaths: params.maxBaths,
                  minPrice: params.minPrice,
                  maxPrice: params.maxPrice,
                }}
              />
            )}
          </div>
          <section>
            <h1 className="font-display text-2xl sm:text-3xl font-bold mb-3">
              {params.mode === "rent" ? "Rentals" : "Homes for sale"}
              {params.area ? ` in ${params.area}` : " in Palm Beach County"}
            </h1>
            {isLoading ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : data && data.listings.length > 0 ? (
              <>
                <ul className="grid sm:grid-cols-2 gap-4">
                  {data.listings.map((l) => (
                    <li
                      key={l.id}
                      className="rounded-lg border border-gold/15 bg-card overflow-hidden text-sm"
                    >
                      <Link
                        to="/listings/$slug"
                        params={{ slug: listingSlug(l) }}
                        className="block hover:opacity-90"
                      >
                        {l.photoUrl ? (
                          <img
                            src={l.photoUrl}
                            alt={`${l.address}, ${l.city}`}
                            loading="lazy"
                            className="h-44 w-full object-cover"
                          />
                        ) : (
                          <div className="h-44 w-full bg-muted" />
                        )}
                        <div className="p-4">
                          <p className="text-lg font-bold text-gold">
                            ${l.price.toLocaleString()}
                            {params.mode === "rent" ? "/mo" : ""}
                          </p>
                          <p className="font-semibold">
                            {l.address}, {l.city}
                          </p>
                          <p className="text-muted-foreground">
                            {l.beds ? `${l.beds} bd` : ""}
                            {l.baths ? ` · ${l.baths} ba` : ""}
                            {l.mlsNumber ? ` · MLS# ${l.mlsNumber}` : ""}
                          </p>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className="mt-6 flex items-center justify-between text-sm">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => goPage(page - 1)}
                    className="rounded-md border border-gold/40 px-4 py-2 text-gold disabled:opacity-30"
                  >
                    ← Previous
                  </button>
                  <span className="text-muted-foreground">Page {page}</span>
                  <button
                    type="button"
                    disabled={data.listings.length < 24}
                    onClick={() => goPage(page + 1)}
                    className="rounded-md border border-gold/40 px-4 py-2 text-gold disabled:opacity-30"
                  >
                    Next →
                  </button>
                </div>
                <p className="mt-6 text-[11px] text-muted-foreground">{IDX_DISCLAIMER}</p>
              </>
            ) : (
              <div className="rounded-xl border border-gold/20 bg-card p-6">
                <h2 className="font-display text-lg font-semibold mb-2">
                  {data?.status === "unavailable"
                    ? `Live ${label} are taking a moment to load.`
                    : `No ${label} match these filters right now.`}
                </h2>
                <p className="text-sm text-muted-foreground mb-4">
                  {data?.status === "unavailable"
                    ? "Please try again in a minute, or call or text Paul at (561) 255-7285."
                    : "Try widening your search, or call or text Paul at (561) 255-7285."}
                </p>
                <div className="flex flex-wrap gap-3">
                  <a
                    href="tel:+15612557285"
                    className="inline-flex items-center gap-2 rounded-md bg-gold px-5 py-2.5 text-sm font-bold text-navy hover:bg-gold-light"
                  >
                    <Phone className="h-4 w-4" /> Call Paul (561) 255-7285
                  </a>
                  <a
                    href="sms:+15612557285"
                    className="inline-flex items-center gap-2 rounded-md border border-gold/40 px-5 py-2.5 text-sm font-semibold text-gold hover:bg-gold/10"
                  >
                    <MessageSquare className="h-4 w-4" /> Text Paul
                  </a>
                </div>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
