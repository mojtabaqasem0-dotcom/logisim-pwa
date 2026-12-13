import { defineConfig } from "vite";
import { resolve } from "node:path";

import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  // relative base so the app works from any sub-path (e.g. GitHub Pages)
  base: "./",
  plugins: [tailwindcss()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        classic: resolve(__dirname, "classic.html"),
      },
    },
  },
});
