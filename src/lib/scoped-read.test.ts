import { describe, expect, it } from "vitest";
import { createScopedRead, readParallel } from "./scoped-read";

const deferred = () => {
  let release: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release: () => release() };
};

describe("scoped radar reads", () => {
  it("starts items and settings before either finishes", async () => {
    const wait = deferred();
    const starts: string[] = [];
    const task = readParallel(
      () => {
        starts.push("items");
        return wait.promise;
      },
      () => {
        starts.push("settings");
        return wait.promise;
      },
    );
    expect(starts).toEqual(["items", "settings"]);
    wait.release();
    await task;
  });
  it("joins concurrent entry reads but allows later refresh", async () => {
    const read = createScopedRead();
    read.select("admin:full");
    const wait = deferred();
    let calls = 0;
    const work = async () => {
      calls++;
      await wait.promise;
    };
    const first = read.run(work);
    const second = read.run(work);
    expect(first).toBe(second);
    await Promise.resolve();
    expect(calls).toBe(1);
    wait.release();
    await first;
    await read.run(work);
    expect(calls).toBe(2);
  });
  it("isolates accounts and rejects a late previous-account result", async () => {
    const read = createScopedRead();
    read.select("admin:full");
    const wait = deferred();
    const applied: string[] = [];
    const first = read.run(async (current) => {
      await wait.promise;
      if (current()) applied.push("admin");
    });
    await Promise.resolve();
    read.select("visitor:public");
    await read.run(async (current) => {
      if (current()) applied.push("public");
    });
    wait.release();
    await first;
    expect(applied).toEqual(["public"]);
  });
  it("same identity preserves its generation; embed audience invalidates it", () => {
    const read = createScopedRead();
    read.select("admin:full");
    const current = read.current();
    expect(read.select("admin:full")).toBe(false);
    expect(current()).toBe(true);
    expect(read.select("admin:public")).toBe(true);
    expect(current()).toBe(false);
  });
});
