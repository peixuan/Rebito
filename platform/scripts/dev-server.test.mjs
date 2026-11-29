import { once } from "node:events";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "vite";
import { expect, it } from "vitest";
import config from "../vite.config.ts";

it("isolates the development page and forwards the generated notice file to the API", async () => {
  const backend = createHttpServer((request, response) => {
    response.writeHead(request.url === "/THIRD_PARTY_NOTICES.txt" ? 200 : 404, {
      "content-type": "text/plain",
    });
    response.end("Generated licenses from the application");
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
      logLevel: "silent",
      optimizeDeps: { noDiscovery: true, include: [] },
      server: { ...config.server, port: 0, proxy, hmr: false, watch: null },
    });
    await vite.listen();
    const url = `http://127.0.0.1:${vite.httpServer.address().port}`;
    const page = await fetch(url);
    expect(page.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(page.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    await page.text();
    const notices = await fetch(`${url}/THIRD_PARTY_NOTICES.txt`);
    expect(notices.headers.get("content-type")).toContain("text/plain");
    expect(await notices.text()).toBe("Generated licenses from the application");
  } finally {
    await vite?.close();
    await new Promise((resolve) => backend.close(resolve));
  }
});
