import { serveIsolatedLanderHtml, isolatedPathKeyFromPathname } from "../src/lib/isolatedLanderService";
import { buildIsolatedLanderHtml } from "../src/lib/isolatedLanderHtml";
import { isolatedHostingDnsHint, isolatedLanderCnameTarget } from "../src/lib/isolatedLanderEdge";

async function main() {
  console.log("cname", isolatedLanderCnameTarget());
  console.log("dns_target", isolatedHostingDnsHint("novo-teste.online").target);
  console.log("path", isolatedPathKeyFromPathname("/visivraofficialsite-k9a3?x=1"));
  const html = buildIsolatedLanderHtml({
    id: "00000000-0000-4000-8000-000000000001",
    title: "Teste",
    type: "cookies",
    content: { article: { headline: "H", intro: "I", cta_label: "CTA" } },
    tracking: {},
    trackApiBase: "https://exemplo.online/api",
    trackHref: "https://exemplo.online/api/track/r/00000000-0000-4000-8000-000000000001",
    impressionPixelUrl:
      "https://exemplo.online/api/track/pixel/00000000-0000-4000-8000-000000000001.gif",
  });
  console.log("html_source", html.source);
  console.log("has_pixel_gif", html.html.includes("pixel/") && html.html.includes(".gif"));
  console.log("has_track", html.html.includes("/track/r/"));
  const miss = await serveIsolatedLanderHtml("dominio-inexistente-xyz.online", "/x");
  console.log("missing_domain", JSON.stringify(miss));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
