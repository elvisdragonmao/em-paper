import { defineConfig } from "vite";

// Frontend lives in web/, builds to web/dist (served by the Fastify server in production).
export default defineConfig({
  root: "web",
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        // Stable-ish names; the board is a single page so chunking is minimal.
        entryFileNames: "assets/[name].[hash].js",
        assetFileNames: "assets/[name].[hash][extname]"
      }
    }
  }
});
