import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Phone, MessageSquare } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { loadLastSearch } from "@/lib/lastSearch";
import { QUALIFIER_QUESTIONS, SMS_CONSENT_TEXT, type QualifierKey } from "@/lib/lead/shared";
import { filtersFromLastSearch, getUtm, getViewed, markRegistered } from "@/lib/lead/tracker";

const fieldClass =
  "w-full rounded-md border border-gold/25 bg-background/60 px-3 py-2.5 text-base text-foreground placeholder:text-muted-foreground/70 focus:border-gold focus:outline-none focus:ring-1 focus:ring-gold/40";

const SUCCESS = "You're all set. We'll send new rentals that match what you've been viewing.";

export type LeadDialogSource = "popup" | "savedSearch";

export function RentalLeadDialog({
  open,
  onOpenChange,
  source,
  onRegistered,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: LeadDialogSource;
  onRegistered?: () => void;
}) {
  const [answers, setAnswers] = useState<Partial<Record<QualifierKey, string>>>({});
  const [smsConsent, setSmsConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const missing = QUALIFIER_QUESTIONS.find((q) => !answers[q.key]);
    if (missing) {
      setStatus("error");
      setMessage(`Please tap an answer for "${missing.label}".`);
      return;
    }
    const form = new FormData(event.currentTarget);
    setStatus("sending");
    setMessage("");
    try {
      const res = await fetch("/api/rental-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: String(form.get("name") ?? ""),
          email: String(form.get("email") ?? ""),
          phone: String(form.get("phone") ?? ""),
          smsConsent,
          qualifiers: answers,
          viewedListings: getViewed(),
          activeFilters: filtersFromLastSearch(loadLastSearch()),
          pagePath: `${window.location.pathname}${window.location.search}`.slice(0, 500),
          utm: getUtm(),
          source,
          website,
        }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setStatus("error");
        setMessage(
          data?.error ||
            "We couldn't send that just now. Please call or text Paul at (561) 255-7285.",
        );
        return;
      }
      markRegistered();
      setStatus("done");
      setMessage(SUCCESS);
      onRegistered?.();
    } catch {
      setStatus("error");
      setMessage("We couldn't send that just now. Please call or text Paul at (561) 255-7285.");
    }
  };

  const title =
    source === "popup"
      ? "Unlock all rental details & get new matches first"
      : "Save this search — get new matches";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-1.5rem)] max-w-md max-h-[92vh] overflow-y-auto rounded-xl border-gold/30 bg-navy p-5 sm:p-6">
        {status === "done" ? (
          <div className="space-y-4 py-2 text-center">
            <DialogTitle className="font-display text-xl text-gold">
              You&apos;re all set
            </DialogTitle>
            <DialogDescription className="text-sm text-foreground/90">{SUCCESS}</DialogDescription>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="w-full rounded-md bg-gold px-5 py-3 text-sm font-bold text-navy hover:bg-gold-light"
            >
              Keep browsing
            </button>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="pr-6">
              <DialogTitle className="font-display text-xl leading-snug text-foreground">
                {title}
              </DialogTitle>
              <DialogDescription className="mt-1.5 text-sm text-muted-foreground">
                Free. Takes about 20 seconds. Paul will send rentals that match what you&apos;ve
                been viewing.
              </DialogDescription>
            </div>

            <div className="grid gap-2.5">
              <input
                name="name"
                required
                autoComplete="name"
                placeholder="Full name"
                aria-label="Full name"
                className={fieldClass}
              />
              <input
                name="email"
                type="email"
                required
                autoComplete="email"
                placeholder="Email"
                aria-label="Email"
                className={fieldClass}
              />
              <input
                name="phone"
                type="tel"
                required
                autoComplete="tel"
                inputMode="tel"
                placeholder="Mobile phone"
                aria-label="Mobile phone"
                className={fieldClass}
              />
            </div>

            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              className="absolute left-[-9999px] h-0 w-0 opacity-0"
            />

            {QUALIFIER_QUESTIONS.map((q) => (
              <fieldset key={q.key}>
                <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-gold">
                  {q.label}
                </legend>
                <div className="flex flex-wrap gap-2">
                  {q.options.map((option) => {
                    const selected = answers[q.key] === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setAnswers((a) => ({ ...a, [q.key]: option }))}
                        className={`min-h-[40px] rounded-full border px-3.5 py-2 text-sm transition-colors ${
                          selected
                            ? "border-gold bg-gold font-semibold text-navy"
                            : "border-gold/30 text-foreground/90 hover:border-gold/70"
                        }`}
                      >
                        {option}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ))}

            <label className="flex items-start gap-2.5 text-[11px] leading-relaxed text-muted-foreground">
              <input
                type="checkbox"
                checked={smsConsent}
                onChange={(e) => setSmsConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 flex-shrink-0 accent-[var(--gold)]"
              />
              <span>
                {SMS_CONSENT_TEXT} See our{" "}
                <Link to="/privacy" className="underline hover:text-gold">
                  Privacy Policy
                </Link>{" "}
                and{" "}
                <Link to="/terms" className="underline hover:text-gold">
                  Terms
                </Link>
                .
              </span>
            </label>

            <button
              type="submit"
              disabled={status === "sending"}
              className="w-full rounded-md bg-gold px-5 py-3 text-base font-bold text-navy hover:bg-gold-light disabled:opacity-60"
            >
              {status === "sending"
                ? "Sending…"
                : source === "popup"
                  ? "Unlock rental details"
                  : "Save my search"}
            </button>

            {status === "error" && message ? (
              <div
                role="alert"
                className="rounded-md border border-gold/40 bg-gold/10 p-3 text-sm text-foreground"
              >
                <p>{message}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <a
                    href="tel:+15612557285"
                    className="inline-flex items-center gap-1.5 rounded-md bg-gold px-3 py-1.5 text-xs font-bold text-navy"
                  >
                    <Phone className="h-3.5 w-3.5" /> Call Paul
                  </a>
                  <a
                    href="sms:+15612557285"
                    className="inline-flex items-center gap-1.5 rounded-md border border-gold/40 px-3 py-1.5 text-xs font-semibold text-gold"
                  >
                    <MessageSquare className="h-3.5 w-3.5" /> Text Paul
                  </a>
                </div>
              </div>
            ) : null}

            <p className="text-center text-xs text-muted-foreground">
              Rather talk? Call or text Paul at{" "}
              <a href="tel:+15612557285" className="font-semibold text-gold">
                (561) 255-7285
              </a>
            </p>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
