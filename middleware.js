// Diagnostic build (preview branch only): reports why the real middleware fails on Vercel.
export default async function middleware(request) {
  const url = new URL(request.url);
  if (url.searchParams.get("mwdebug") !== "1") {
    return new Response(null, { headers: { "x-middleware-next": "1" } });
  }
  const out = [`runtime: ${typeof EdgeRuntime !== "undefined" ? "edge " + EdgeRuntime : "node " + (globalThis.process?.version ?? "?")}`];
  out.push(`env API set: ${Boolean(globalThis.process?.env?.NEXT_PUBLIC_API_URL)}, ACCOUNT set: ${Boolean(globalThis.process?.env?.ACCOUNT_ID)}`);
  try {
    const mtd = await import("./api/_lib/mtd.mjs");
    out.push("import mtd ok");
    const pg = await import("./api/_lib/gclid-page.mjs");
    out.push("import page ok");
    const page = await mtd.getLandingPage();
    out.push(`landing page: ${page ? page.partners.length + " brands" : "null"}`);
    out.push(`render: ${pg.gclidDocument({ partners: page?.partners ?? [], headText: "", headParagraph: "", gclid: "x" }).length} chars`);
  } catch (e) {
    out.push("ERROR: " + (e && e.stack ? e.stack : String(e)));
  }
  return new Response(out.join("\n"), { headers: { "content-type": "text/plain; charset=utf-8" } });
}

export const config = { matcher: ["/((?!api/|.*\\..*).*)"] };
