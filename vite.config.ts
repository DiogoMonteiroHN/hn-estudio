import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// O Tauri serve o ecrã a partir de localhost:1420 em desenvolvimento.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: "es2021", outDir: "dist" },
});
