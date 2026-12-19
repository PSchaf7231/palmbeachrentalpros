import { useState } from "react";
import type { PropertyKind } from "@/lib/alerts/criteria";

const fieldClass =
  "w-full rounded-md border border-gold/20 bg-background/50 px-3 py-2 text-sm text-foreground focus:border-gold focus:outline-none focus:ring-1 focus:ring-gold/30";

export type SaveSearchFilters = {
  mode: PropertyKind;
  area?: string;
  minBeds?: number;
  maxBeds?: number;
  minBaths?: number;
  maxBaths?: number;
  minPrice?: number;
  maxPrice?: number;
};

export function SaveSearch({ filters }: { filters: SaveSearchFilters }) {
  const [open, setOpen] = useState(false);
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = useState("");

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-3 w-full rounded-md border border-gold/40 px-5 py-2.5 text-sm font-semibold text-gold hover:bg-gold/10"
      >
        Save this search
      </button>
    );
  }

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!consent) {
      setStatus("error");
      setMessage("Please check the consent box.");
      return;
    }
    const form = new FormData(event.currentTarget);
    setStatus("saving");
    setMessage("");
    try {
      const res = await fetch("/api/alerts/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: String(form.get("name") ?? ""),
          email: String(form.get("email") ?? ""),
          phone: String(form.get("phone") ?? ""),
          consent: true,
          website,
          mode: filters.mode,
          area: filters.area ?? "",
          minBeds: filters.minBeds,
          maxBeds: filters.maxBeds,
          minBaths: filters.minBaths,
          maxBaths: filters.maxBaths,
          minPrice: filters.minPrice,
          maxPrice: filters.maxPrice,
        }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setStatus("error");
        setMessage(data?.error || "We couldn't save that. Call Paul and he'll set the alerts up.");
        return;
      }
      setStatus("saved");
      setMessage(
        "Saved. We'll email new and price-changed listings that match. Reply to any email to change it.",
      );
    } catch {
      setStatus("error");
      setMessage("We couldn't save that. Call Paul at 561-255-7285.");
    }
  };

  return (
    <form
      onSubmit={onSubmit}
      className="mt-3 rounded-xl border border-gold/20 bg-card/80 p-4 space-y-3"
    >
      <div>
        <h2 className="font-display text-lg font-semibold">Save this search</h2>
        <p className="text-xs text-muted-foreground">
          We&apos;ll email new and price-changed listings that match the filters you&apos;re looking
          at.
        </p>
      </div>
      <label className="block text-xs font-medium text-foreground/80">
        Name
        <input name="name" required autoComplete="name" className={fieldClass} />
      </label>
      <label className="block text-xs font-medium text-foreground/80">
        Email
        <input name="email" type="email" required autoComplete="email" className={fieldClass} />
      </label>
      <label className="block text-xs font-medium text-foreground/80">
        Phone
        <input name="phone" type="tel" required autoComplete="tel" className={fieldClass} />
      </label>
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        value={website}
        onChange={(event) => setWebsite(event.target.value)}
        className="absolute left-[-9999px] h-0 w-0 opacity-0"
      />
      <label className="flex items-start gap-2 text-xs text-foreground/80">
        <input
          type="checkbox"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
          className="mt-0.5 accent-[var(--gold)]"
          required
        />
        <span>
          Email me when new or price-changed listings match this search. I can unsubscribe in one
          click.
        </span>
      </label>
      <button
        type="submit"
        disabled={status === "saving" || !consent}
        className="w-full rounded-md bg-gold px-5 py-2.5 text-sm font-bold text-navy hover:bg-gold-light disabled:opacity-50"
      >
        {status === "saving" ? "Saving…" : "Save this search"}
      </button>
      {message ? (
        <p className={`text-xs ${status === "error" ? "text-gold" : "text-muted-foreground"}`}>
          {message}
        </p>
      ) : null}
    </form>
  );
}
