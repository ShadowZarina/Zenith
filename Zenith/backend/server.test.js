import { expect, test } from "bun:test";
import { isApiPath, withShutdownTimeout } from "./server.js";

test("withShutdownTimeout resolves fast promises and clears the timeout timer", async () => {
  const originalClearTimeout = globalThis.clearTimeout;
  const cleared = [];
  globalThis.clearTimeout = (id) => {
    cleared.push(id);
    return originalClearTimeout(id);
  };
  try {
    const result = await withShutdownTimeout(Promise.resolve("done"), 10_000);
    expect(result).toBe("done");
    expect(cleared).toHaveLength(1);
    expect(cleared[0]).toBeDefined();
  } finally {
    globalThis.clearTimeout = originalClearTimeout;
  }
});

test("withShutdownTimeout propagates rejections and clears the timeout timer", async () => {
  const originalClearTimeout = globalThis.clearTimeout;
  const cleared = [];
  globalThis.clearTimeout = (id) => {
    cleared.push(id);
    return originalClearTimeout(id);
  };
  try {
    const failure = new Error("close failed");
    await expect(withShutdownTimeout(Promise.reject(failure), 10_000)).rejects.toBe(failure);
    expect(cleared).toHaveLength(1);
    expect(cleared[0]).toBeDefined();
  } finally {
    globalThis.clearTimeout = originalClearTimeout;
  }
});

test("withShutdownTimeout rejects hanging promises after timeoutMs", async () => {
  const hanging = new Promise(() => {});
  await expect(withShutdownTimeout(hanging, 15)).rejects.toThrow("Shutdown step timed out after 15ms.");
});

test("isApiPath keeps /api and /api/* isolated from static asset serving", () => {
  expect(isApiPath("/api")).toBe(true);
  expect(isApiPath("/api/")).toBe(true);
  expect(isApiPath("/api/health")).toBe(true);
  expect(isApiPath("/api/live")).toBe(true);
  expect(isApiPath("/api/unknown")).toBe(true);
  expect(isApiPath("/")).toBe(false);
  expect(isApiPath("/api-docs")).toBe(false);
  expect(isApiPath("/assets/app.js")).toBe(false);
});
