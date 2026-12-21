import { type Connection, connect, fixtureDir, seed, users } from "@twiggy/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { createTokens } from "../src/tokens.ts";

const SECRET = "test-secret-that-is-long-enough-to-use";
const tokens = createTokens(SECRET);
let connection: Connection;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  connection = await connect("memory");
  await seed(connection.db, fixtureDir);
  app = createApp({ services: { db: connection.db, now: () => new Date(), simSpeed: 1 }, tokens });
});
afterAll(() => connection?.close());

async function call(method: string, path: string, options: { token?: string; body?: unknown } = {}) {
  const response = await app.request(path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  return { status: response.status, body: (await response.json()) as any };
}

const signUp = async (email: string) =>
  (await call("POST", "/api/auth/signup", { body: { email, password: "correct horse" } })).body.token as string;

describe("sign up and log in", () => {
  it("signs up, then logs in regardless of email casing", async () => {
    const token = await signUp("asha@example.com");
    const login = await call("POST", "/api/auth/login", {
      body: { email: "ASHA@example.com", password: "correct horse" },
    });
    expect(login.status).toBe(200);
    const [first, second] = await Promise.all([
      call("GET", "/api/me", { token }), call("GET", "/api/me", { token: login.body.token }),
    ]);
    expect(first.body.id).toBe(second.body.id);
    expect(first.body.profile.diet).toBeNull();
    expect(JSON.stringify(first.body)).not.toContain("argon2");
  });

  it("stores only an argon2id hash", async () => {
    await signUp("hash@example.com");
    const [user] = await connection.db.select().from(users).where(eq(users.email, "hash@example.com"));
    expect(user!.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it("rejects duplicates and bad credentials, without saying which part was wrong", async () => {
    await signUp("dup@example.com");
    const again = await call("POST", "/api/auth/signup", { body: { email: "Dup@example.com", password: "another one" } });
    expect(again.status).toBe(409);
    const wrong = await call("POST", "/api/auth/login", { body: { email: "dup@example.com", password: "wrong password" } });
    const unknown = await call("POST", "/api/auth/login", { body: { email: "nobody@example.com", password: "wrong password" } });
    expect(wrong.status).toBe(401);
    expect(unknown).toEqual(wrong);
  });
});

describe("tokens", () => {
  it("rejects missing, malformed, forged, expired and orphaned tokens", async () => {
    const id = (await call("GET", "/api/me", { token: await signUp("tok@example.com") })).body.id;
    const bad = [
      undefined,
      "nonsense",
      await createTokens("a-different-secret-of-enough-length!").issue(id),
      await createTokens(SECRET, "-1s").issue(id),
      await tokens.issue(crypto.randomUUID()),
    ];
    for (const token of bad) expect((await call("GET", "/api/me", { token })).status).toBe(401);
  });
});

describe("profile", () => {
  it("changes only the token owner's profile", async () => {
    const [a, b] = [await signUp("a@example.com"), await signUp("b@example.com")];
    const updated = await call("PATCH", "/api/me/profile", {
      token: a, body: { diet: "jain", allergens: ["Groundnuts"], defaultBudget: 400, city: "bangalore" },
    });
    expect(updated.body.profile).toMatchObject({
      diet: "jain", allergens: ["peanut"], defaultBudget: 400, city: "Bengaluru",
    });
    expect((await call("GET", "/api/me", { token: b })).body.profile).toMatchObject({ diet: null, allergens: [] });
  });

  it("refuses a user id in the body", async () => {
    const token = await signUp("c@example.com");
    const result = await call("PATCH", "/api/me/profile", { token, body: { userId: crypto.randomUUID(), diet: "veg" } });
    expect(result.status).toBe(400);
  });

  it("keeps untouched fields, and moves coordinates with the city", async () => {
    const token = await signUp("d@example.com");
    await call("PATCH", "/api/me/profile", { token, body: { diet: "veg", city: "Pune", lat: 18.6, lng: 73.8 } });
    const moved = await call("PATCH", "/api/me/profile", { token, body: { city: "Bengaluru" } });
    expect(moved.body.profile.diet).toBe("veg");
    expect(moved.body.profile.lat).toBeCloseTo(12.96, 1);
  });
});

describe("POST /api/eval/token", () => {
  const profile = { diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 500 };

  it("creates a fresh, located user with the profile on every call", async () => {
    const [first, second] = [
      await call("POST", "/api/eval/token", { body: profile }), await call("POST", "/api/eval/token", { body: profile }),
    ];
    expect(first.status).toBe(200);
    expect(Object.keys(first.body)).toEqual(["token"]);
    const me = (await call("GET", "/api/me", { token: first.body.token })).body;
    expect(me.profile).toMatchObject({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", defaultBudget: 500 });
    expect(me.profile.lat).toBeCloseTo(12.96, 1);
    expect((await call("GET", "/api/me", { token: second.body.token })).body.id).not.toBe(me.id);
  });

  it.each(["veg", "jain", "eggetarian", "nonveg"])("accepts the %s diet", async (diet) => {
    expect((await call("POST", "/api/eval/token", { body: { ...profile, diet } })).status).toBe(200);
  });

  it("rejects unknown diets and cities, and bodies that are not JSON", async () => {
    expect((await call("POST", "/api/eval/token", { body: { ...profile, diet: "keto" } })).status).toBe(400);
    const city = await call("POST", "/api/eval/token", { body: { ...profile, city: "Atlantis" } });
    expect(city.body.error.message).toContain("Bengaluru, Pune");
    expect((await app.request("/api/eval/token", { method: "POST", body: "{" })).status).toBe(400);
  });
});

describe("seed", () => {
  it("can be re-run", async () => {
    expect(await seed(connection.db, fixtureDir)).toMatchObject({ restaurants: 5, dishes: 14 });
  });
});
