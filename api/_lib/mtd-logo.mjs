// Port of ante36 src/lib/mtd-logo.ts.
/** MTD stores brand logos on Vercel Blob storage, or serves them from its own API (NEXT_PUBLIC_API_URL). */
const BLOB_HOST_SUFFIX = ".public.blob.vercel-storage.com";

function mtdApiHost() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!apiUrl) return null;
  try {
    return new URL(apiUrl).hostname;
  } catch {
    return null;
  }
}

/** Absolute URL of a logo as MTD gives it: a full URL, or a file name under the API's /files/brands/. */
export function mtdLogoSource(logo) {
  if (!logo) return null;
  if (logo.startsWith("https://") || logo.startsWith("http://")) return logo;
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "");
  if (!apiUrl) return null;
  if (logo.startsWith("/")) return `${apiUrl}${logo}`;
  return `${apiUrl}/files/brands/${encodeURIComponent(logo)}`;
}

/** Only https logos from MTD's own hosts are fetched by /api/mtd-logo. */
export function isAllowedLogoUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  return url.hostname.endsWith(BLOB_HOST_SUFFIX) || url.hostname === mtdApiHost();
}

/** Same-origin address of an MTD logo, or null when there is none to show. */
export function mtdLogoUrl(logo) {
  const source = mtdLogoSource(logo);
  if (!source || !isAllowedLogoUrl(source)) return null;
  return `/api/mtd-logo?src=${encodeURIComponent(source)}`;
}
