import { readFile } from "node:fs/promises";
import { expect, test } from "bun:test";
import { commands, frontendTest } from "../../../scripts/workspace.js";

const rootPackageUrl = new URL("../../../package.json", import.meta.url);
const workspaceScriptUrl = new URL("../../../scripts/workspace.js", import.meta.url);

test("root package.json scripts invoke scripts/workspace.js via bun --no-env-file and never node", async () => {
  const packageJson = JSON.parse(await readFile(rootPackageUrl, "utf8"));
  const scriptEntries = Object.entries(packageJson.scripts ?? {});

  expect(scriptEntries.length).toBe(9);
  for (const [, scriptCommand] of scriptEntries) {
    expect(scriptCommand.startsWith("node ")).toBe(false);
    expect(scriptCommand).not.toContain("node ");
    expect(scriptCommand).toMatch(/^bun --no-env-file scripts\/workspace\.js \S+$/);
  }
});

test("every root package.json script subcommand maps to a defined workspace command", async () => {
  const packageJson = JSON.parse(await readFile(rootPackageUrl, "utf8"));
  const workspaceSource = await readFile(workspaceScriptUrl, "utf8");

  expect(workspaceSource).toContain("export const commands =");
  for (const [, scriptCommand] of Object.entries(packageJson.scripts ?? {})) {
    const match = /^bun --no-env-file scripts\/workspace\.js (\S+)$/.exec(scriptCommand);
    expect(match).not.toBeNull();
    const subcommand = match[1];
    expect(Object.hasOwn(commands, subcommand)).toBe(true);
    expect(Array.isArray(commands[subcommand])).toBe(true);
    expect(commands[subcommand].length).toBeGreaterThan(0);
  }
});

test("frontendTest discovers all tests across src/api, src/app, src/features, and scripts", async () => {
  const workspaceSource = await readFile(workspaceScriptUrl, "utf8");

  expect(frontendTest.args).toEqual([
    "--no-env-file",
    "test",
    "src/api",
    "src/app",
    "src/features",
    "scripts",
  ]);
  expect(frontendTest.args).not.toContain("src/features/canvas-prototype");
  expect(frontendTest.args).not.toContain("scripts/api-proxy.test.js");
  expect(workspaceSource).not.toContain("src/features/canvas-prototype");
  expect(workspaceSource).not.toContain("scripts/api-proxy.test.js");
  expect(commands["test:frontend"]).toContain(frontendTest);
  expect(commands.test).toContain(frontendTest);
});
