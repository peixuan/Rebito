import { join } from "node:path";
import staticFiles from "@fastify/static";
import type { FastifyInstance } from "fastify";
import type { Identity } from "../identity/auth.ts";
import { requireSession } from "../identity/private-api.ts";
import { browserPolicy } from "./browser-policy.ts";

/** Public routes map to individual files or dedicated directories, never the entire build tree. */
export function registerPublicWeb(app: FastifyInstance, root: string): void {
  app.register(async (scope) => {
    await scope.register(staticFiles, { root, serve: false, dotfiles: "deny" });
    scope.get("/", (_request, reply) => reply.sendFile("index.html"));
    for (const name of [
      "index.html",
      "THIRD_PARTY_NOTICES.txt",
      "BROWSER_DEPENDENCIES.json",
      "runtimes/inventory.json",
    ]) {
      scope.get(`/${name}`, (_request, reply) => reply.sendFile(name));
    }
    for (const directory of ["assets", "runtimes/legal", "runtimes/notices"]) {
      await scope.register(staticFiles, {
        root: join(root, directory),
        prefix: `/${directory}/`,
        decorateReply: false,
        dotfiles: "deny",
      });
    }
  });
}

export function registerWeb(app: FastifyInstance, root: string, auth: Identity): void {
  registerPublicWeb(app, root);
  app.register(async (player) => {
    player.decorateRequest("ownerId", "");
    player.addHook("onRequest", requireSession(auth));
    await player.register(staticFiles, {
      root: join(root, "runtimes"),
      prefix: "/runtimes/",
      dotfiles: "deny",
      cacheControl: false,
    });
    player.get(
      "/runtime.html",
      { helmet: { contentSecurityPolicy: { directives: browserPolicy(true) } } },
      (_request, reply) => reply.sendFile("runtime.html", root),
    );
  });
}
