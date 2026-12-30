// Port of ante36 src/lib/mtd.ts. Files under api/_lib are not served and not turned into functions.

const stripTrailingSlash = (value) => value.replace(/\/+$/, "");

async function getJson(url) {
  // Not cached: brands added or removed in MTD must show on the next visit.
  const response = await fetch(url, { cache: "no-store" });

  if (!response.ok) {
    throw new Error(`MTD API returned ${response.status} for ${url}`);
  }

  return response.json();
}

export async function getLandingPagePartners() {
  return (await getLandingPage())?.partners ?? null;
}

/** The account's first landing page: its head text and paragraph, and its brands in order. Null when MTD is not configured or fails. */
export async function getLandingPage() {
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
export function hasLandingPagePartners() {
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
