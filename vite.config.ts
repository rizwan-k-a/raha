import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// "@/x" resolves to "<project root>/src/x" (root-relative, so no Node typings are needed here).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: [{ find: /^@\//, replacement: "/src/" }] },
});
