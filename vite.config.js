import { defineConfig } from "vite";

import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  // relative base so the app works from any sub-path (e.g. GitHub Pages)
  base: "./",
  plugins: [tailwindcss()],
});
