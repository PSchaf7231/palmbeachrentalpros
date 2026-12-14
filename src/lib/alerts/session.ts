const textEncoder = new TextEncoder();

export const ADMIN_COOKIE = "pbrp_admin";
export const ADMIN_MAX_AGE = 60 * 60 * 24 * 14;

export function secretsMatch(
  provided: string | null | undefined,
  expected: string | null | undefined,
): boolean {
  if (!provided || !expected) return false;
  const a = textEncoder.encode(provided);
  const b = textEncoder.encode(expected);
  let diff = a.length === b.length ? 0 : 1;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function newToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}

async function hmac(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, textEncoder.encode(value));
  return base64url(new Uint8Array(sig));
}

export async function mintAdminCookie(password: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ADMIN_MAX_AGE;
  const payload = `v1.${exp}`;
  const sig = await hmac(password, payload);
  return `${payload}.${sig}`;
}

export async function adminSessionValid(
  cookie: string | undefined,
  password: string | undefined,
): Promise<boolean> {
  if (!cookie || !password) return false;
  const parts = cookie.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return false;
  const expected = await hmac(password, `${parts[0]}.${parts[1]}`);
  return secretsMatch(parts[2], expected);
}

export function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
}

export function adminSetCookie(value: string, maxAge: number, secure: boolean): string {
  const secureAttr = secure ? "; Secure" : "";
  return `${ADMIN_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureAttr}`;
}
