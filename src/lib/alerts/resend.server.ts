import process from "node:process";

export function resendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export function alertsSiteUrl(): string {
  const raw = process.env.ALERTS_SITE_URL?.trim() || "https://palmbeachrentalpros.com";
  return raw.replace(/\/$/, "");
}

export async function sendAlertEmail(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  unsubscribeUrl: string;
}): Promise<{ ok: true } | { ok: false; reason: "not_configured" | "failed" }> {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return { ok: false, reason: "not_configured" };
  const from =
    process.env.ALERTS_FROM?.trim() || "Paul Schafranick · Palm Beach Rental Pros <alerts@palmbeachrentalpros.com>";
  const replyTo = process.env.ALERTS_REPLY_TO?.trim() || "paul@palmbeachrentalpros.com";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [input.to],
        reply_to: replyTo,
        subject: input.subject,
        html: input.html,
        text: input.text,
        headers: {
          "List-Unsubscribe": `<${input.unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(`[alerts] Resend failed HTTP ${res.status} ${body.slice(0, 300)}`);
      return { ok: false, reason: "failed" };
    }
    return { ok: true };
  } catch (error) {
    console.error(
      "[alerts] Resend request failed",
      error instanceof Error ? error.message : "error",
    );
    return { ok: false, reason: "failed" };
  }
}
