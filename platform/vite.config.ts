import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import VueI18nPlugin from "@intlify/unplugin-vue-i18n/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";
import { browserNotices } from "./scripts/browser-notices.ts";
import { runtimeIdentities } from "./scripts/runtime-identities.ts";

export default defineConfig(({ command }) => ({
  plugins: [
    vue(),
    VueI18nPlugin({
      include: resolve("client/locales/**"),
      runtimeOnly: true,
      dropMessageCompiler: true,
      fullInstall: false,
    }),
    browserNotices(),
  ],
  publicDir: command === "build" ? ".runtime-cache/public" : false,
  define: {
    __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync("package.json", "utf8")).version),
    __RUNTIME_FINGERPRINTS__: JSON.stringify(
      runtimeIdentities(JSON.parse(readFileSync("runtime-lock.json", "utf8"))),
    ),
  },
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    rolldownOptions: { input: ["index.html", "runtime.html"] },
  },
  server: {
    host: "127.0.0.1",
    fs: { allow: ["client", "src", "node_modules", "index.html"] },
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
    proxy: {
      "/api": "http://127.0.0.1:3000",
      "/runtime.html": "http://127.0.0.1:3000",
      "/runtimes/": "http://127.0.0.1:3000",
      "/assets/": "http://127.0.0.1:3000",
      "/THIRD_PARTY_NOTICES.txt": "http://127.0.0.1:3000",
      "/BROWSER_DEPENDENCIES.json": "http://127.0.0.1:3000",
    },
  },
}));
