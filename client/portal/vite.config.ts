import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In dev, /api/* is forwarded to the Express server, so the browser sees one origin (no CORS).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: process.env.API_URL ?? "http://localhost:3000",
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
