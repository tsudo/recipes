// Open to all crawlers, AI crawlers included, since 2026-12-22 (ADR-0037 phase 5, on Crawford's approval).
const OPEN = true;

export function GET() {
  const body = OPEN
    ? "User-agent: *\nAllow: /\n\nSitemap: https://recipes.keithcrawford.me/sitemap-index.xml\n"
    : "User-agent: *\nDisallow: /\n";
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
