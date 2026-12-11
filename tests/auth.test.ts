import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app, loginAgent, resetDatabase, UUID_PATTERN } from "./helpers.js";

beforeAll(async () => {
  await resetDatabase();
});

describe("AUTH", () => {
  it("valid demo credentials set an HttpOnly, SameSite session cookie and return no secrets", async () => {
    const response = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: "admin", password: "admin" })
      .expect(200);

    expect(response.body.data.user.username).toBe("admin");
    expect(response.body.data.user.id).toMatch(UUID_PATTERN);
    expect(response.body.data.user).not.toHaveProperty("passwordHash");
    expect(response.body.data.user).not.toHaveProperty("password");

    const setCookie = (response.headers["set-cookie"] ?? []).join(";");
    expect(setCookie).toContain("sb_session=");
    expect(setCookie.toLowerCase()).toContain("httponly");
    expect(setCookie.toLowerCase()).toContain("samesite=lax");
    // COOKIE_SECURE is false in the test env; Secure must appear only in production.
    expect(setCookie.toLowerCase()).not.toContain("secure");

    // The session token must live only in the cookie, never in the JSON body.
    expect(JSON.stringify(response.body)).not.toContain("eyJ"); // JWT header marker
  });

  it("wrong password returns a generic 401 INVALID_CREDENTIALS without revealing which field failed", async () => {
    const response = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: "admin", password: "not-the-password" })
      .expect(401);

    expect(response.body.error.code).toBe("INVALID_CREDENTIALS");
    expect(response.body.error.message).toBe("Invalid username or password.");
    expect(JSON.stringify(response.body)).not.toMatch(/username.*incorrect|user not found/i);
  });

  it("unknown username also returns the same generic 401", async () => {
    const response = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: "no-such-user", password: "whatever" })
      .expect(401);

    expect(response.body.error.code).toBe("INVALID_CREDENTIALS");
    expect(response.body.error.message).toBe("Invalid username or password.");
  });

  it("empty fields are rejected with 400 VALIDATION_ERROR", async () => {
    const response = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: "", password: "" })
      .expect(400);

    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    const fields = (response.body.error.details ?? []).map(
      (detail: { field: string }) => detail.field,
    );
    expect(fields).toContain("username");
    expect(fields).toContain("password");
  });

  it("a protected route without a cookie returns 401 UNAUTHORIZED", async () => {
    const response = await request(app).get("/api/v1/weavers").expect(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
  });

  it("/auth/me returns 401 without a session and the user with one", async () => {
    await request(app).get("/api/v1/auth/me").expect(401);

    const agent = await loginAgent();
    const response = await agent.get("/api/v1/auth/me").expect(200);
    expect(response.body.data.user.username).toBe("admin");
    expect(response.body.data.user.id).toMatch(UUID_PATTERN);
    expect(response.body.data.user).not.toHaveProperty("passwordHash");
  });

  it("logout clears the session (204) and protected routes become 401 again", async () => {
    const agent = await loginAgent();
    await agent.get("/api/v1/auth/me").expect(200);

    await agent.post("/api/v1/auth/logout").expect(204);

    // The cleared cookie must not authenticate subsequent requests.
    const after = await agent.get("/api/v1/auth/me").expect(401);
    expect(after.body.error.code).toBe("UNAUTHORIZED");
  });
});
