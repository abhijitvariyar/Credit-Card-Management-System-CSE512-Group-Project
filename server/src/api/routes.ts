import { Router } from "express";
import type { AccountService } from "../services/account-service.js";
import type { AuthService } from "../services/auth-service.js";
import type { CustomerService } from "../services/customer-service.js";
import { actorOf, authenticate, requireRole } from "./auth-middleware.js";
import {
  CreateAccountSchema,
  CreateCustomerSchema,
  IdSchema,
  LoginSchema,
  SearchCustomersSchema,
  UpdateAccountSchema,
  UpdateCustomerSchema,
  parse,
} from "./schemas.js";

export interface Services {
  auth: AuthService;
  customers: CustomerService;
  accounts: AccountService;
}

export function buildRouter(s: Services): Router {
  const r = Router();
  const admin = requireRole("admin");

  // ---------- auth (public) ----------
  r.post("/auth/login", async (req, res) => {
    const { username, password } = parse(LoginSchema, req.body);
    res.json(await s.auth.login(username, password));
  });

  // Everything below requires a valid token.
  r.use(authenticate(s.auth));

  // ---------- customers ----------
  r.post("/customers", admin, async (req, res) => {
    const input = parse(CreateCustomerSchema, req.body);
    res.status(201).json(await s.customers.create(input));
  });

  r.get("/customers", admin, async (req, res) => {
    const { q, limit, offset } = parse(SearchCustomersSchema, req.query);
    res.json(await s.customers.search(q, limit, offset));
  });

  r.get("/customers/:custNbr", async (req, res) => {
    const custNbr = parse(IdSchema, req.params.custNbr);
    res.json(await s.customers.get(custNbr, actorOf(req)));
  });

  r.patch("/customers/:custNbr", admin, async (req, res) => {
    const custNbr = parse(IdSchema, req.params.custNbr);
    res.json(await s.customers.update(custNbr, parse(UpdateCustomerSchema, req.body)));
  });

  r.delete("/customers/:custNbr", admin, async (req, res) => {
    const custNbr = parse(IdSchema, req.params.custNbr);
    res.json(await s.customers.delete(custNbr));
  });

  // ---------- accounts ----------
  r.post("/customers/:custNbr/accounts", admin, async (req, res) => {
    const custNbr = parse(IdSchema, req.params.custNbr);
    res.status(201).json(await s.accounts.create(custNbr, parse(CreateAccountSchema, req.body)));
  });

  r.get("/customers/:custNbr/accounts", async (req, res) => {
    const custNbr = parse(IdSchema, req.params.custNbr);
    res.json(await s.accounts.listForCustomer(custNbr, actorOf(req)));
  });

  r.get("/accounts/:acctNbr", async (req, res) => {
    const acctNbr = parse(IdSchema, req.params.acctNbr);
    res.json(await s.accounts.get(acctNbr, actorOf(req)));
  });

  r.patch("/accounts/:acctNbr", admin, async (req, res) => {
    const acctNbr = parse(IdSchema, req.params.acctNbr);
    res.json(await s.accounts.update(acctNbr, parse(UpdateAccountSchema, req.body)));
  });

  r.delete("/accounts/:acctNbr", admin, async (req, res) => {
    const acctNbr = parse(IdSchema, req.params.acctNbr);
    res.json(await s.accounts.delete(acctNbr));
  });

  return r;
}
