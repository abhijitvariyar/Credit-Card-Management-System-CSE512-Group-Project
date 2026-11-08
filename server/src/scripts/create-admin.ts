/**
 * Creates (or fails on an existing) admin login.
 *   ADMIN_PASSWORD='…' npm run create-admin -- <username>
 * Without ADMIN_PASSWORD the password is prompted for.
 */
import { createInterface } from "node:readline/promises";
import { loadConfig } from "../config.js";
import { buildContainer } from "../container.js";
import { sqlRepos } from "../repos/sql-repos.js";
import { hashPassword } from "../services/auth-service.js";

const username = process.argv[2]?.trim().toLowerCase();
if (!username || !/^[a-z0-9_.-]{3,50}$/.test(username)) {
  console.error("Usage: npm run create-admin -- <username>   (3-50 chars: letters, digits, _ . -)");
  process.exit(1);
}

let password = process.env.ADMIN_PASSWORD;
if (!password) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  password = await rl.question("Password (min 8 chars): ");
  rl.close();
}
if (password.length < 8) {
  console.error("Password must be at least 8 characters");
  process.exit(1);
}

const { pool, db } = buildContainer(loadConfig());
try {
  const pwHash = await hashPassword(password);
  await db.tx(async (q) => {
    const users = sqlRepos(q).users;
    if (await users.findByUsername(username)) throw new Error(`User "${username}" already exists`);
    await users.insert({ username, pwHash, role: "admin", custNbr: null });
  });
  console.log(`Admin "${username}" created`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await pool.close();
}
