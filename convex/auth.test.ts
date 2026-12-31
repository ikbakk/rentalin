/// <reference types="vite/client" />

import { convexTest } from "convex-test";
import { exportPKCS8, generateKeyPair } from "jose";
import { randomBytes, scryptSync } from "node:crypto";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
const email = "owner@example.test";
let privateKey = "";

beforeAll(async () => {
  privateKey = await exportPKCS8((await generateKeyPair("RS256", { extractable: true })).privateKey);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

// The format and parameters of lucia@3 `Scrypt`, which @convex-dev/auth 0.0.95 used.
function previousLibraryHash(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = scryptSync(password, salt, 64, { N: 16384, r: 16, p: 1, maxmem: 64 * 1024 * 1024 });
  return `${salt}:${key.toString("hex")}`;
}

function setup() {
  vi.stubEnv("JWT_PRIVATE_KEY", privateKey);
  vi.stubEnv("CONVEX_SITE_URL", "https://auth-test.convex.site");
  const t = convexTest(schema, modules);
  const password = (params: Record<string, string>) => t.action(api.auth.signIn, { provider: "password", params });
  return { t, password };
}

test("a password hash written by the previous library version still signs in", async () => {
  const { t, password } = setup();
  await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email });
    await ctx.db.insert("authAccounts", {
      userId,
      provider: "password",
      providerAccountId: email,
      secret: previousLibraryHash("old-library-password-1"),
    });
  });
  const result = await password({ flow: "signIn", email, password: "old-library-password-1" });
  expect(result.tokens?.token).toBeTruthy();
});

test("password guesses through sign-up are rate limited", async () => {
  const { password } = setup();
  await password({ flow: "signUp", email, password: "correct-password-123" });
  // GHSA-8294-qrgq-r2pw: before 0.0.99 the sign-up path ignored the failed-attempt limit.
  for (let attempt = 0; attempt < 10; attempt++) {
    await expect(password({ flow: "signUp", email, password: `wrong-password-${attempt}` })).rejects.toThrow();
  }
  await expect(password({ flow: "signUp", email, password: "correct-password-123" })).rejects.toThrow("too many failed attempts");
});

test("password reset by emailed code still works", async () => {
  const { password } = setup();
  vi.stubEnv("SITE_URL", "https://app.example.test");
  vi.stubEnv("AUTH_RESEND_KEY", "test-api-key");
  vi.stubEnv("AUTH_EMAIL_FROM", "Rentalin <account@example.test>");
  let code = "";
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    code = /code is ([A-F0-9]{12})/.exec(JSON.parse(init.body as string).text)![1];
    return new Response("{}", { status: 200 });
  });

  await password({ flow: "signUp", email, password: "first-password-123" });
  await password({ flow: "reset", email });
  const reset = await password({ flow: "reset-verification", email, code, newPassword: "second-password-456" });
  expect(reset.tokens?.token).toBeTruthy();
  expect((await password({ flow: "signIn", email, password: "second-password-456" })).tokens?.token).toBeTruthy();
  await expect(password({ flow: "signIn", email, password: "first-password-123" })).rejects.toThrow();
});
