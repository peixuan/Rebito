import helmet from "@fastify/helmet";
import Fastify from "fastify";
import { EditorError } from "../editors/types.ts";
import { LibraryError } from "../library/upload-settings.ts";
import { SaveCompatibilityError } from "../shared/save-compatibility.ts";
import { DiskSpaceError } from "../storage/capacity.ts";
import { ProgressError } from "../storage/revisions.ts";
import { browserPolicy } from "./browser-policy.ts";

/** Compose the HTTP service without opening ports so tests exercise real routes. */
export function createApp(logStream?: { write(message: string): void }) {
  const app = Fastify({
    bodyLimit: 1024 * 1024,
    // Disc uploads are large; bound active transfers and abandon stalled sockets.
    requestTimeout: 15 * 60_000,
    // Disc preparation can be CPU-bound with no socket traffic after upload.
    connectionTimeout: 15 * 60_000,
    logger: {
      ...(logStream ? { stream: logStream } : {}),
      redact: ["req.headers.authorization", "req.headers.cookie", "res.headers.set-cookie"],
      serializers: {
        req: (request) => ({
          method: request.method,
          url: request.url.split("?")[0] ?? "/",
          remoteAddress: request.ip,
        }),
        // Error messages/causes can contain connection strings or remote responses.
        err: (error) => ({
          type: "RequestError",
          message: "Request failed",
          stack: "",
          code: /^[A-Z0-9_]{2,40}$/.test(error.code ?? "") ? error.code : undefined,
        }),
      },
    },
  });
  app.register(helmet, {
    crossOriginEmbedderPolicy: { policy: "require-corp" },
    contentSecurityPolicy: {
      directives: browserPolicy(),
    },
  });

  app.get("/health/live", async () => ({ status: "ok" }));

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof SaveCompatibilityError)
      return reply
        .code(422)
        .send({ error: "incompatible_save", displayMessage: error.displayMessage });
    if (error instanceof LibraryError)
      return reply
        .code(error.statusCode)
        .send({ error: "library_error", displayMessage: error.displayMessage });
    if (error instanceof DiskSpaceError) return reply.code(507).send({ error: "disk_space_low" });
    if (error instanceof EditorError)
      return reply.code(422).send({ error: error.code, displayMessage: error.displayMessage });
    if (error instanceof ProgressError) {
      const status = {
        not_found: 404,
        conflict: 409,
        slot_changed: 409,
        release_mismatch: 400,
        quota_exceeded: 507,
        site_quota_exceeded: 507,
      }[error.code];
      return reply.code(status).send({ error: error.code });
    }
    const candidate =
      error instanceof Error && "statusCode" in error ? error.statusCode : undefined;
    const status =
      typeof candidate === "number" &&
      Number.isInteger(candidate) &&
      candidate >= 400 &&
      candidate <= 599
        ? candidate
        : 500;
    if (status >= 500) app.log.error({ err: error }, "Request failed");
    reply.code(status).send({ error: status >= 500 ? "internal_error" : "invalid_request" });
  });

  return app;
}
