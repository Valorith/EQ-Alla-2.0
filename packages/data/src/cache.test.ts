import { beforeEach, describe, expect, it, vi } from "vitest";
import { cacheGet, cacheGetOrResolve, cacheSet, clearMemoryCache, memoryCacheMaxEntries } from "./cache";

describe("memory cache", () => {
  beforeEach(() => clearMemoryCache());

  it("evicts the least recently used entry once full", async () => {
    for (let index = 0; index < memoryCacheMaxEntries; index += 1) {
      await cacheSet(`key-${index}`, index, 60);
    }

    // Reading key-0 makes key-1 the oldest.
    expect(await cacheGet("key-0")).toBe(0);
    await cacheSet("overflow", "value", 60);

    expect(await cacheGet("key-0")).toBe(0);
    expect(await cacheGet("key-1")).toBeNull();
    expect(await cacheGet("overflow")).toBe("value");
  });

  it("does not cache missing records", async () => {
    const resolve = vi.fn(async () => undefined);
    await cacheGetOrResolve("missing", 60, resolve);
    await cacheGetOrResolve("missing", 60, resolve);
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it("does not cache failures", async () => {
    await expect(
      cacheGetOrResolve("flaky", 60, async () => {
        throw new Error("database offline");
      })
    ).rejects.toThrow("database offline");
    expect(await cacheGetOrResolve("flaky", 60, async () => "recovered")).toBe("recovered");
  });
});
