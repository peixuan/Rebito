import { once } from "node:events";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "vite";
import { expect, it } from "vitest";
import viteConfig from "../vite.config.ts";

const config = viteConfig({ command: "serve", mode: "development" });

it("isolates the development page and forwards runtime and license requests to the server", async () => {
  const backend = createHttpServer((request, response) => {
    const isNotice = request.url === "/THIRD_PARTY_NOTICES.txt";
    response.writeHead(isNotice ? 200 : 401, {
      "content-type": "text/plain",
    });
    response.end(isNotice ? "Generated licenses from the application" : "Sign in to play");
  });
  backend.listen(0, "127.0.0.1");
  await once(backend, "listening");
  let vite;
  try {
    // Use private ports while retaining the exact routes configured by the project.
    const origin = `http://127.0.0.1:${backend.address().port}`;
    const proxy = Object.fromEntries(
      Object.entries(config.server.proxy)
        .filter(([, target]) => target === config.server.proxy["/api"])
        .map(([path]) => [path, origin]),
    );
    vite = await createServer({
      configFile: false,
      publicDir: config.publicDir,
      logLevel: "silent",
      optimizeDeps: { noDiscovery: true, include: [] },
      server: { ...config.server, port: 0, proxy, hmr: false, watch: null },
    });
    await vite.listen();
    const url = `http://127.0.0.1:${vite.httpServer.address().port}`;
    const page = await fetch(url);
    expect(page.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(page.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(page.ok).toBe(true);
    await page.text();
    expect(config.publicDir).toBe(false);
    for (const path of ["/runtime.html", "/runtimes/jsdos-8.5.3/emulators/wdosbox.wasm"]) {
      const denied = await fetch(`${url}${path}`);
      expect(denied.status).toBe(401);
      expect(await denied.text()).toBe("Sign in to play");
    }
    const notices = await fetch(`${url}/THIRD_PARTY_NOTICES.txt`);
    expect(notices.headers.get("content-type")).toContain("text/plain");
    expect(await notices.text()).toBe("Generated licenses from the application");
  } finally {
    await vite?.close();
    await new Promise((resolve) => backend.close(resolve));
  }
});
