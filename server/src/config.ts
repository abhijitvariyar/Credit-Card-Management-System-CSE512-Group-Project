import "dotenv/config";
import { z } from "zod";

/**
 * All runtime configuration comes from environment variables (see .env.example).
 * Parsed once at startup so a bad config fails fast instead of at first request.
 */
const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),

  /** Comma-separated host:port list, one entry per CockroachDB node. */
  DB_NODES: z
    .string()
    .min(1)
    .transform((s) =>
      s.split(",").map((entry) => {
        const [host, port] = entry.trim().split(":");
        if (!host) throw new Error(`Invalid DB_NODES entry: "${entry}"`);
        return { host, port: port ? Number(port) : 26257 };
      }),
    ),
  DB_NAME: z.string().min(1).default("bank"),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().optional(),
  /** Directory holding ca.crt and client.<user>.crt/.key. Unset = insecure (local dev only). */
  DB_CERTS_DIR: z.string().optional(),
  DB_POOL_SIZE_PER_NODE: z.coerce.number().int().positive().default(10),
  /** How long a node that failed a connection is skipped before it is tried again. */
  DB_NODE_COOLDOWN_MS: z.coerce.number().int().nonnegative().default(5000),
  DB_HEALTHCHECK_INTERVAL_MS: z.coerce.number().int().positive().default(5000),
  DB_TX_MAX_RETRIES: z.coerce.number().int().nonnegative().default(5),

  JWT_SECRET: z.string().min(16, "JWT_SECRET must be at least 16 characters"),
  JWT_TTL: z.string().default("8h"),
});

export type Config = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid configuration:\n${details}`);
  }
  return parsed.data;
}
