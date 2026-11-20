import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { connect, disconnect, skip } from "../testing/db.ts";
import SyncStatusModel from "../model/syncStatus.model.ts";
import repo from "./syncStatus.repository.ts";

describe.skipIf(Boolean(skip))("syncStatus repository", () => {
  beforeAll(connect);
  afterAll(disconnect);
  beforeEach(async () => {
    await SyncStatusModel.deleteMany({});
  });

  test("failures count up, a success resets the count but keeps the last error", async () => {
    const t1 = new Date("2026-11-20T00:00:00Z");
    const t2 = new Date("2026-11-20T00:02:00Z");
    const t3 = new Date("2026-11-20T00:04:00Z");
    await repo.recordFailure("gdacs", t1, "HTTP 503 https://gdacs\n    at stack line");
    await repo.recordFailure("gdacs", t2, "timeout");

    let status = await repo.findBySource("gdacs");
    expect(status?.consecutiveFailures).toBe(2);
    expect(status?.lastSuccessAt).toBeNull();
    expect(status?.lastAttemptAt).toEqual(t2);
    expect(status?.lastError).toBe("timeout");

    await repo.recordSuccess("gdacs", t3);
    status = await repo.findBySource("gdacs");
    expect(status?.consecutiveFailures).toBe(0);
    expect(status?.lastSuccessAt).toEqual(t3);
    expect(status?.lastAttemptAt).toEqual(t3);
    expect(status?.lastError).toBe("timeout");
  });

  test("only the first line of an error is kept, up to 500 characters", async () => {
    await repo.recordFailure("usgs", new Date(), `${"x".repeat(600)}\nsecond line`);
    const status = await repo.findBySource("usgs");
    expect(status?.lastError).toBe("x".repeat(500));
  });

  test("findAll lists one document per source", async () => {
    await repo.recordSuccess("usgs", new Date());
    await repo.recordSuccess("usgs", new Date());
    await repo.recordFailure("gdacs", new Date(), "boom");
    expect((await repo.findAll()).map((s) => s.source).sort()).toEqual(["gdacs", "usgs"]);
  });
});
