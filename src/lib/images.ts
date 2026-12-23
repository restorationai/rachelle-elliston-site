// Responsive image helper — pairs with scripts/resize_images.py, which
// generates {stem}-480w.webp / -768w.webp / -1200w.webp variants and writes
// src/data/image-meta.json with the original dimensions + available widths.
import rawMeta from "../data/image-meta.json";

type ImageMeta = { width: number; height: number; variants?: number[] };
const meta = rawMeta as Record<string, ImageMeta>;

// CACHE-BUSTED IMAGE SWAPS (Santino 12-14, the logo ?v= pattern): images are
// served with max-age=14400, so a replaced file at the same URL stayed old in
// browsers for up to 4 h. image_guard.approve() writes the approval date into
// src/data/image-versions.json ({"/images/team.webp": "20261214"}); every
// image helper here appends ?v=<date>. A missing file = no versions (older
// sites build exactly as before).
const versionFiles = import.meta.glob("../data/image-versions.json", { eager: true, import: "default" });
const versions = (Object.values(versionFiles)[0] ?? {}) as Record<string, string>;

/** "/images/team.webp" -> "/images/team.webp?v=20261214" when it was swapped. */
export function imgV(src: string | undefined): string {
  if (!src) return src ?? "";
  const base = src.split("?")[0];
  const v = versions[base];
  return v && !src.includes("?") ? `${src}?v=${v}` : src;
}

export interface ResponsiveImgAttrs {
  srcset?: string;
  width?: number;
  height?: number;
}

/**
 * Look up `src` (local path or full URL, exactly as rendered) in the generated
 * manifest. Returns a srcset built only from verified -{w}w.webp variants plus
 * the original's intrinsic width/height. Unknown srcs return {} so the <img>
 * renders exactly as it did before this pass — we never emit a srcset for an
 * unverified variant.
 */
export function srcsetFor(src: string): ResponsiveImgAttrs {
  // a versioned src (?v=) looks up its base path; every variant carries the
  // same query so a swap reaches the srcset too
  const [base, query] = String(src ?? "").split("?");
  const m = meta[base];
  if (!m) return {};
  const q = query ? `?${query}` : "";
  const attrs: ResponsiveImgAttrs = { width: m.width, height: m.height };
  const widths = (m.variants ?? []).filter((w) => w < m.width);
  if (widths.length === 0) return attrs;
  const stem = base.replace(/\.(webp|png|jpe?g)$/i, "");
  const parts = widths.map((w) => `${stem}-${w}w.webp${q} ${w}w`);
  // Include the original as the largest candidate only when it is already
  // WebP — oversized PNG originals are deliberately left out of the srcset.
  if (/\.webp$/i.test(base)) parts.push(`${base}${q} ${m.width}w`);
  attrs.srcset = parts.join(", ");
  return attrs;
}

/**
 * Per-service imagery — resolve /images/services/{service_slug}.webp when the
 * responsive-images pass (scripts/resize_images.py) has verified it exists
 * (i.e. it appears in image-meta.json). Otherwise return the caller's
 * fallback (shared services.webp card image or the brand hero), so pages
 * render exactly as before for services without a dedicated image.
 */
export function serviceImage(serviceSlug: string | undefined, fallback: string): string {
  if (!serviceSlug) return fallback;
  const local = `/images/services/${serviceSlug}.webp`;
  return meta[local] ? imgV(local) : fallback;
}
