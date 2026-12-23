import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import request from "supertest";
import { afterAll, describe, expect, test } from "vitest";
import { serveFrontend } from "./serveFrontend.ts";

// A built frontend as Vite leaves it: index.html, hashed files in assets/,
// and the service worker beside index.html.
const dir = mkdtempSync(path.join(tmpdir(), "dw-frontend-"));
mkdirSync(path.join(dir, "assets"));
writeFileSync(path.join(dir, "index.html"), "<!doctype html><title>DisasterWatch</title>");
writeFileSync(path.join(dir, "assets", "index-abc123.js"), "console.log('app')");
writeFileSync(path.join(dir, "sw.js"), "self.addEventListener('fetch', () => {})");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// The order app.ts uses: the API first, then the frontend, then the 404.
const app = express();
app.get("/api/v1/ping", (req, res) => res.json({ ok: true }));
app.use(serveFrontend(dir));
app.use((req, res) => res.status(404).json({ message: "Route not found" }));

describe("serveFrontend", () => {
  test("the home page is index.html, checked again on every visit", async () => {
    const res = await request(app).get("/").set("Accept", "text/html");
    expect(res.status).toBe(200);
    expect(res.text).toContain("<title>DisasterWatch</title>");
    expect(res.headers["cache-control"]).toBe("no-cache");
  });

  test("a page of the app, opened directly, gets index.html for the browser to route", async () => {
    const res = await request(app).get("/requests/123").set("Accept", "text/html");
    expect(res.status).toBe(200);
    expect(res.text).toContain("<title>DisasterWatch</title>");
    expect(res.headers["cache-control"]).toBe("no-cache");
  });

  test("hashed files are kept by browsers for a year", async () => {
    const res = await request(app).get("/assets/index-abc123.js");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
  });

  test("a hashed file that is gone is a 404, never index.html", async () => {
    const res = await request(app).get("/assets/index-old999.js").set("Accept", "*/*");
    expect(res.status).toBe(404);
    expect(res.text).not.toContain("DisasterWatch");
  });

  test("the service worker is checked again on every visit, so updates reach people", async () => {
    const res = await request(app).get("/sw.js");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-cache");
  });

  test("the API keeps its own answers and its JSON 404", async () => {
    expect((await request(app).get("/api/v1/ping")).body).toEqual({ ok: true });
    const missing = await request(app).get("/api/v1/nothing-here").set("Accept", "text/html");
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: "Route not found" });
  });

  test("only page visits fall back to index.html", async () => {
    expect((await request(app).post("/requests/123").set("Accept", "text/html")).status).toBe(404);
    expect((await request(app).get("/requests/123").set("Accept", "application/json")).status).toBe(
      404,
    );
  });
});
