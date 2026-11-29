import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../app";

/**
 * The browser joins its Sentry trace to this API's and quotes one reference id
 * for both. That only works while CORS admits the tracing headers and lets the
 * browser read the id back - a missing header fails preflight on every call.
 */
describe("frontend <-> API Sentry link", () => {
  const origin = "http://localhost:5173";

  it("admits the tracing and correlation headers in preflight", async () => {
    const res = await request(app)
      .options("/trainings/upcoming")
      .set("Origin", origin)
      .set("Access-Control-Request-Method", "GET")
      .set("Access-Control-Request-Headers", "sentry-trace,baggage,x-correlation-id,authorization");
    expect(res.status).toBe(200);
    const allowed = String(res.headers["access-control-allow-headers"]).toLowerCase();
    for (const header of ["sentry-trace", "baggage", "x-correlation-id"]) {
      expect(allowed).toContain(header);
    }
  });

  it("echoes the browser's correlation id and exposes it to the page", async () => {
    const res = await request(app)
      .get("/no-such-route")
      .set("Origin", origin)
      .set("X-Correlation-Id", "abc12345");
    expect(res.headers["x-correlation-id"]).toBe("abc12345");
    expect(String(res.headers["access-control-expose-headers"]).toLowerCase()).toContain("x-correlation-id");
  });
});
