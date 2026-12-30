// Self-contained on purpose (no imports): Vercel Routing Middleware for this static site.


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

// ---- MTD logos (same as api/mtd-logo.mjs) ----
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
function mtdLogoSource(logo) {
  if (!logo) return null;
  if (logo.startsWith("https://") || logo.startsWith("http://")) return logo;
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "");
  if (!apiUrl) return null;
  if (logo.startsWith("/")) return `${apiUrl}${logo}`;
  return `${apiUrl}/files/brands/${encodeURIComponent(logo)}`;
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

/** Same-origin address of an MTD logo, or null when there is none to show. */
function mtdLogoUrl(logo) {
  const source = mtdLogoSource(logo);
  if (!source || !isAllowedLogoUrl(source)) return null;
  return `/api/mtd-logo?src=${encodeURIComponent(source)}`;
}

// ---- MTD client (port of ante36 src/lib/mtd.ts) ----

const stripTrailingSlash = (value) => value.replace(/\/+$/, "");

async function getJson(url) {
  // Not cached: brands added or removed in MTD must show on the next visit.
  const response = await fetch(url, { cache: "no-store" });

  if (!response.ok) {
    throw new Error(`MTD API returned ${response.status} for ${url}`);
  }

  return response.json();
}

async function getLandingPagePartners() {
  return (await getLandingPage())?.partners ?? null;
}

/** The account's first landing page: its head text and paragraph, and its brands in order. Null when MTD is not configured or fails. */
async function getLandingPage() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL;
  const accountId = process.env.ACCOUNT_ID;

  if (!apiUrl || !accountId) {
    return null;
  }

  try {
    const baseUrl = stripTrailingSlash(apiUrl);
    const landingPages = await getJson(
      `${baseUrl}/public/landing-pages/account/${encodeURIComponent(accountId)}`,
    );
    const landingPage = landingPages[0];

    if (!landingPage) {
      return { headText: "", headParagraph: "", partners: [] };
    }

    const pageBrands = await getJson(
      `${baseUrl}/public/page-brands/landing-page/${encodeURIComponent(landingPage.id)}`,
    );

    const partners = pageBrands
      .map(({ brand, ...pageBrand }) => ({
        id: brand.id || pageBrand.id,
        name: brand.name,
        logo: brand.lightLogoUrl || brand.darkLogoUrl || brand.lightLogo || brand.darkLogo || "",
        bonusText: pageBrand.isBonusTextOverridden ? pageBrand.overrideBonusText || "" : brand.bonusText || "",
        partnerUrl: pageBrand.overrideLink || brand.link || "#",
        isMobile: pageBrand.isMobile ?? false,
        order: pageBrand.order,
      }))
      .sort((a, b) => a.order - b.order);

    return {
      headText: landingPage.headText?.trim() ?? "",
      headParagraph: landingPage.headParagraph?.trim() ?? "",
      partners,
    };
  } catch (error) {
    console.error("Unable to load MTD landing-page brands", error);
    return null;
  }
}

const PARTNER_CHECK_TTL_MS = 10_000;
const PARTNER_CHECK_TIMEOUT_MS = 4_000;
let partnerCheck = null;

/**
 * Whether MTD currently returns at least one brand. Used by middleware.js to decide if the gclid page is shown.
 * The answer is kept in memory for 10 seconds, so the middleware does not call the API on every request, and a slow
 * API counts as "no brands" after a few seconds rather than holding the visitor's request.
 */
function hasLandingPagePartners() {
  if (partnerCheck && Date.now() - partnerCheck.at < PARTNER_CHECK_TTL_MS) {
    return partnerCheck.result;
  }

  const timeout = new Promise((resolve) => setTimeout(() => resolve(false), PARTNER_CHECK_TIMEOUT_MS));
  const result = Promise.race([
    getLandingPagePartners().then((partners) => (partners?.length ?? 0) > 0),
    timeout,
  ]);
  partnerCheck = { at: Date.now(), result };
  return result;
}

// ---- gclid page (port of ante36 GclidBrands.tsx) ----

/**
 * Port of ante36 src/components/gclid/GclidBrands.tsx and src/app/gclid/page.tsx: the same markup and classes,
 * styled by /gclid-assets/gclid.css (ante36's compiled stylesheet, with its Manrope font files).
 * No header, footer or other site section.
 */
const ACCENT = "text-[#ffd400]";
const DEFAULT_HEAD_TEXT = "Meilleurs sites de paris 2026";
const DEFAULT_HEAD_PARAGRAPH = "Des offres vérifiées, des retraits rapides.";
const TITLE = "Meilleurs sites de paris 2026 · Thicuon";

const trustBadges = [
  ["✓", "Offres vérifiées", "border-emerald-400/30 text-emerald-300"],
  ["€", "Bonus exclusifs", "border-fuchsia-400/30 text-fuchsia-300"],
  ["18+", "Jeu responsable", "border-red-400/30 text-red-300"],
];

/** Escapes text and attribute values the way React does. */
const esc = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" })[c]);

/** The head text from MTD with the word "paris" in the accent colour. */
function headText(text) {
  return text
    .split(/(paris)/i)
    .map((part, i) => (i % 2 ? `<span class="${ACCENT}">${esc(part)}</span>` : esc(part)))
    .join("");
}

function starRating(rating) {
  const stars = "★★★★★";
  return (
    `<span class="relative inline-block text-base leading-none tracking-wider" aria-label="${esc(`${rating.toFixed(1)} sur 5 étoiles`)}">` +
    `<span class="text-white/20" aria-hidden="true">${stars}</span>` +
    `<span class="absolute inset-y-0 left-0 overflow-hidden whitespace-nowrap ${ACCENT}" style="width:${(rating / 5) * 100}%" aria-hidden="true">${stars}</span>` +
    `</span>`
  );
}

function partnerCard(partner, position, gclid) {
  // Generated rating: 9.9 for the first brand, 0.1 less per position, never below 8.0.
  const score = Math.max(8, 9.9 - position * 0.1);
  // Served from this site's origin (/api/mtd-logo), so the CSP's img-src 'self' covers it.
  const imageUrl = mtdLogoUrl(partner.logo);
  // MTD tracking links end in a query parameter (e.g. "...&gclid=") that takes the value; plain brand URLs are kept as they are.
  const href = partner.partnerUrl.endsWith("=") ? `${partner.partnerUrl}${encodeURIComponent(gclid)}` : partner.partnerUrl;

  const logo = imageUrl
    ? `<img alt="${esc(`Logo ${partner.name}`)}" loading="lazy" width="208" height="96" decoding="async" data-nimg="1" class="max-h-20 w-auto max-w-full object-contain sm:max-h-24" style="color:transparent" src="${esc(imageUrl)}"/>`
    : `<span class="text-xl font-black">${esc(partner.name)}</span>`;

  const bonus = partner.bonusText
    ? `<span class="block"><span class="block text-[0.65rem] font-black uppercase tracking-[0.2em] text-cyan-300">Offre à la une</span><span class="mt-1 block text-base font-black leading-snug text-[#d4af37] sm:text-xl">${esc(partner.bonusText)}</span></span>`
    : "";

  return (
    `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer sponsored" class="group grid grid-cols-[7.5rem_1fr] items-center gap-x-4 gap-y-3 rounded-[1.75rem] border border-[#3b3155] p-5 text-white! no-underline shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition hover:-translate-y-0.5 hover:border-cyan-400/50 sm:grid-cols-[13rem_1fr] sm:gap-x-8 sm:p-7">` +
    `<span class="flex min-w-0 flex-col items-start justify-center">` +
    `<span class="flex h-20 w-full items-center justify-start sm:h-24">${logo}</span>` +
    `<span class="mt-2 flex items-center gap-2">${starRating(score / 2)}<span class="text-sm font-extrabold text-white">${score.toFixed(1)}</span></span>` +
    `</span>` +
    `<span class="min-w-0">${bonus}<span class="mt-4 block rounded-2xl bg-[linear-gradient(100deg,#26dced_0%,#6f8cff_52%,#b51df0_100%)] px-4 py-3.5 text-center text-xs font-black uppercase tracking-[0.16em] text-white shadow-[0_8px_30px_rgba(89,80,255,0.25)] transition group-hover:brightness-110 sm:text-sm">Parier sur ${esc(partner.name)}</span></span>` +
    `</a>`
  );
}

/** The <main> of the gclid page, the same markup as ante36's GclidBrands. */
function gclidBrands({ partners, headText: head, headParagraph, gclid }) {
  const badges = trustBadges
    .map(
      ([icon, badge, tone]) =>
        `<li class="flex flex-col items-center justify-center gap-1 rounded-xl border bg-white/3 px-1.5 py-2 sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-3.5 sm:py-1.5 ${tone}"><span class="text-xs sm:text-[inherit]">${esc(icon)}</span>${esc(badge)}</li>`,
    )
    .join("");

  return (
    `<main id="contenu" class="min-h-screen bg-[#070310] p-0! font-sans text-white">` +
    `<section class="relative isolate overflow-hidden border-b border-white/5">` +
    `<div class="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_50%_-20%,rgba(106,25,180,0.35),transparent_58%),linear-gradient(180deg,#10051d_0%,#090311_100%)]"></div>` +
    `<div class="mx-auto w-full max-w-5xl px-4 pb-6 pt-7 text-center sm:pb-8 sm:pt-10">` +
    `<h1 class="mx-auto! max-w-3xl font-sans! text-[1.6rem]! font-black! uppercase leading-[1.1]! tracking-normal! text-balance wrap-break-word text-white sm:text-3xl! md:text-4xl!">${headText(head || DEFAULT_HEAD_TEXT)}</h1>` +
    `<p class="mx-auto mt-2 max-w-xl text-xs font-semibold text-balance text-[#ffe9a8] drop-shadow-[0_0_8px_rgba(255,212,0,0.6)] sm:text-sm">${esc(headParagraph || DEFAULT_HEAD_PARAGRAPH)}</p>` +
    // Phones: three equal tiles, icon above label. Wider: one row of pills.
    `<ul class="mx-auto mt-5 grid max-w-sm list-none grid-cols-3 gap-2 p-0 text-[0.55rem] font-black uppercase leading-tight tracking-wider sm:flex sm:max-w-none sm:justify-center sm:text-[0.65rem]">${badges}</ul>` +
    `</div>` +
    `</section>` +
    `<section class="relative mx-auto max-w-5xl px-4 py-7 sm:py-9">` +
    `<div class="pointer-events-none absolute inset-x-1/4 top-0 h-40 bg-fuchsia-700/8 blur-3xl"></div>` +
    `<div class="relative grid gap-5">${partners.map((partner, position) => partnerCard(partner, position, gclid)).join("")}</div>` +
    `</section>` +
    `</main>`
  );
}

/** The whole document, as ante36's root layout serves the gclid page: lang fr, Manrope on <html>, not indexed. */
function gclidDocument(props) {
  return (
    `<!DOCTYPE html><html lang="fr" class="qCIpRa_variable"><head><meta charset="utf-8"/>` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"/>` +
    `<link rel="preload" href="/gclid-assets/82450a180bcad83c-s.p.0p-wng2nn8o-p.woff2" as="font" crossorigin="" type="font/woff2"/>` +
    `<link rel="stylesheet" href="/gclid-assets/gclid.css"/>` +
    `<title>${esc(TITLE)}</title>` +
    `<meta name="referrer" content="strict-origin-when-cross-origin"/>` +
    `<meta name="robots" content="noindex, nofollow"/>` +
    `<link rel="icon" href="/favicon.svg" type="image/svg+xml"/>` +
    `</head><body>${gclidBrands(props)}</body></html>`
  );
}


export default async function middleware(request) {
  try {
    return await handle(request);
  } catch (error) {
    // Never break the site: on any failure the visitor gets the normal page.
    console.error("gclid middleware failed", error);
    return next();
  }
}

async function handle(request) {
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
