import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Serves the repository's schema file unchanged.
export function GET() {
  const body = readFileSync(resolve(process.cwd(), "schema", "recipe.public.schema.json"), "utf8");
  return new Response(body, { headers: { "Content-Type": "application/schema+json; charset=utf-8" } });
}
