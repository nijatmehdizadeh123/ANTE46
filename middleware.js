import { getLandingPage, hasLandingPagePartners } from "./api/_lib/mtd.mjs";
import { gclidDocument } from "./api/_lib/gclid-page.mjs";

/**
 * Vercel Routing Middleware, the port of ante36 src/proxy.ts and src/app/gclid/page.tsx.
 *
 * 1. Any page visited with a ?gclid of at least 15 characters shows the gclid page in place, so the address bar
 *    keeps the visitor's own URL (e.g. /?gclid=EAIaIQobChMI...). Only when the Referer header contains "google" and
 *    MTD (NEXT_PUBLIC_API_URL, ACCOUNT_ID) returns at least one brand; otherwise the visitor gets the normal page.
 * 2. /gclid typed directly is always a 404: there is no such page, and it is never answered here.
 */

/** A shorter (or empty) gclid is not a real Google Ads click id: the visitor gets the normal page. */
const MIN_GCLID_LENGTH = 15;

/** The same headers vercel.json sets on the site's pages, plus no caching: the brands come live from MTD. */
const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "private, no-cache, no-store, max-age=0, must-revalidate",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  "X-Robots-Tag": "noindex, nofollow",
};

/** Lets the request go on to the static page (what next() from @vercel/functions does). */
const next = () => new Response(null, { headers: { "x-middleware-next": "1" } });

export default async function middleware(request) {
  const { pathname, searchParams } = new URL(request.url);

  if (pathname === "/gclid") {
    return next();
  }

  // Server-side only: the Referer request header must contain "google" (any Google domain).
  const fromGoogle = (request.headers.get("referer") ?? "").toLowerCase().includes("google");

  const gclid = searchParams.get("gclid")?.trim() ?? "";
  if (gclid.length >= MIN_GCLID_LENGTH && fromGoogle && (await hasLandingPagePartners())) {
    const page = await getLandingPage();
    const html = gclidDocument({
      partners: page?.partners ?? [],
      headText: page?.headText ?? "",
      headParagraph: page?.headParagraph ?? "",
      gclid: searchParams.get("gclid") ?? "",
    });
    return new Response(html, { headers: HEADERS });
  }

  return next();
}

export const config = {
  matcher: [
    // Every page (not API routes or files with an extension). The gclid length is checked above.
    "/((?!api/|.*\\..*).*)",
  ],
};
