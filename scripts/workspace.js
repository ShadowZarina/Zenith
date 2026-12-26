import { fileURLToPath } from "node:url";

// Use the same Bun executable for every child, even when a dependency exposes a bun shim.
if (!Bun.semver.satisfies(Bun.version, ">=1.4.5")) {
  console.error("Zenith requires Bun 1.4.5 or newer. Invoke scripts/workspace.js with the intended Bun executable.");
  process.exit(1);
}

const frontend = fileURLToPath(new URL("../Zenith/frontend/", import.meta.url));
const backend = fileURLToPath(new URL("../Zenith/backend/", import.meta.url));
const frontendTest = { cwd: frontend, args: ["--no-env-file", "test", "src/app", "src/features/canvas-prototype", "scripts/api-proxy.test.js"] };
const backendTest = { cwd: backend, args: [
  "--no-env-file", "test", "config.test.js", "http.test.js", "contracts", "graph",
  "access/credentials.test.js",
  "db/client.test.js", "db/indexes.test.js", "db/universes.test.js", "testing/fixture-safety.test.js",
] };
const commands = {
  dev: [{ cwd: frontend, args: ["--no-env-file", "--hot", "scripts/dev.js"] }],
  build: [{ cwd: frontend, args: ["--no-env-file", "scripts/build.js"] }],
  test: [frontendTest, backendTest],
  "test:frontend": [frontendTest],
  "test:backend": [backendTest],
  "test:backend:integration": [{ cwd: backend, args: ["--no-env-file", "test", "testing/mongodb.integration.test.js"] }],
  "backend:start": [{ cwd: backend, args: ["--no-env-file", "server.js"] }],
  "backend:indexes": [{ cwd: backend, args: ["--no-env-file", "db/indexes.js"] }],
};

const steps = commands[process.argv[2]];
if (!steps) {
  console.error("Choose a documented Zenith workspace command.");
  process.exit(1);
}

for (const { cwd, args } of steps) {
  const child = Bun.spawn([process.execPath, ...args], { cwd, stdin: "inherit", stdout: "inherit", stderr: "inherit" });
  const forwardInterrupt = () => child.kill("SIGINT");
  const forwardTermination = () => child.kill("SIGTERM");
  process.on("SIGINT", forwardInterrupt);
  process.on("SIGTERM", forwardTermination);
  const code = await child.exited;
  process.off("SIGINT", forwardInterrupt);
  process.off("SIGTERM", forwardTermination);
  if (code !== 0) process.exit(code || 1);
}
