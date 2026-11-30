import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";

declare module "fastify" {
  interface FastifyInstance {
    isAdministrator(userId: string): Promise<boolean>;
  }
}

/** Read delegated grants on each privileged request so revocation also covers existing sessions. */
export function registerAdministratorAccess(
  app: FastifyInstance,
  fixed: readonly string[],
  database: Pool,
) {
  app.decorate("isAdministrator", async (userId: string) => {
    if (fixed.includes(userId)) return true;
    const result = await database.query("SELECT 1 FROM administrator_grants WHERE user_id=$1", [
      userId,
    ]);
    return result.rowCount === 1;
  });
}

/** Register inside privateApi so authentication precedes authority checks and request bodies. */
export async function requireAdministrator(request: FastifyRequest, reply: FastifyReply) {
  if (!(await request.server.isAdministrator(request.ownerId)))
    return reply.code(403).send({ error: "administrator_required" });
}
