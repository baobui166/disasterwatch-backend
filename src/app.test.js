"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
// The auth module insists on this at load time; the value does not matter here.
process.env.PASSWORD_PEPPER ??= "test-pepper";
const app = require("./app");

const serve = (t) =>
  new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      t.after(() => {
        server.closeAllConnections();
        server.close();
      });
      resolve(`http://127.0.0.1:${server.address().port}`);
    });
  });

test("health answers 200 and is never counted or blocked", async (t) => {
  const base = await serve(t);
  for (let i = 0; i < 5; i++) {
    assert.equal((await fetch(`${base}/health`)).status, 200);
  }
});

test("an IP that causes 300 errors is blocked on the 301st, but health still answers", async (t) => {
  const base = await serve(t);
  for (let i = 0; i < 300; i++) {
    const res = await fetch(`${base}/api/v1/nothing-here`);
    assert.equal(res.status, 404);
  }
  assert.equal((await fetch(`${base}/api/v1/nothing-here`)).status, 429);
  assert.equal((await fetch(`${base}/health`)).status, 200);
});
