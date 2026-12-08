import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://recipes.keithcrawford.me",
  output: "static",
  trailingSlash: "always",
  build: { format: "directory", inlineStylesheets: "never", assets: "_assets" },
  devToolbar: { enabled: false },
  integrations: [sitemap({ filter: (page) => !page.includes("/removed/") })],
  vite: { build: { assetsInlineLimit: 0 } },
});
