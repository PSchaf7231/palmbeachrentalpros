import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { Phone } from "lucide-react";
import { unsubscribeAlert } from "@/lib/alerts/unsubscribe.functions";

export const Route = createFileRoute("/alerts/unsubscribe")({
  validateSearch: (search: Record<string, unknown>) => ({
    token: typeof search.token === "string" ? search.token : "",
  }),
  loaderDeps: ({ search }) => ({ token: search.token }),
  loader: async ({ deps }) => {
    if (!deps.token) return { result: "missing" as const };
    const result = await unsubscribeAlert({ data: { token: deps.token } });
    return { result };
  },
  head: () => ({
    meta: [
      { title: "Unsubscribe | Palm Beach Rental Pros" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: UnsubscribePage,
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = new URL(request.url).searchParams.get("token") ?? "";
        const { unsubscribeByToken } = await import("@/lib/alerts/store.server");
        await unsubscribeByToken(token);
        return new Response("unsubscribed", {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        });
      },
    },
  },
});

function UnsubscribePage() {
  const { result } = Route.useLoaderData();
  const title =
    result === "ok"
      ? "You're unsubscribed"
      : result === "unavailable"
        ? "We couldn't update that just now"
        : "This link doesn't match a saved search";
  const body =
    result === "ok"
      ? "We won't email this search again. If that was a mistake, call Paul and he'll turn it back on."
      : result === "unavailable"
        ? "Email paul@palmbeachrentalpros.com and we'll turn the alerts off."
        : "The link may be old, or this search was already removed.";

  return (
    <div className="min-h-screen bg-background text-foreground font-body">
      <main className="max-w-xl mx-auto px-4 py-16">
        <div className="rounded-xl border border-gold/20 bg-card p-6">
          <h1 className="font-display text-2xl font-bold mb-2">{title}</h1>
          <p className="text-sm text-muted-foreground mb-4">{body}</p>
          <a
            href="tel:+15612557285"
            className="inline-flex items-center gap-2 rounded-md bg-gold px-5 py-2.5 text-sm font-bold text-navy hover:bg-gold-light"
          >
            <Phone className="h-4 w-4" /> Call Paul (561) 255-7285
          </a>
        </div>
      </main>
    </div>
  );
}
