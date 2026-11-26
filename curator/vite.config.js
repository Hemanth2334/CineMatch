import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Curator runs on port 5174 (CineMatch itself uses 5173).
// Every request to /api/... goes to the same FastAPI backend on port 8000.
export default defineConfig({
  plugins: [react()],
  server: { port: 5174, proxy: { "/api": "http://localhost:8000" } },
});
