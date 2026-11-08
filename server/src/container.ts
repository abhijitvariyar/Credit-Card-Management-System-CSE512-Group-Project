import type { Config } from "./config.js";
import { ClusterPool } from "./db/pool.js";
import { KeyedSerializer } from "./db/serializer.js";
import { Db } from "./db/tx.js";
import { sqlRepos } from "./repos/sql-repos.js";
import { AccountService } from "./services/account-service.js";
import { AuthService, hashPassword } from "./services/auth-service.js";
import { CustomerService } from "./services/customer-service.js";

/** Wires the real dependencies together. Tests build their own with fakes instead. */
export function buildContainer(cfg: Config) {
  const pool = ClusterPool.fromConfig(cfg);
  const db = new Db(pool, { maxRetries: cfg.DB_TX_MAX_RETRIES });
  const deps = { db, repos: sqlRepos, serializer: new KeyedSerializer() };

  return {
    pool,
    db,
    services: {
      auth: new AuthService(deps, cfg.JWT_SECRET, cfg.JWT_TTL),
      customers: new CustomerService({ ...deps, hashPassword }),
      accounts: new AccountService(deps),
    },
  };
}