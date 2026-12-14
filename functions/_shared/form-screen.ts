// Submit-time lead screen for the website form (Santino 12-05).
//
// 225 of 291 form submissions since 11-13 were vendor pitches, job seekers,
// lead brokers or tests, and every one alerted the client. The form handler
// stores the row first, then asks the Rank AI API (POST /forms/screen, the
// same classifier and verdict store as leads.py's sweep) whether it is a
// customer. Only a clear "not" holds back the client email, client text,
// customer auto-reply and prospect text (6s cap, off the visitor's clock). A timeout, an error, a garbled
// answer or a missing row id all mean "alert exactly as before": a real lead
// is never dropped.
//
// Shared by every site's functions/api/estimate.ts (and forks such as
// RT Olson's), so a handler only needs storeSubmission -> screenSubmission ->
// stampNotifyStatus around its own sends. No routes here: this file exports
// no onRequest* handler.

export const SCREEN_URL = "https://rank-ai-api-production.up.railway.app/forms/screen";
export const SCREEN_TIMEOUT_MS = 6000;   // runs in waitUntil: the visitor never waits on it

export type ScreenVerdict = "lead" | "not" | "error";

type SbEnv = { SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string };

const sbHeaders = (env: SbEnv) => ({
  apikey: env.SUPABASE_SERVICE_ROLE_KEY!,
  Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
  "Content-Type": "application/json",
});

// Insert the marketing_form_submissions row and return its id (null when the
// insert failed or Supabase is not configured; the caller then fails open).
export async function storeSubmission(env: SbEnv, row: Record<string, unknown>,
                                      fetchImpl: typeof fetch = fetch): Promise<string | null> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  try {
    const r = await fetchImpl(`${env.SUPABASE_URL}/rest/v1/marketing_form_submissions`, {
      method: "POST",
      headers: { ...sbHeaders(env), Prefer: "return=representation" },
      body: JSON.stringify(row),
    });
    if (!r.ok) return null;
    const rows = (await r.json()) as { id?: string }[];
    return rows?.[0]?.id || null;
  } catch {
    return null;
  }
}

// "not" only on a clear, well-formed "not". Everything else alerts.
export async function screenSubmission(id: string | null, fetchImpl: typeof fetch = fetch,
                                       timeoutMs = SCREEN_TIMEOUT_MS): Promise<ScreenVerdict> {
  if (!id) return "error";
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(SCREEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
      signal: ctrl.signal,
    });
    if (!r.ok) return "error";
    const j = (await r.json()) as { verdict?: unknown } | null;
    const v = j && typeof j === "object" ? j.verdict : undefined;
    return v === "not" ? "not" : v === "lead" ? "lead" : "error";
  } catch {
    return "error";
  } finally {
    clearTimeout(timer);
  }
}

// RECORDED FLAGS ONLY (Meta Ads 12-14, flagged by PPC): notify_status.meta_lp
// and notify_status.paid_lp change no send. Every lead, Meta, Google or
// organic, follows the one fail-open rule above (only a clear "not" holds
// back the alerts); the flags just make a held-back paid lead easy to find.

// "k=v | k=v" -> {k: v}, exactly scripts/meta_capi.py parse_attribution.
export function parseAttribution(s: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of String(s || "").split(" | ")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
    if (k && v) out[k] = v;
  }
  return out;
}

const META_MATCH_KEYS = ["meta_event_id", "fbc", "fbclid"];
const META_SOURCES = ["facebook", "fb", "meta", "instagram", "ig"];

// A lead from a Meta ad: the same rule as scripts/meta_capi.py is_meta (the
// pixel event id, a Meta click id / _fbc cookie, or a Meta utm_source). A
// gclid / msclkid / Google utm_source alone is NOT Meta, even on an /lp/ page;
// a deal host's "/" landing IS Meta when it carries a marker.
export function isMetaLpLead(attribution: string): boolean {
  const a = parseAttribution(attribution);
  return META_MATCH_KEYS.some((k) => !!a[k]) || META_SOURCES.includes(String(a.utm_source || "").toLowerCase());
}

// A paid landing page, any channel: an /lp/ landing (Google Ads or Meta) or
// any page served on a deal host (deal.<domain>, the Meta pages' host, whose
// landing is "/"). host = the hostname the form posted to.
export function isPaidLpLead(attribution: string, host?: string | null): boolean {
  if (/^deal\./i.test(String(host || "").trim())) return true;
  let path = parseAttribution(attribution).landing || "";
  if (/^https?:\/\//i.test(path)) {
    try { path = new URL(path).pathname; } catch { return false; }
  }
  return path.startsWith("/lp/");
}

// Merge our notify_status keys into the row's (keeps keys another writer,
// e.g. the Conversions API sync's capi stamp, may have added meanwhile).
export async function stampNotifyStatus(env: SbEnv, id: string, ns: Record<string, unknown>,
                                        fetchImpl: typeof fetch = fetch): Promise<boolean> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return false;
  const url = `${env.SUPABASE_URL}/rest/v1/marketing_form_submissions?id=eq.${encodeURIComponent(id)}`;
  try {
    let cur: Record<string, unknown> = {};
    const g = await fetchImpl(`${url}&select=notify_status`, { headers: sbHeaders(env) });
    if (g.ok) {
      const rows = (await g.json()) as { notify_status?: Record<string, unknown> | null }[];
      cur = (rows?.[0]?.notify_status as Record<string, unknown>) || {};
    }
    const r = await fetchImpl(url, {
      method: "PATCH",
      headers: { ...sbHeaders(env), Prefer: "return=minimal" },
      body: JSON.stringify({ notify_status: { ...cur, ...ns } }),
    });
    return r.ok;
  } catch {
    return false;
  }
}
