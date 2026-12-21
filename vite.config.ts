import { defineConfig, loadEnv, type HtmlTagDescriptor, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const DEFAULT_SUPABASE_URL = "https://vnnlqsvxraljspgkouwn.supabase.co";

// Start the two faces every screen uses, and the database connection, while the app script downloads:
// text then never re-flows from a fallback font, and the first query skips the TLS handshake.
function earlyHints(supabaseUrl: string): Plugin {
  const origin = supabaseUrl.replace(/^(https?:\/\/[^/]+).*$/, "$1");
  return {
    name: "raha-early-hints",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        const fonts = Object.keys(ctx.bundle ?? {}).filter((f) => /(atkinson-hyperlegible-next-latin-wght-normal|michroma-latin-400-normal)-[\w-]+\.woff2$/.test(f));
        const tags: HtmlTagDescriptor[] = [{ tag: "link", attrs: { rel: "preconnect", href: origin, crossorigin: "" }, injectTo: "head" }];
        for (const f of fonts) tags.push({ tag: "link", attrs: { rel: "preload", as: "font", type: "font/woff2", href: `/${f}`, crossorigin: "" }, injectTo: "head" });
        return tags;
      },
    },
  };
}

// "@/x" resolves to "<project root>/src/x" (root-relative, so no Node typings are needed here).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "VITE_");
  return {
    plugins: [react(), tailwindcss(), earlyHints(env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL)],
    resolve: { alias: [{ find: /^@\//, replacement: "/src/" }] },
  };
});
