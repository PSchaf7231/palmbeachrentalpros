import process from "node:process";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import {
  criteriaKey,
  normalizeCriteria,
  type AlertCriteria,
  type SearchStatus,
  type SentPrice,
} from "./criteria";

type Sql = NeonQueryFunction<false, false>;

export type SavedSearch = AlertCriteria & {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  source: string;
  createdAt: string;
  lastSentAt: string | null;
  lastCheckedAt: string | null;
  status: SearchStatus;
  unsubscribeToken: string;
  highlevelStatus: string | null;
  highlevelContactId: string | null;
};

export type NewSearch = {
  name: string;
  email: string;
  phone: string | null;
  criteria: AlertCriteria;
  source: string;
  token: string;
  consentAt: string;
};

const ready = new Map<string, Promise<void>>();

export function databaseUrl(): string | null {
  const url = process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim();
  return url || null;
}

function asInt(value: unknown): number | undefined {
  if (value == null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : undefined;
}

function asIso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value) {
    const n = Date.parse(value);
    return Number.isNaN(n) ? null : new Date(n).toISOString();
  }
  return null;
}

function asStringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  if (typeof value === "string") {
    try {
      return asStringList(JSON.parse(value));
    } catch {
      return [];
    }
  }
  return [];
}

function asStatus(value: unknown): SearchStatus {
  switch (value) {
    case "active":
    case "paused":
    case "unsubscribed":
      return value;
    default:
      return "active";
  }
}

function mapSearch(row: Record<string, unknown>): SavedSearch {
  const criteria = normalizeCriteria({
    cities: asStringList(row.cities),
    zips: asStringList(row.zips),
    minBeds: asInt(row.min_beds),
    maxBeds: asInt(row.max_beds),
    minBaths: asInt(row.min_baths),
    maxBaths: asInt(row.max_baths),
    minPrice: asInt(row.min_price),
    maxPrice: asInt(row.max_price),
    propertyType: row.property_type === "buy" ? "buy" : "rent",
    sourceProperty: row.source_property == null ? undefined : String(row.source_property),
  });
  return {
    ...criteria,
    id: String(row.id),
    name: String(row.name ?? ""),
    email: String(row.email ?? ""),
    phone: row.phone == null || row.phone === "" ? null : String(row.phone),
    source: String(row.source ?? ""),
    createdAt: asIso(row.created_at) ?? new Date(0).toISOString(),
    lastSentAt: asIso(row.last_sent_at),
    lastCheckedAt: asIso(row.last_checked_at),
    status: asStatus(row.status),
    unsubscribeToken: String(row.unsubscribe_token ?? ""),
    highlevelStatus: row.highlevel_status == null ? null : String(row.highlevel_status),
    highlevelContactId: row.highlevel_contact_id == null ? null : String(row.highlevel_contact_id),
  };
}

async function migrate(sql: Sql): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS saved_searches (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      email text NOT NULL,
      phone text,
      cities jsonb NOT NULL DEFAULT '[]'::jsonb,
      zips jsonb NOT NULL DEFAULT '[]'::jsonb,
      min_beds integer,
      max_beds integer,
      min_baths integer,
      max_baths integer,
      min_price integer,
      max_price integer,
      property_type text NOT NULL DEFAULT 'rent',
      source_property text,
      source text NOT NULL DEFAULT 'api',
      criteria_key text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now(),
      last_sent_at timestamptz,
      last_checked_at timestamptz,
      locked_at timestamptz,
      status text NOT NULL DEFAULT 'active',
      unsubscribe_token text NOT NULL UNIQUE,
      consent_at timestamptz,
      highlevel_contact_id text,
      highlevel_status text,
      CONSTRAINT saved_searches_status_check CHECK (status IN ('active', 'paused', 'unsubscribed')),
      CONSTRAINT saved_searches_type_check CHECK (property_type IN ('rent', 'buy'))
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS alert_deliveries (
      search_id uuid NOT NULL REFERENCES saved_searches(id) ON DELETE CASCADE,
      listing_key text NOT NULL,
      price integer NOT NULL,
      sent_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (search_id, listing_key)
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS saved_searches_status_idx ON saved_searches (status)`;
  await sql`CREATE INDEX IF NOT EXISTS saved_searches_email_idx ON saved_searches (lower(email))`;
}

async function getSql(): Promise<Sql | null> {
  const url = databaseUrl();
  if (!url) return null;
  let pending = ready.get(url);
  if (!pending) {
    const sql = neon(url);
    pending = migrate(sql).catch((error: unknown) => {
      ready.delete(url);
      throw error;
    });
    ready.set(url, pending);
  }
  try {
    await pending;
  } catch (error) {
    console.error(
      "[alerts] database schema failed",
      error instanceof Error ? error.message : "error",
    );
    return null;
  }
  return neon(url);
}

function numOrNull(value: number | undefined): number | null {
  return value == null ? null : value;
}

export async function findDuplicate(
  email: string,
  criteria: AlertCriteria,
): Promise<SavedSearch | null> {
  const sql = await getSql();
  if (!sql) return null;
  const source = criteria.sourceProperty ?? null;
  const key = criteriaKey(criteria);
  const rows = await sql`
    SELECT * FROM saved_searches
    WHERE lower(email) = ${email}
      AND status = 'active'
      AND (
        (${source}::text IS NOT NULL AND source_property = ${source})
        OR (${source}::text IS NULL AND source_property IS NULL AND criteria_key = ${key})
      )
    ORDER BY created_at DESC
    LIMIT 1
  `;
  const row = rows[0] as Record<string, unknown> | undefined;
  return row ? mapSearch(row) : null;
}

export async function recentSearchCount(email: string): Promise<number | null> {
  const sql = await getSql();
  if (!sql) return null;
  const rows = await sql`
    SELECT count(*)::int AS n FROM saved_searches
    WHERE lower(email) = ${email} AND created_at > now() - interval '1 hour'
  `;
  return asInt((rows[0] as { n?: unknown } | undefined)?.n) ?? 0;
}

export async function insertSearch(input: NewSearch): Promise<SavedSearch | null> {
  const sql = await getSql();
  if (!sql) return null;
  const c = input.criteria;
  const rows = await sql`
    INSERT INTO saved_searches (
      name, email, phone, cities, zips, min_beds, max_beds, min_baths, max_baths,
      min_price, max_price, property_type, source_property, source, criteria_key,
      unsubscribe_token, consent_at, status
    ) VALUES (
      ${input.name},
      ${input.email},
      ${input.phone},
      ${JSON.stringify(c.cities)}::jsonb,
      ${JSON.stringify(c.zips)}::jsonb,
      ${numOrNull(c.minBeds)},
      ${numOrNull(c.maxBeds)},
      ${numOrNull(c.minBaths)},
      ${numOrNull(c.maxBaths)},
      ${numOrNull(c.minPrice)},
      ${numOrNull(c.maxPrice)},
      ${c.propertyType},
      ${c.sourceProperty ?? null},
      ${input.source},
      ${criteriaKey(c)},
      ${input.token},
      ${input.consentAt},
      'active'
    )
    RETURNING *
  `;
  const row = rows[0] as Record<string, unknown> | undefined;
  return row ? mapSearch(row) : null;
}

export async function setHighLevel(
  id: string,
  status: string,
  contactId: string | null,
): Promise<void> {
  const sql = await getSql();
  if (!sql) return;
  await sql`
    UPDATE saved_searches
    SET highlevel_status = ${status}, highlevel_contact_id = ${contactId}
    WHERE id = ${id}::uuid
  `;
}

export async function listSearches(): Promise<SavedSearch[] | null> {
  const sql = await getSql();
  if (!sql) return null;
  const rows = await sql`SELECT * FROM saved_searches ORDER BY created_at DESC LIMIT 200`;
  return rows.map((row) => mapSearch(row as Record<string, unknown>));
}

export async function listActiveSearches(): Promise<SavedSearch[] | null> {
  const sql = await getSql();
  if (!sql) return null;
  const rows = await sql`
    SELECT * FROM saved_searches WHERE status = 'active' ORDER BY created_at ASC LIMIT 500
  `;
  return rows.map((row) => mapSearch(row as Record<string, unknown>));
}

export async function listSentPrices(searchId: string): Promise<SentPrice[]> {
  const sql = await getSql();
  if (!sql) return [];
  const rows =
    await sql`SELECT listing_key, price FROM alert_deliveries WHERE search_id = ${searchId}::uuid`;
  return rows.map((row) => {
    const record = row as Record<string, unknown>;
    return { listingKey: String(record.listing_key), price: asInt(record.price) ?? 0 };
  });
}

export async function claimSearch(id: string): Promise<boolean> {
  const sql = await getSql();
  if (!sql) return false;
  const rows = await sql`
    UPDATE saved_searches
    SET locked_at = now()
    WHERE id = ${id}::uuid
      AND status = 'active'
      AND (locked_at IS NULL OR locked_at < now() - interval '30 minutes')
    RETURNING id
  `;
  return rows.length > 0;
}

export async function releaseSearch(id: string): Promise<void> {
  const sql = await getSql();
  if (!sql) return;
  await sql`UPDATE saved_searches SET locked_at = NULL WHERE id = ${id}::uuid`;
}

export async function markChecked(id: string): Promise<void> {
  const sql = await getSql();
  if (!sql) return;
  await sql`UPDATE saved_searches SET last_checked_at = now(), locked_at = NULL WHERE id = ${id}::uuid`;
}

export async function markEmailed(id: string, hits: SentPrice[]): Promise<void> {
  const sql = await getSql();
  if (!sql) return;
  for (const hit of hits) {
    await sql`
      INSERT INTO alert_deliveries (search_id, listing_key, price, sent_at)
      VALUES (${id}::uuid, ${hit.listingKey}, ${hit.price}, now())
      ON CONFLICT (search_id, listing_key)
      DO UPDATE SET price = EXCLUDED.price, sent_at = now()
    `;
  }
  await sql`
    UPDATE saved_searches
    SET last_sent_at = now(), last_checked_at = now(), locked_at = NULL
    WHERE id = ${id}::uuid
  `;
}

export async function unsubscribeByToken(token: string): Promise<"ok" | "missing" | "unavailable"> {
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) return "missing";
  const sql = await getSql();
  if (!sql) return "unavailable";
  const rows = await sql`
    UPDATE saved_searches
    SET status = 'unsubscribed', locked_at = NULL
    WHERE unsubscribe_token = ${token}
    RETURNING id
  `;
  return rows.length ? "ok" : "missing";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function updateSearch(
  id: string,
  criteria: AlertCriteria,
  status: SearchStatus,
): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const sql = await getSql();
  if (!sql) return false;
  const rows = await sql`
    UPDATE saved_searches SET
      cities = ${JSON.stringify(criteria.cities)}::jsonb,
      zips = ${JSON.stringify(criteria.zips)}::jsonb,
      min_beds = ${numOrNull(criteria.minBeds)},
      max_beds = ${numOrNull(criteria.maxBeds)},
      min_baths = ${numOrNull(criteria.minBaths)},
      max_baths = ${numOrNull(criteria.maxBaths)},
      min_price = ${numOrNull(criteria.minPrice)},
      max_price = ${numOrNull(criteria.maxPrice)},
      property_type = ${criteria.propertyType},
      source_property = ${criteria.sourceProperty ?? null},
      criteria_key = ${criteriaKey(criteria)},
      status = ${status}
    WHERE id = ${id}::uuid
    RETURNING id
  `;
  return rows.length > 0;
}

export async function setSearchStatus(id: string, status: SearchStatus): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const sql = await getSql();
  if (!sql) return false;
  const rows = await sql`
    UPDATE saved_searches SET status = ${status}, locked_at = NULL
    WHERE id = ${id}::uuid
    RETURNING id
  `;
  return rows.length > 0;
}
