import request from "supertest";
import { expect, test } from "vitest";
import app from "./app.ts";

test("health answers 200 and is never counted or blocked", async () => {
  for (let i = 0; i < 5; i++) {
    expect((await request(app).get("/health")).status).toBe(200);
  }
});

test("an IP that causes 300 errors is blocked on the 301st, but health still answers", async () => {
  for (let i = 0; i < 300; i++) {
    const res = await request(app).get("/api/v1/nothing-here");
    expect(res.status).toBe(404);
  }
  expect((await request(app).get("/api/v1/nothing-here")).status).toBe(429);
  expect((await request(app).get("/health")).status).toBe(200);
});
