import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  publicDir: "../platform",
  plugins: [cloudflare()],
  build: {
    commonjsOptions: {
      include: [/api/, /\.cjs$/, /node_modules/],
    },
  },
});
