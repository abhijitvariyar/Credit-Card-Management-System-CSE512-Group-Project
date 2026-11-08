import { z } from "zod";
import { fromCents, toCents } from "../domain/money.js";
import { isUsState } from "../domain/regions.js";
import { ValidationError } from "../errors.js";

/** Parses request input, turning zod issues into a 400 with per-field messages. */
export function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new ValidationError(
      "Invalid request",
      result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  return result.data;
}

// ---------- building blocks ----------

export const IdSchema = z.string().regex(/^\d{1,19}$/, "must be a numeric ID");

const text = (max: number) => z.string().trim().min(1).max(max);
/** Optional text where "" or null means "no value". */
const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .transform((v) => (v === "" ? null : v))
    .optional();

const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ()-]{7,20}$/, "must be a phone number");

const usState = z
  .string()
  .trim()
  .toUpperCase()
  .refine(isUsState, "must be a two-letter US state code");

/** Accepts 1500, "1500" or "1500.00"; normalizes to "1500.00". */
const money = z.union([z.string(), z.number()]).transform((value, ctx) => {
  try {
    return fromCents(toCents(value));
  } catch {
    ctx.addIssue({ code: "custom", message: "must be an amount like 1500 or 1500.00" });
    return z.NEVER;
  }
});

const MAX_CREDIT_LIMIT_CENTS = 100_000_000n; // $1,000,000.00
const creditLimit = money.refine(
  (v) => toCents(v) > 0n && toCents(v) <= MAX_CREDIT_LIMIT_CENTS,
  "must be between 0.01 and 1000000.00",
);

const blockCode = z
  .union([z.string().trim().max(10), z.null()])
  .transform((v) => (v === "" ? null : v))
  .optional();

const atLeastOneField = (o: Record<string, unknown>) => Object.values(o).some((v) => v !== undefined);

// ---------- auth ----------

export const LoginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1),
  password: z.string().min(1),
});

// ---------- customers ----------

const customerFields = {
  firstName: text(50),
  middleName: optionalText(50),
  lastName: text(50),
  primPhoneNo: phone,
  seconPhoneNo: z.union([phone, z.literal(""), z.null()]).transform((v) => (v ? v : null)).optional(),
  email: z.email().max(254),
  addressLine1: text(100),
  addressLine2: optionalText(100),
  addressLine3: optionalText(100),
  city: text(60),
  state: usState,
};

export const CreateCustomerSchema = z
  .object({
    ...customerFields,
    // Fragmentation is by US Census region, so only US addresses are supported.
    country: z.literal("US", { error: "only US customers are supported" }).default("US"),
    login: z
      .object({
        username: z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9_.-]{3,50}$/, "3-50 characters: letters, digits, _ . -"),
        password: z.string().min(8, "must be at least 8 characters").max(72),
      })
      .optional(),
  })
  .transform((c) => ({
    ...c,
    middleName: c.middleName ?? null,
    seconPhoneNo: c.seconPhoneNo ?? null,
    addressLine2: c.addressLine2 ?? null,
    addressLine3: c.addressLine3 ?? null,
  }));

export const UpdateCustomerSchema = z
  .object(customerFields)
  .partial()
  .refine(atLeastOneField, "provide at least one field to update");

export const SearchCustomersSchema = z.object({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v ? v : null)),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

// ---------- accounts ----------

export const CreateAccountSchema = z.object({
  creditLimit,
  transferToAccount: IdSchema.nullish(),
});

export const UpdateAccountSchema = z
  .object({
    creditLimit: creditLimit.optional(),
    blockCode1: blockCode,
    blockCode2: blockCode,
    transferToAccount: IdSchema.nullable().optional(),
  })
  .refine(atLeastOneField, "provide at least one field to update");
