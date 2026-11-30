import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import type { ServerConfig } from "../server/config.ts";
import { requireAdministrator } from "./administrator.ts";
import { accountLookup, accountProvisioner, newAccount } from "./provision.ts";

const changeRole = z.strictObject({ id: z.string().min(1).max(128), administrator: z.boolean() });

/** Account management uses private sessions, exact-origin writes and the shared account rate limit. */
export function registerAccountManagement(
  app: FastifyInstance,
  config: ServerConfig,
  database: Pool,
) {
  const options = { onRequest: requireAdministrator, bodyLimit: 4096 };
  const provision = accountProvisioner(config, database);
  app.post("/api/admin/accounts", options, async (request, reply) => {
    const parsed = newAccount.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    const id = await provision(parsed.data);
    if (!id) return reply.code(409).send({ error: "account_exists" });
    return reply.code(201).send({ id });
  });
  app.post("/api/admin/accounts/lookup", options, async (request, reply) => {
    const parsed = accountLookup.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    const result = await database.query<{ id: string; name: string; email: string }>(
      'SELECT id, name, email FROM "user" WHERE email=$1',
      [parsed.data.email],
    );
    const user = result.rows[0];
    if (!user) return reply.code(404).send({ error: "account_not_found" });
    return {
      ...user,
      administrator: await app.isAdministrator(user.id),
      fixed: user.id === request.ownerId || config.adminUserIds.includes(user.id),
    };
  });
  app.post("/api/admin/accounts/role", options, async (request, reply) => {
    const parsed = changeRole.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    const { id, administrator } = parsed.data;
    if (id === request.ownerId || config.adminUserIds.includes(id))
      return reply.code(403).send({ error: "account_role_fixed" });
    // Atomically address an existing identity. Creating a login never grants privileges.
    const result = await database.query(
      `WITH target AS (SELECT id FROM "user" WHERE id=$1), changed AS (
        ${
          administrator
            ? "INSERT INTO administrator_grants SELECT id FROM target ON CONFLICT DO NOTHING"
            : "DELETE FROM administrator_grants WHERE user_id IN (SELECT id FROM target)"
        }
      ) SELECT id FROM target`,
      [id],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "account_not_found" });
    return { administrator };
  });
}
