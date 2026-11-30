import { betterAuth } from "better-auth";
import type { Pool } from "pg";
import { z } from "zod";
import type { ServerConfig } from "../server/config.ts";
import { identityOptions } from "./auth.ts";

const emailAddress = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const accountLookup = z.strictObject({ email: emailAddress });
export const newAccount = accountLookup.extend({
  name: z.string().trim().min(1).max(80),
  password: z.string().min(12).max(128),
});

/** This auth instance has no public handler and never signs the administrator into the new account. */
export function accountProvisioner(config: ServerConfig, database: Pool) {
  const options = identityOptions({ ...config, allowRegistration: true }, database);
  const auth = betterAuth({
    ...options,
    emailAndPassword: { ...options.emailAndPassword, autoSignIn: false },
  });
  return async (data: z.infer<typeof newAccount>) => {
    const { user } = await auth.api.signUpEmail({ body: data });
    // Better Auth may synthesize a response to hide an existing address from signups.
    const saved = await database.query<{ id: string }>(
      'SELECT id FROM "user" WHERE id=$1 AND email=$2',
      [user.id, data.email],
    );
    return saved.rows[0]?.id;
  };
}
