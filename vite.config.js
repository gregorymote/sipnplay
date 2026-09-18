import { defineConfig } from "vite";

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        app: "index.html",
        about: "about.html",
        privacy: "privacy.html",
        terms: "terms.html",
      },
    },
  },
});
