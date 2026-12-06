// ONE BUSINESS NAME (Santino 2026-12-06, scripts/site_name_match.py): every
// block that names the business (NAP/coverage card, office pages, footer,
// contact page, schema "name", image alt text) prints brand.googleName: the
// name Google shows publicly for the main profile, or, once the rename has
// switched the site (rename_site_sync), the full new name. Empty = the
// block's own older field, so a site with no verified Google name is unchanged.
import { brand } from "./brand";

const _sp = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
export const googleName = _sp((brand as { googleName?: string }).googleName);
export function googleNameOr(fallback?: unknown): string {
  return googleName || String(fallback ?? "");
}
