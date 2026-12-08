// Closed to crawlers until launch (ADR-0037 phase 5 opens it by setting OPEN to true).
const OPEN = false;

export function GET() {
  const body = OPEN
    ? "User-agent: *\nAllow: /\n\nSitemap: https://recipes.keithcrawford.me/sitemap-index.xml\n"
    : "User-agent: *\nDisallow: /\n";
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
