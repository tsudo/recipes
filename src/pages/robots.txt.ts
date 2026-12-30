// Open to all crawlers, AI crawlers included, since 2026-12-22 (ADR-0037 phase 5, on Crawford's approval).
// Content-Signal says the same in words crawlers read: search, answers and training are all allowed.
const OPEN = true;

export function GET() {
  const body = OPEN
    ? "User-agent: *\nAllow: /\nContent-Signal: search=yes, ai-input=yes, ai-train=yes\n\nSitemap: https://recipes.keithcrawford.me/sitemap-index.xml\n"
    : "User-agent: *\nDisallow: /\n";
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
