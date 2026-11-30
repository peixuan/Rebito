import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { migrateIdentity } from "../identity/migrate.ts";
import { accountProvisioner, newAccount } from "../identity/provision.ts";
import { loadConfig } from "./config.ts";

// Operator-only command: credentials arrive on stdin, never in process arguments.
const config = loadConfig(process.env);
const database = new Pool({ connectionString: config.databaseUrl });
try {
  const input = readFileSync(0, "utf8");
  if (input.length > 4096) throw new Error("Account input exceeds 4096 characters");
  await migrateIdentity(config, database);
  const parsed = newAccount.safeParse(JSON.parse(input));
  if (!parsed.success) throw new Error("Invalid account details");
  const id = await accountProvisioner(config, database)(parsed.data);
  if (!id) throw new Error("Account already exists");
  console.log(`Created account ${id}`);
} finally {
  await database.end();
}
