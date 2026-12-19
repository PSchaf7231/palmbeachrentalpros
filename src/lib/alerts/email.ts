import { IDX_DISCLAIMER, listingSlug } from "../listings";
import type { AlertCriteria, AlertHit } from "./criteria";

export const REPLY_LINE =
  "Want different areas, more bedrooms, or a different price? Just reply and tell me.";

export const SENDER_NAME = "Paul Schafranick";
export const SENDER_COMPANY = "Palm Beach Rental Pros";
export const SENDER_PHONE = "561-255-7285";
export const SIGNATURE = "Paul Schafranick · Palm Beach Rental Pros";
export const CALL_CTA = "Call or text (561) 255-7285";
export const POSTAL_ADDRESS = "32 SE 2nd Ave #339, Delray Beach, FL 33444";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function money(value: number): string {
  return `$${value.toLocaleString("en-US")}`;
}

function reasonLabel(reason: AlertHit["reason"]): string {
  switch (reason) {
    case "new":
      return "New";
    case "price_change":
      return "Price change";
    default: {
      const neverReason: never = reason;
      return neverReason;
    }
  }
}

export function alertSubject(hits: AlertHit[], criteria: AlertCriteria): string {
  const news = hits.filter((hit) => hit.reason === "new").length;
  const changes = hits.filter((hit) => hit.reason === "price_change").length;
  const place = criteria.cities[0] ?? "Palm Beach County";
  const noun = criteria.propertyType === "buy" ? "home" : "rental";
  const parts: string[] = [];
  if (news) parts.push(`${news} new ${noun}${news === 1 ? "" : "s"}`);
  if (changes) parts.push(`${changes} price change${changes === 1 ? "" : "s"}`);
  return `${parts.join(" and ") || "Listing update"} in ${place}`;
}

export function listingUrl(siteUrl: string, listing: AlertHit["listing"]): string {
  const base = siteUrl.replace(/\/$/, "");
  return `${base}/listings/${listingSlug(listing)}`;
}

export function renderAlertEmail(input: {
  name: string;
  criteria: AlertCriteria;
  hits: AlertHit[];
  unsubscribeUrl: string;
  siteUrl: string;
}): { subject: string; html: string; text: string } {
  const first = input.name.trim().split(/\s+/)[0] || "there";
  const rent = input.criteria.propertyType !== "buy";
  const subject = alertSubject(input.hits, input.criteria);
  const cards = input.hits.map((hit) => {
    const listing = hit.listing;
    const href = listingUrl(input.siteUrl, listing);
    const price = `${money(listing.price)}${rent ? "/mo" : ""}`;
    const facts = [
      listing.beds != null ? `${listing.beds} bd` : "",
      listing.baths != null ? `${listing.baths} ba` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const courtesy = listing.listingBrokerage
      ? `Listing courtesy of ${listing.listingBrokerage}`
      : "Listing courtesy of the listing brokerage.";
    const where = [listing.address, listing.city].filter(Boolean).join(", ");
    return { hit, href, price, facts, courtesy, where };
  });

  const text = [
    `Hi ${first},`,
    "",
    rent ? "Here are rentals that match your search." : "Here are homes that match your search.",
    "",
    ...cards.flatMap((card) => [
      `${reasonLabel(card.hit.reason)}: ${card.where}`,
      card.price,
      card.facts,
      card.href,
      card.courtesy,
      IDX_DISCLAIMER,
      "",
    ]),
    REPLY_LINE,
    "",
    SIGNATURE,
    CALL_CTA,
    "",
    `Unsubscribe: ${input.unsubscribeUrl}`,
    POSTAL_ADDRESS,
  ].join("\n");

  const htmlCards = cards
    .map((card) => {
      const photo = card.hit.listing.photoUrl
        ? `<img src="${escapeHtml(card.hit.listing.photoUrl)}" alt="${escapeHtml(card.where)}" width="560" style="width:100%;max-width:560px;height:auto;border-radius:8px;display:block;" />`
        : "";
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border:1px solid #e6d7a8;border-radius:8px;">
        <tr><td style="padding:16px;font-family:Georgia,'Times New Roman',serif;color:#1b2437;">
          <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#8a6d2f;">${escapeHtml(reasonLabel(card.hit.reason))}</p>
          ${photo}
          <p style="margin:12px 0 4px;font-size:20px;font-weight:bold;color:#8a6d2f;">${escapeHtml(card.price)}</p>
          <p style="margin:0 0 4px;font-size:16px;"><a href="${escapeHtml(card.href)}" style="color:#1b2437;">${escapeHtml(card.where)}</a></p>
          <p style="margin:0 0 8px;font-size:14px;color:#5c6570;">${escapeHtml(card.facts)}</p>
          <p style="margin:0 0 8px;font-size:12px;color:#5c6570;">${escapeHtml(card.courtesy)}</p>
          <p style="margin:0;font-size:11px;line-height:1.4;color:#6b7280;">${escapeHtml(IDX_DISCLAIMER)}</p>
        </td></tr>
      </table>`;
    })
    .join("");

  const html = `<div style="background:#f7f4ee;padding:24px 12px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;">
      <tr><td style="padding:24px;font-family:Georgia,'Times New Roman',serif;color:#1b2437;">
        <p style="margin:0 0 12px;">Hi ${escapeHtml(first)},</p>
        <p style="margin:0 0 16px;">${rent ? "Here are rentals that match your search." : "Here are homes that match your search."}</p>
        ${htmlCards}
        <p style="margin:8px 0 16px;">${escapeHtml(REPLY_LINE)}</p>
        <p style="margin:0 0 12px;font-weight:bold;">${escapeHtml(SIGNATURE)}</p>
        <p style="margin:0 0 20px;"><a href="tel:+15612557285" style="display:inline-block;background:#c9a14a;color:#1b2437;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:6px;">${escapeHtml(CALL_CTA)}</a></p>
        <p style="margin:0 0 8px;font-size:13px;"><a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#8a6d2f;">Unsubscribe</a></p>
        <p style="margin:0;font-size:11px;color:#6b7280;">${escapeHtml(POSTAL_ADDRESS)}</p>
      </td></tr>
    </table>
  </div>`;

  return { subject, html, text };
}
