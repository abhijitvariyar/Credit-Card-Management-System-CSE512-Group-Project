import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../src/api/client";
import { getSession, setSession } from "../src/api/session";
import { ada, adaAccount, fakeToken, mockApi, renderAt, signIn } from "./helpers";

beforeEach(() => setSession(null));
afterEach(() => vi.unstubAllGlobals());

describe("api client", () => {
  it("turns server validation details into per-field errors", async () => {
    signIn("admin");
    mockApi({
      "POST /customers": {
        status: 400,
        body: {
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid request",
            details: [{ path: "email", message: "Invalid email address" }],
          },
        },
      },
    });
    const err = await api.createCustomer({ ...ada }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).fieldErrors()).toEqual({ email: "Invalid email address" });
  });

  it("drops the session on 401 so the app returns to login", async () => {
    signIn("admin");
    mockApi({ "GET /customers/1": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "expired" } } } });
    await expect(api.getCustomer("1")).rejects.toThrow("expired");
    expect(getSession()).toBeNull();
  });

  it("sends blank optional fields as null", async () => {
    signIn("admin");
    const calls = mockApi({ "PATCH /customers/1001": { body: ada } });
    await api.updateCustomer("1001", { middleName: "", city: "Mesa" });
    expect(calls[0]!.body).toEqual({ middleName: null, city: "Mesa" });
  });

  it("reports an unreachable server clearly", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(api.login("a", "b")).rejects.toThrow(/Can't reach the server/);
  });
});

describe("routing and login", () => {
  it("sends signed-out visitors to the login page", async () => {
    renderAt("/admin/customers");
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });

  it("signs an admin in and lands on the customer list", async () => {
    mockApi({
      "POST /auth/login": { body: { token: fakeToken(), role: "admin", custNbr: null } },
      "GET /customers?*": { body: { items: [ada], limit: 20, offset: 0, hasMore: false } },
    });
    renderAt("/login");

    await userEvent.type(screen.getByLabelText("Username"), "admin");
    await userEvent.type(screen.getByLabelText("Password"), "admin-password");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { name: "Customers" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Ada Lovelace" })).toBeInTheDocument();
    expect(getSession()?.role).toBe("admin");
  });

  it("shows the server's message on bad credentials", async () => {
    mockApi({
      "POST /auth/login": {
        status: 401,
        body: { error: { code: "UNAUTHORIZED", message: "Invalid username or password" } },
      },
    });
    renderAt("/login");
    await userEvent.type(screen.getByLabelText("Username"), "admin");
    await userEvent.type(screen.getByLabelText("Password"), "wrong");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid username or password");
  });

  it("keeps customers out of admin pages", async () => {
    signIn("user");
    mockApi({ "GET /customers/1001": { body: ada }, "GET /customers/1001/accounts": { body: [adaAccount] } });
    renderAt("/admin/customers");
    expect(await screen.findByRole("heading", { name: "Hello, Ada" })).toBeInTheDocument();
  });
});

describe("admin customer pages", () => {
  it("searches as you type and keeps the query in the URL-driven request", async () => {
    signIn("admin");
    const calls = mockApi({ "GET /customers?*": { body: { items: [], limit: 20, offset: 0, hasMore: false } } });
    renderAt("/admin/customers");

    await userEvent.type(await screen.findByLabelText("Search customers"), "hop");
    await waitFor(() => expect(calls.some((c) => c.path.includes("q=hop"))).toBe(true));
    expect(await screen.findByText(/No customers match/)).toBeInTheDocument();
  });

  it("shows a customer's accounts with money formatted", async () => {
    signIn("admin");
    mockApi({ "GET /customers/1001": { body: ada }, "GET /customers/1001/accounts": { body: [adaAccount] } });
    renderAt("/admin/customers/1001");

    const row = (await screen.findByText("2001")).closest("tr")!;
    expect(within(row).getByText("$5,000.00")).toBeInTheDocument();
    expect(within(row).getByText("$3,750.00")).toBeInTheDocument();
    expect(within(row).getByText("Active")).toBeInTheDocument();
  });

  it("edit sends only the changed fields", async () => {
    signIn("admin");
    const calls = mockApi({
      "GET /customers/1001": { body: ada },
      "GET /customers/1001/accounts": { body: [] },
      "PATCH /customers/1001": { body: { ...ada, city: "Mesa" } },
    });
    renderAt("/admin/customers/1001");

    await userEvent.click(await screen.findByRole("button", { name: "Edit profile" }));
    const city = screen.getByLabelText("City");
    await userEvent.clear(city);
    await userEvent.type(city, "Mesa");
    await userEvent.click(screen.getByRole("button", { name: "Save profile" }));

    await screen.findByText("Profile saved.");
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ city: "Mesa" });
  });

  it("shows the server's refusal when deleting a customer with a balance", async () => {
    signIn("admin");
    mockApi({
      "GET /customers/1001": { body: ada },
      "GET /customers/1001/accounts": { body: [adaAccount] },
      "DELETE /customers/1001": {
        status: 409,
        body: { error: { code: "CONFLICT", message: "Customer has accounts with a non-zero balance: 2001 (balance 1250.00)" } },
      },
    });
    renderAt("/admin/customers/1001");

    await userEvent.click(await screen.findByRole("button", { name: "Delete customer" }));
    const dialog = screen.getByRole("dialog", { name: "Delete Ada Lovelace?", hidden: true });
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete customer", hidden: true }));
    expect(await within(dialog).findByText(/non-zero balance/)).toBeInTheDocument();
  });
});
