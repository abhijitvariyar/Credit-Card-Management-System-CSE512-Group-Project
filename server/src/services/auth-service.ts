import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { UnauthorizedError } from "../errors.js";
import type { Actor, Id, Role } from "../domain/types.js";
import type { ServiceDeps } from "./deps.js";

const BCRYPT_ROUNDS = 12;

export const hashPassword = (password: string) => bcrypt.hash(password, BCRYPT_ROUNDS);

// Compared against when the username doesn't exist, so a wrong username takes as long
// as a wrong password and response time doesn't reveal which usernames exist.
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", BCRYPT_ROUNDS);

export interface LoginResult {
  token: string;
  role: Role;
  custNbr: Id | null;
}

interface TokenClaims {
  sub: string;
  role: Role;
  custNbr: Id | null;
}

export class AuthService {
  constructor(
    private readonly deps: Pick<ServiceDeps, "db" | "repos">,
    private readonly jwtSecret: string,
    private readonly jwtTtl: string,
  ) {}

  async login(username: string, password: string): Promise<LoginResult> {
    const user = await this.deps.db.tx((q) => this.deps.repos(q).users.findByUsername(username));
    const ok = await bcrypt.compare(password, user?.pwHash ?? DUMMY_HASH);
    if (!user || !ok) throw new UnauthorizedError("Invalid username or password");

    const token = jwt.sign({ role: user.role, custNbr: user.custNbr }, this.jwtSecret, {
      subject: user.username,
      expiresIn: this.jwtTtl as jwt.SignOptions["expiresIn"],
    });
    return { token, role: user.role, custNbr: user.custNbr };
  }

  verify(token: string): Actor {
    let claims: Partial<TokenClaims>;
    try {
      claims = jwt.verify(token, this.jwtSecret) as Partial<TokenClaims>;
    } catch {
      throw new UnauthorizedError("Invalid or expired token");
    }
    const { sub, role, custNbr } = claims;
    if (typeof sub !== "string" || (role !== "admin" && role !== "user")) {
      throw new UnauthorizedError("Malformed token");
    }
    return { username: sub, role, custNbr: typeof custNbr === "string" ? custNbr : null };
  }
}
