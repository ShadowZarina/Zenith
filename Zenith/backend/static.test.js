import { afterEach, describe, expect, test } from "bun:test";
import { lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ConfigurationError } from "./config.js";
import { createStaticHandler } from "./static.js";

const tempDirs = [];

function createDistFixture(files = {}) {
  const baseDir = mkdtempSync(join(tmpdir(), "zenith-static-"));
  tempDirs.push(baseDir);
  const distDir = join(baseDir, "dist");
  mkdirSync(distDir, { recursive: true });
  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = join(distDir, relativePath);
    mkdirSync(join(fullPath, ".."), { recursive: true });
    writeFileSync(fullPath, content);
  }
  return { baseDir, distDir };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe("static handler startup validation", () => {
  test("rejects missing directory, non-directory path, blank path, and missing index.html", () => {
    const { baseDir, distDir } = createDistFixture({});
    const filePath = join(baseDir, "not-a-dir");
    writeFileSync(filePath, "hello");

    expect(() => createStaticHandler("")).toThrow(ConfigurationError);
    expect(() => createStaticHandler("   ")).toThrow(ConfigurationError);
    expect(() => createStaticHandler(`${distDir}\0extra`)).toThrow(ConfigurationError);
    expect(() => createStaticHandler(join(baseDir, "missing"))).toThrow(ConfigurationError);
    expect(() => createStaticHandler(filePath)).toThrow(ConfigurationError);
    expect(() => createStaticHandler(distDir)).toThrow(ConfigurationError);
  });
});

describe("static handler serving and security", () => {
  test("serves index.html on / with no-store and nosniff, and supports HEAD", async () => {
    const html = "<!doctype html><title>Zenith</title>";
    const { distDir } = createDistFixture({ "index.html": html });
    const handle = createStaticHandler(distDir);

    const getRes = handle(new Request("https://zenith-staging.dcism.org/"));
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(getRes.headers.get("cache-control")).toBe("no-store");
    expect(getRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(getRes.headers.get("content-length")).toBe(String(Buffer.byteLength(html)));
    expect(await getRes.text()).toBe(html);

    const headRes = handle(new Request("https://zenith-staging.dcism.org/", { method: "HEAD" }));
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get("content-length")).toBe(String(Buffer.byteLength(html)));
    expect(await headRes.text()).toBe("");
  });

  test("serves allowlisted built assets with MIME types and no-cache", async () => {
    const { distDir } = createDistFixture({
      "index.html": "<!doctype html>",
      "assets/app.js": "console.log('ok');",
      "assets/styles.css": "body{}",
      "assets/font.woff2": "font-bytes",
      "icon.svg": "<svg></svg>",
    });
    const handle = createStaticHandler(distDir);

    for (const [path, expectedType, expectedBody] of [
      ["/assets/app.js", "text/javascript; charset=utf-8", "console.log('ok');"],
      ["/assets/app.js?v=1", "text/javascript; charset=utf-8", "console.log('ok');"],
      ["/assets/styles.css", "text/css; charset=utf-8", "body{}"],
      ["/assets/font.woff2", "font/woff2", "font-bytes"],
      ["/icon.svg", "image/svg+xml", "<svg></svg>"],
    ]) {
      const res = handle(new Request(`https://zenith-staging.dcism.org${path}`));
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe(expectedType);
      expect(res.headers.get("cache-control")).toBe("no-cache");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(await res.text()).toBe(expectedBody);
    }
  });

  test("rejects unsupported methods with 405 and Allow header", () => {
    const { distDir } = createDistFixture({ "index.html": "<!doctype html>" });
    const handle = createStaticHandler(distDir);

    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const res = handle(new Request("https://zenith-staging.dcism.org/", { method }));
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("GET, HEAD");
    }
  });

  test("blocks traversal, dotfiles, disallowed extensions, directories, and unknown paths", () => {
    const { baseDir, distDir } = createDistFixture({
      "index.html": "<!doctype html>",
      "assets/app.js": "ok",
      ".env": "SECRET=nope",
      ".hidden/app.js": "nope",
      "app.js.map": "{}",
      "notes.txt": "nope",
    });
    writeFileSync(join(baseDir, "outside.js"), "secret");
    const handle = createStaticHandler(distDir);

    for (const path of [
      "/missing.js",
      "/assets",
      "/assets/",
      "/assets//app.js",
      "/.env",
      "/.hidden/app.js",
      "/app.js.map",
      "/notes.txt",
      "/../outside.js",
      "/assets/../../outside.js",
      "/%2e%2e/outside.js",
      "/assets%2f..%2f.env",
      "/assets%5c..%5coutside.js",
      "/assets/app.js%00.png",
    ]) {
      const res = handle(new Request(`https://zenith-staging.dcism.org${path}`));
      expect(res.status).toBe(404);
    }

    const malformed = handle(new Request("https://zenith-staging.dcism.org/%E0%A4%A"));
    expect(malformed.status).toBe(400);
  });

  test("blocks symlinks escaping dist or targeting dotfiles and disallowed extensions", () => {
    const { baseDir, distDir } = createDistFixture({
      "index.html": "<!doctype html>",
      ".env": "SECRET=nope",
      "secret.map": "{}",
    });
    const outsideJs = join(baseDir, "outside.js");
    writeFileSync(outsideJs, "secret");

    const realRoot = realpathSync(distDir);
    const fakeLinks = new Map([
      [resolve(realRoot, "escape.js"), realpathSync(outsideJs)],
      [resolve(realRoot, "dot.js"), realpathSync(join(distDir, ".env"))],
      [resolve(realRoot, "map.js"), realpathSync(join(distDir, "secret.map"))],
    ]);

    const handle = createStaticHandler(distDir, {
      realpath: (path) => fakeLinks.get(resolve(path)) ?? realpathSync(path),
      lstat: lstatSync,
    });

    for (const path of ["/escape.js", "/dot.js", "/map.js"]) {
      const res = handle(new Request(`https://zenith-staging.dcism.org${path}`));
      expect(res.status).toBe(404);
    }
  });
});
