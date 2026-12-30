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

/** Only https logos from MTD's own hosts are fetched by /api/mtd-logo. */
function isAllowedLogoUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  return url.hostname.endsWith(BLOB_HOST_SUFFIX) || url.hostname === mtdApiHost();
}


/**
 * Port of ante36 src/app/api/mtd-logo/route.ts.
 * Serves an MTD brand logo from this site's own origin, so the gclid page's logos load under the CSP's
 * `img-src 'self'` with no third-party host in the policy.
 * Only logos from MTD's storage hosts are fetched (see isAllowedLogoUrl), redirects are refused, and only images
 * up to 2 MB are passed on.
 */
const MAX_BYTES = 2 * 1024 * 1024;

export async function GET(request) {
  const src = new URL(request.url).searchParams.get("src") ?? "";
  if (!isAllowedLogoUrl(src)) {
    return new Response("Logo introuvable", { status: 404 });
  }

  let upstream;
  try {
    upstream = await fetch(src, { redirect: "error", signal: AbortSignal.timeout(8_000) });
  } catch {
    return new Response("Logo indisponible", { status: 502 });
  }

  const contentType = upstream.headers.get("content-type") ?? "";
  if (!upstream.ok || !contentType.startsWith("image/")) {
    return new Response("Logo indisponible", { status: 502 });
  }

  const body = await upstream.arrayBuffer();
  if (body.byteLength > MAX_BYTES) {
    return new Response("Logo trop lourd", { status: 502 });
  }

  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      "X-Content-Type-Options": "nosniff",
      // An SVG logo opened on its own must not run scripts on this origin.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
