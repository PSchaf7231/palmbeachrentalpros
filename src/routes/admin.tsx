import type { ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { getAdminPage } from "@/lib/alerts/admin.functions";
import { describeCriteria, type SearchStatus } from "@/lib/alerts/criteria";

const fieldClass =
  "w-full rounded-md border border-gold/20 bg-background/50 px-3 py-2 text-sm text-foreground focus:border-gold focus:outline-none focus:ring-1 focus:ring-gold/30";

export const Route = createFileRoute("/admin")({
  validateSearch: (search: Record<string, unknown>) => ({
    error: search.error === "1" ? ("1" as const) : undefined,
  }),
  loader: () => getAdminPage(),
  head: () => ({
    meta: [
      { title: "Listing alerts | Palm Beach Rental Pros" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminPage,
});

function when(iso: string | null): string {
  if (!iso) return "Not emailed yet";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

function statusLabel(status: SearchStatus): string {
  switch (status) {
    case "active":
      return "Active";
    case "paused":
      return "Paused";
    case "unsubscribed":
      return "Unsubscribed";
    default: {
      const neverStatus: never = status;
      return neverStatus;
    }
  }
}

function crmLabel(status: string | null): string {
  switch (status) {
    case "ok":
      return "HighLevel synced";
    case "failed":
      return "HighLevel failed";
    case "skipped":
      return "HighLevel not configured";
    default:
      return "HighLevel pending";
  }
}

function AdminPage() {
  const data = Route.useLoaderData();
  const { error } = Route.useSearch();

  return (
    <div className="min-h-screen bg-background text-foreground font-body">
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
        <h1 className="font-display text-3xl font-bold mb-2">Listing alerts</h1>
        <p className="text-sm text-muted-foreground mb-6">
          Saved searches that email new and price-changed listings.
        </p>
        {data.state === "unconfigured" ? (
          <p className="rounded-xl border border-gold/20 bg-card p-6 text-sm">
            Admin isn&apos;t set up yet. Add an <span className="text-gold">ADMIN_PASSWORD</span>{" "}
            environment variable, then reload this page.
          </p>
        ) : null}
        {data.state === "login" ? (
          <form
            method="post"
            action="/api/admin"
            className="rounded-xl border border-gold/20 bg-card p-6 space-y-3 max-w-sm"
          >
            <input type="hidden" name="intent" value="login" />
            <label htmlFor="admin-password" className="block text-sm font-medium">
              Password
            </label>
            <input
              id="admin-password"
              name="password"
              type="password"
              required
              autoComplete="current-password"
              className={fieldClass}
            />
            {error === "1" ? (
              <p className="text-sm text-gold">That password doesn&apos;t match.</p>
            ) : null}
            <button
              type="submit"
              className="rounded-md bg-gold px-5 py-2.5 text-sm font-bold text-navy hover:bg-gold-light"
            >
              Sign in
            </button>
          </form>
        ) : null}
        {data.state === "no-database" ? (
          <SignedIn>
            <p className="rounded-xl border border-gold/20 bg-card p-6 text-sm">
              The database isn&apos;t connected yet. Add{" "}
              <span className="text-gold">DATABASE_URL</span> and reload.
            </p>
          </SignedIn>
        ) : null}
        {data.state === "ready" ? (
          <SignedIn>
            {data.searches.length === 0 ? (
              <p className="text-sm text-muted-foreground">No saved searches yet.</p>
            ) : (
              <ul className="space-y-4">
                {data.searches.map((search) => (
                  <li key={search.id} className="rounded-xl border border-gold/20 bg-card p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold">{search.name}</p>
                        <p className="text-sm text-muted-foreground">
                          {search.email}
                          {search.phone ? ` · ${search.phone}` : ""}
                        </p>
                      </div>
                      <p className="text-xs uppercase tracking-wider text-gold">
                        {statusLabel(search.status)}
                      </p>
                    </div>
                    <p className="mt-3 text-sm whitespace-pre-line">{describeCriteria(search)}</p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      Saved {when(search.createdAt)} · Last email {when(search.lastSentAt)} ·{" "}
                      {crmLabel(search.highlevelStatus)} · {search.source}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {search.status === "active" ? (
                        <form method="post" action="/api/admin">
                          <input type="hidden" name="intent" value="pause" />
                          <input type="hidden" name="id" value={search.id} />
                          <button
                            type="submit"
                            className="rounded-md border border-gold/40 px-4 py-2 text-sm text-gold hover:bg-gold/10"
                          >
                            Pause
                          </button>
                        </form>
                      ) : null}
                      {search.status === "paused" ? (
                        <form method="post" action="/api/admin">
                          <input type="hidden" name="intent" value="resume" />
                          <input type="hidden" name="id" value={search.id} />
                          <button
                            type="submit"
                            className="rounded-md border border-gold/40 px-4 py-2 text-sm text-gold hover:bg-gold/10"
                          >
                            Resume
                          </button>
                        </form>
                      ) : null}
                    </div>
                    <details className="mt-4">
                      <summary className="cursor-pointer text-sm text-gold">Edit criteria</summary>
                      <form
                        method="post"
                        action="/api/admin"
                        className="mt-3 grid sm:grid-cols-2 gap-3"
                      >
                        <input type="hidden" name="intent" value="update" />
                        <input type="hidden" name="id" value={search.id} />
                        <label className="block text-xs sm:col-span-2 space-y-1">
                          Cities
                          <input
                            name="cities"
                            defaultValue={search.cities.join(", ")}
                            className={fieldClass}
                          />
                        </label>
                        <label className="block text-xs sm:col-span-2 space-y-1">
                          ZIPs
                          <textarea
                            name="zips"
                            defaultValue={search.zips.join(", ")}
                            rows={3}
                            className={fieldClass}
                          />
                        </label>
                        <label className="block text-xs space-y-1">
                          Min beds
                          <input
                            name="minBeds"
                            inputMode="numeric"
                            defaultValue={search.minBeds ?? ""}
                            className={fieldClass}
                          />
                        </label>
                        <label className="block text-xs space-y-1">
                          Max beds
                          <input
                            name="maxBeds"
                            inputMode="numeric"
                            defaultValue={search.maxBeds ?? ""}
                            className={fieldClass}
                          />
                        </label>
                        <label className="block text-xs space-y-1">
                          Min baths
                          <input
                            name="minBaths"
                            inputMode="numeric"
                            defaultValue={search.minBaths ?? ""}
                            className={fieldClass}
                          />
                        </label>
                        <label className="block text-xs space-y-1">
                          Max baths
                          <input
                            name="maxBaths"
                            inputMode="numeric"
                            defaultValue={search.maxBaths ?? ""}
                            className={fieldClass}
                          />
                        </label>
                        <label className="block text-xs space-y-1">
                          Min price
                          <input
                            name="minPrice"
                            inputMode="numeric"
                            defaultValue={search.minPrice ?? ""}
                            className={fieldClass}
                          />
                        </label>
                        <label className="block text-xs space-y-1">
                          Max price
                          <input
                            name="maxPrice"
                            inputMode="numeric"
                            defaultValue={search.maxPrice ?? ""}
                            className={fieldClass}
                          />
                        </label>
                        <label className="block text-xs space-y-1">
                          Type
                          <select
                            name="propertyType"
                            defaultValue={search.propertyType}
                            className={fieldClass}
                          >
                            <option value="rent">Rent</option>
                            <option value="buy">Buy</option>
                          </select>
                        </label>
                        <label className="block text-xs space-y-1">
                          Status
                          <select name="status" defaultValue={search.status} className={fieldClass}>
                            <option value="active">Active</option>
                            <option value="paused">Paused</option>
                            <option value="unsubscribed">Unsubscribed</option>
                          </select>
                        </label>
                        <label className="block text-xs sm:col-span-2 space-y-1">
                          Source property
                          <input
                            name="sourceProperty"
                            defaultValue={search.sourceProperty ?? ""}
                            className={fieldClass}
                          />
                        </label>
                        <button
                          type="submit"
                          className="sm:col-span-2 rounded-md bg-gold px-5 py-2.5 text-sm font-bold text-navy hover:bg-gold-light"
                        >
                          Save changes
                        </button>
                      </form>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </SignedIn>
        ) : null}
      </main>
    </div>
  );
}

function SignedIn({ children }: { children: ReactNode }) {
  return (
    <div>
      <form method="post" action="/api/admin" className="mb-6">
        <input type="hidden" name="intent" value="logout" />
        <button type="submit" className="text-sm text-gold hover:text-gold-light">
          Sign out
        </button>
      </form>
      {children}
    </div>
  );
}
