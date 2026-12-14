import process from "node:process";
import { getRequest } from "@tanstack/react-start/server";
import { normalizeCriteria, type AlertCriteria, type SearchStatus } from "./criteria";
import { json } from "./respond";
import {
  ADMIN_COOKIE,
  ADMIN_MAX_AGE,
  adminSessionValid,
  adminSetCookie,
  mintAdminCookie,
  readCookie,
  secretsMatch,
} from "./session";
import { listSearches, setSearchStatus, updateSearch, type SavedSearch } from "./store.server";

export type AdminSearch = Omit<SavedSearch, "unsubscribeToken" | "highlevelContactId">;

export type AdminPageData =
  | { state: "unconfigured" }
  | { state: "login" }
  | { state: "no-database" }
  | { state: "ready"; searches: AdminSearch[] };

function publicSearch(row: SavedSearch): AdminSearch {
  const { unsubscribeToken: _token, highlevelContactId: _contact, ...rest } = row;
  return rest;
}

function password(): string | undefined {
  const value = process.env.ADMIN_PASSWORD?.trim();
  return value || undefined;
}

function secureCookie(): boolean {
  return process.env.NODE_ENV === "production";
}

export async function loadAdminPageData(): Promise<AdminPageData> {
  const secret = password();
  if (!secret) return { state: "unconfigured" };
  const request = getRequest();
  const cookie = readCookie(request.headers.get("cookie"), ADMIN_COOKIE);
  if (!(await adminSessionValid(cookie, secret))) return { state: "login" };
  const searches = await listSearches();
  if (!searches) return { state: "no-database" };
  return { state: "ready", searches: searches.map(publicSearch) };
}

function redirect(location: string, setCookie?: string): Response {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  if (setCookie) headers.set("Set-Cookie", setCookie);
  return new Response(null, { status: 303, headers });
}

function splitList(value: string): string[] {
  return value
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function numField(value: FormDataEntryValue | null): number | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function formStatus(value: FormDataEntryValue | null): SearchStatus {
  switch (value) {
    case "active":
    case "paused":
    case "unsubscribed":
      return value;
    default:
      return "active";
  }
}

function formCriteria(form: FormData): AlertCriteria {
  const source = String(form.get("sourceProperty") ?? "").trim();
  return normalizeCriteria({
    cities: splitList(String(form.get("cities") ?? "")),
    zips: splitList(String(form.get("zips") ?? "")),
    minBeds: numField(form.get("minBeds")),
    maxBeds: numField(form.get("maxBeds")),
    minBaths: numField(form.get("minBaths")),
    maxBaths: numField(form.get("maxBaths")),
    minPrice: numField(form.get("minPrice")),
    maxPrice: numField(form.get("maxPrice")),
    propertyType: form.get("propertyType") === "buy" ? "buy" : "rent",
    sourceProperty: source || undefined,
  });
}

async function requireSession(request: Request, secret: string): Promise<boolean> {
  const cookie = readCookie(request.headers.get("cookie"), ADMIN_COOKIE);
  return adminSessionValid(cookie, secret);
}

export async function postAdmin(request: Request): Promise<Response> {
  const secret = password();
  if (!secret) return redirect("/admin");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent === "login") {
    const given = String(form.get("password") ?? "");
    if (!secretsMatch(given, secret)) return redirect("/admin?error=1");
    const cookie = await mintAdminCookie(secret);
    return redirect("/admin", adminSetCookie(cookie, ADMIN_MAX_AGE, secureCookie()));
  }
  if (!(await requireSession(request, secret))) return redirect("/admin?error=1");
  if (intent === "logout") return redirect("/admin", adminSetCookie("", 0, secureCookie()));
  const id = String(form.get("id") ?? "");
  if (intent === "pause") {
    await setSearchStatus(id, "paused");
    return redirect("/admin");
  }
  if (intent === "resume") {
    await setSearchStatus(id, "active");
    return redirect("/admin");
  }
  if (intent === "update") {
    await updateSearch(id, formCriteria(form), formStatus(form.get("status")));
    return redirect("/admin");
  }
  return json({ ok: false, error: "Unknown action." }, 400);
}
