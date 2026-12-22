import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (!Bun.semver.satisfies(Bun.version, ">=1.4.5")) {
  console.error("Zenith requires Bun 1.4.5 or newer. Run this script with the intended Bun executable.");
  process.exit(1);
}

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const stateDir = resolve(repoRoot, "logs", "zenith-service");

const BACKEND_SECRET_KEYS = ["MONGODB_URI", "ZENITH_TEST_MONGODB_URI"];
const VALID_ENVS = ["test", "staging", "production"];

const services = {
  backend: {
    name: "backend",
    cwd: resolve(repoRoot, "Zenith", "backend"),
    args: ["--no-env-file", "server.js"],
    logFile: resolve(stateDir, "backend.log"),
    stateFile: resolve(stateDir, "backend.json"),
    url(env) {
      const host = env.ZENITH_HOST?.trim() || "127.0.0.1";
      const port = env.ZENITH_PORT?.trim() || "4300";
      return `http://${host}:${port}/api/health`;
    },
  },
  frontend: {
    name: "frontend",
    cwd: resolve(repoRoot, "Zenith", "frontend"),
    args: ["--no-env-file", "--hot", "scripts/dev.js"],
    logFile: resolve(stateDir, "frontend.log"),
    stateFile: resolve(stateDir, "frontend.json"),
    url() {
      return "http://127.0.0.1:3000";
    },
  },
};

function printUsage() {
  console.log(`Zenith runner (Windows & Linux)

Usage:
  bun --no-env-file scripts/runner.js quick-start [all|backend|frontend] [--env-file <path>] [--expect-env <env>]
  bun --no-env-file scripts/runner.js start [all|backend|frontend] [--env-file <path>] [--expect-env <env>]
  bun --no-env-file scripts/runner.js stop [all|backend|frontend]
  bun --no-env-file scripts/runner.js restart [all|backend|frontend] [--env-file <path>] [--expect-env <env>]
  bun --no-env-file scripts/runner.js status
  bun --no-env-file scripts/runner.js logs [all|backend|frontend] [--lines <n>]

Environment:
  By default, the backend inherits variables already set in your environment.
  Pass --env-file <path> (or set ZENITH_ENV_FILE) to load backend variables from a file.
  Pass --expect-env <test|staging|production> to refuse starting in a different mode.
  Bun is always invoked with --no-env-file so no .env file is auto-loaded.

State and logs are stored in:
  ${stateDir}
`);
}

function parseArgs(argv) {
  const positionals = [];
  let envFile = process.env.ZENITH_ENV_FILE?.trim() || null;
  let expectEnv = null;
  let lines = 40;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      return { help: true, positionals, envFile, expectEnv, lines };
    }
    if (arg === "--env-file") {
      const value = argv[i + 1];
      if (!value) throw new Error("--env-file requires a file path.");
      envFile = value;
      i += 1;
      continue;
    }
    if (arg.startsWith("--env-file=")) {
      const value = arg.slice("--env-file=".length);
      if (!value) throw new Error("--env-file requires a file path.");
      envFile = value;
      continue;
    }
    if (arg === "--expect-env") {
      const value = argv[i + 1];
      if (!value || !VALID_ENVS.includes(value)) {
        throw new Error(`--expect-env must be one of: ${VALID_ENVS.join(", ")}.`);
      }
      expectEnv = value;
      i += 1;
      continue;
    }
    if (arg.startsWith("--expect-env=")) {
      const value = arg.slice("--expect-env=".length);
      if (!value || !VALID_ENVS.includes(value)) {
        throw new Error(`--expect-env must be one of: ${VALID_ENVS.join(", ")}.`);
      }
      expectEnv = value;
      continue;
    }
    if (arg === "--lines") {
      const value = argv[i + 1];
      const parsed = Number(value);
      if (!value || !Number.isInteger(parsed) || parsed < 1) {
        throw new Error("--lines must be a positive integer.");
      }
      lines = parsed;
      i += 1;
      continue;
    }
    if (arg.startsWith("--lines=")) {
      const value = arg.slice("--lines=".length);
      const parsed = Number(value);
      if (!value || !Number.isInteger(parsed) || parsed < 1) {
        throw new Error("--lines must be a positive integer.");
      }
      lines = parsed;
      continue;
    }
    if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    }
    positionals.push(arg);
  }

  return { help: false, positionals, envFile, expectEnv, lines };
}

function parseEnvFile(filePath) {
  const resolved = resolve(filePath);
  if (!existsSync(resolved)) {
    throw new Error(`Environment file not found: ${resolved}`);
  }
  const content = readFileSync(resolved, "utf8");
  const values = {};
  const lines = content.split(/\r?\n/);

  for (let idx = 0; idx < lines.length; idx += 1) {
    const trimmed = lines[idx].trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const withoutExport = trimmed.startsWith("export ") ? trimmed.slice("export ".length).trim() : trimmed;
    const eq = withoutExport.indexOf("=");
    if (eq <= 0) {
      throw new Error(`Invalid entry in ${resolved} at line ${idx + 1}: expected KEY=VALUE.`);
    }

    const key = withoutExport.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      throw new Error(`Invalid variable name in ${resolved} at line ${idx + 1}.`);
    }

    let value = withoutExport.slice(eq + 1).trim();
    if (
      (value.startsWith("\"") && value.endsWith("\"") && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }

  return { path: resolved, values };
}

function buildBackendEnv(envFileValues) {
  return { ...process.env, ...envFileValues };
}

function buildFrontendEnv() {
  const env = { ...process.env };
  for (const key of BACKEND_SECRET_KEYS) {
    delete env[key];
  }
  return env;
}

function validateBackendEnv(env, expectEnv = null) {
  const missing = [];
  const errors = [];
  const warnings = [];

  const zenithEnv = env.ZENITH_ENV?.trim() || "";
  if (!zenithEnv) {
    missing.push("ZENITH_ENV");
  } else if (!VALID_ENVS.includes(zenithEnv)) {
    errors.push(`ZENITH_ENV must be one of: ${VALID_ENVS.join(", ")}.`);
  } else if (expectEnv && zenithEnv !== expectEnv) {
    errors.push(`Expected ZENITH_ENV=${expectEnv}, but got ZENITH_ENV=${zenithEnv}. Refusing to start.`);
  }

  const port = env.ZENITH_PORT?.trim() || "";
  if (!port) {
    missing.push("ZENITH_PORT");
  } else if (port !== "4300") {
    warnings.push(
      `ZENITH_PORT is ${port}, but Zenith/frontend/scripts/api-proxy.js forwards /api/* to http://127.0.0.1:4300.`,
    );
  }

  if (!env.ZENITH_ALLOWED_ORIGINS?.trim()) {
    missing.push("ZENITH_ALLOWED_ORIGINS");
  }

  if (zenithEnv === "test") {
    if (!env.ZENITH_TEST_MONGODB_URI?.trim()) missing.push("ZENITH_TEST_MONGODB_URI");
    if (!env.ZENITH_TEST_MONGODB_DB?.trim()) missing.push("ZENITH_TEST_MONGODB_DB");
    if (env.MONGODB_URI?.trim() || env.MONGODB_DB?.trim()) {
      errors.push("Unset MONGODB_URI and MONGODB_DB when ZENITH_ENV=test.");
    }
  } else if (zenithEnv === "staging" || zenithEnv === "production") {
    if (!env.MONGODB_URI?.trim()) missing.push("MONGODB_URI");
    if (!env.MONGODB_DB?.trim()) missing.push("MONGODB_DB");
  }

  return { ok: missing.length === 0 && errors.length === 0, missing, errors, warnings };
}

function reportBackendValidation(result, envFilePath) {
  for (const warning of result.warnings) {
    console.warn(`[warn] ${warning}`);
  }
  if (result.ok) return true;

  console.error("Cannot start backend — required environment variables are missing or invalid:");
  if (result.missing.length > 0) {
    console.error(`  Missing: ${result.missing.join(", ")}`);
  }
  for (const err of result.errors) {
    console.error(`  Invalid: ${err}`);
  }
  if (envFilePath) {
    console.error(`Checked environment file: ${envFilePath}`);
  } else {
    console.error("Set them in your shell/system environment, or pass --env-file <path>.");
  }
  return false;
}

function resolveTargets(rawTarget, reverse = false) {
  const target = (rawTarget || "all").toLowerCase();
  if (target === "all") return reverse ? ["frontend", "backend"] : ["backend", "frontend"];
  if (target === "backend" || target === "frontend") return [target];
  throw new Error(`Unknown target "${rawTarget}". Use all, backend, or frontend.`);
}

function readState(service) {
  if (!existsSync(service.stateFile)) return null;
  try {
    return JSON.parse(readFileSync(service.stateFile, "utf8"));
  } catch {
    return null;
  }
}

function writeState(service, state) {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(service.stateFile, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

function removeState(service) {
  if (existsSync(service.stateFile)) {
    try {
      unlinkSync(service.stateFile);
    } catch {
      // Ignore cleanup race.
    }
  }
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function tailLines(filePath, count) {
  if (!existsSync(filePath)) return [];
  const text = readFileSync(filePath, "utf8");
  const lines = text.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines.slice(-count);
}

function sendSignal(pid, signal) {
  try {
    process.kill(pid, signal);
    return true;
  } catch (error) {
    if (error?.code === "ESRCH") return false;
    throw error;
  }
}

function forceKillTree(pid) {
  if (process.platform === "win32") {
    Bun.spawnSync(["taskkill", "/PID", String(pid), "/T", "/F"], {
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
    });
    return;
  }
  sendSignal(pid, "SIGKILL");
}

async function waitForExit(pid, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) return true;
    await Bun.sleep(150);
  }
  return !isPidAlive(pid);
}

async function startService(name, envFileInfo, expectEnv) {
  const service = services[name];
  mkdirSync(stateDir, { recursive: true });

  const existing = readState(service);
  if (existing && isPidAlive(existing.pid)) {
    console.log(`[${name}] already running (PID ${existing.pid}) -> ${existing.url}`);
    return true;
  }
  if (existing) {
    removeState(service);
  }

  const env = name === "backend" ? buildBackendEnv(envFileInfo.values) : buildFrontendEnv();
  if (name === "backend") {
    const check = validateBackendEnv(env, expectEnv);
    if (!reportBackendValidation(check, envFileInfo.path)) return false;
  }

  const startedAt = new Date().toISOString();
  const url = service.url(env);
  appendFileSync(service.logFile, `\n=== [zenith-service] starting ${name} at ${startedAt} ===\n`, "utf8");

  const logFd = openSync(service.logFile, "a");
  let child;
  try {
    child = Bun.spawn({
      cmd: [process.execPath, ...service.args],
      cwd: service.cwd,
      env,
      detached: true,
      stdin: "ignore",
      stdout: logFd,
      stderr: logFd,
      windowsHide: true,
    });
  } finally {
    closeSync(logFd);
  }

  child.unref();

  const state = {
    name,
    pid: child.pid,
    cwd: service.cwd,
    url,
    startedAt,
    logFile: service.logFile,
  };
  writeState(service, state);

  // Brief startup check so obvious crashes (bad config, port in use) fail immediately.
  await Bun.sleep(700);
  if (!isPidAlive(child.pid)) {
    removeState(service);
    console.error(`[${name}] failed to stay running. Last log lines:`);
    for (const line of tailLines(service.logFile, 20)) {
      console.error(`  ${line}`);
    }
    return false;
  }

  console.log(`[${name}] started (PID ${child.pid}) -> ${url}`);
  console.log(`[${name}] log: ${service.logFile}`);
  return true;
}

async function stopService(name) {
  const service = services[name];
  const existing = readState(service);
  if (!existing) {
    console.log(`[${name}] is not running.`);
    return true;
  }
  if (!isPidAlive(existing.pid)) {
    removeState(service);
    console.log(`[${name}] was not running (cleaned up stale state for PID ${existing.pid}).`);
    return true;
  }

  sendSignal(existing.pid, "SIGTERM");
  let exited = await waitForExit(existing.pid, 5000);
  if (!exited) {
    forceKillTree(existing.pid);
    exited = await waitForExit(existing.pid, 1500);
  }

  if (!exited) {
    console.error(`[${name}] failed to stop PID ${existing.pid}.`);
    return false;
  }

  removeState(service);
  console.log(`[${name}] stopped (PID ${existing.pid}).`);
  return true;
}

function showStatus() {
  for (const name of ["backend", "frontend"]) {
    const service = services[name];
    const existing = readState(service);
    if (!existing) {
      console.log(`[${name}] stopped`);
      continue;
    }
    if (!isPidAlive(existing.pid)) {
      removeState(service);
      console.log(`[${name}] stopped (cleaned up stale state for PID ${existing.pid})`);
      continue;
    }
    console.log(`[${name}] running (PID ${existing.pid}) -> ${existing.url}`);
    console.log(`  started: ${existing.startedAt}`);
    console.log(`  log:     ${existing.logFile}`);
  }
}

function showLogs(targets, lines) {
  for (const name of targets) {
    const service = services[name];
    console.log(`=== ${name} (${service.logFile}) ===`);
    const content = tailLines(service.logFile, lines);
    if (content.length === 0) {
      console.log("  (no log output yet)");
      continue;
    }
    for (const line of content) {
      console.log(line);
    }
  }
}

async function pumpStream(stream, prefix, target) {
  if (!stream) return;
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let remainder = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      remainder += decoder.decode(value, { stream: true });
      const parts = remainder.split(/\r?\n/);
      remainder = parts.pop() ?? "";
      for (const line of parts) {
        target.write(`[${prefix}] ${line}\n`);
      }
    }
    remainder += decoder.decode();
    if (remainder.length > 0) {
      target.write(`[${prefix}] ${remainder}\n`);
    }
  } catch {
    // Stream closed during shutdown.
  }
}

async function runQuickStart(targets, envFileInfo, expectEnv) {
  const includeBackend = targets.includes("backend");
  const includeFrontend = targets.includes("frontend");

  let backendEnv = null;
  if (includeBackend) {
    backendEnv = buildBackendEnv(envFileInfo.values);
    const check = validateBackendEnv(backendEnv, expectEnv);
    if (!reportBackendValidation(check, envFileInfo.path)) {
      process.exit(1);
    }
  }
  const frontendEnv = includeFrontend ? buildFrontendEnv() : null;

  console.log("Starting Zenith (quick-start)...");
  if (includeFrontend) {
    console.log(`  Frontend: ${services.frontend.url(frontendEnv)}`);
  }
  if (includeBackend) {
    console.log(`  Backend:  ${services.backend.url(backendEnv)}`);
  } else if (includeFrontend) {
    console.log("  Backend:  external (frontend proxies /api/* to http://127.0.0.1:4300)");
  }
  console.log(targets.length > 1 ? "Press Ctrl+C to stop both services.\n" : "Press Ctrl+C to stop.\n");

  const children = {};
  let shuttingDown = false;
  let exitCode = 0;

  async function shutdown(code) {
    if (shuttingDown) return;
    shuttingDown = true;
    exitCode = code;

    const entries = Object.entries(children);
    for (const [, proc] of entries) {
      if (proc.exitCode === null) {
        try {
          proc.kill("SIGTERM");
        } catch {
          // Ignore already exited.
        }
      }
    }

    const waiters = entries.map(([, proc]) => proc.exited.catch(() => {}));
    await Promise.race([Promise.all(waiters), Bun.sleep(4000)]);

    for (const [, proc] of entries) {
      if (proc.exitCode === null && isPidAlive(proc.pid)) {
        forceKillTree(proc.pid);
      }
    }
    process.exit(exitCode);
  }

  const handleInterrupt = () => {
    console.log("\nStopping Zenith...");
    void shutdown(0);
  };
  process.on("SIGINT", handleInterrupt);
  process.on("SIGTERM", handleInterrupt);

  const pumps = [];
  for (const name of targets) {
    const service = services[name];
    const env = name === "backend" ? backendEnv : frontendEnv;
    const proc = Bun.spawn({
      cmd: [process.execPath, ...service.args],
      cwd: service.cwd,
      env,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    children[name] = proc;
    pumps.push(pumpStream(proc.stdout, name, process.stdout));
    pumps.push(pumpStream(proc.stderr, name, process.stderr));

    proc.exited.then((code) => {
      if (shuttingDown) return;
      const suffix = targets.length > 1 ? " Stopping the other service..." : "";
      console.error(`\n[${name}] exited unexpectedly with code ${code ?? 1}.${suffix}`);
      void shutdown(code || 1);
    });
  }

  await Promise.all(pumps);
}

async function main() {
  const { help, positionals, envFile, expectEnv, lines } = parseArgs(process.argv.slice(2));
  const action = (positionals[0] || "").toLowerCase();

  if (help || !action) {
    printUsage();
    process.exit(help ? 0 : 1);
  }

  const envFileInfo = envFile ? parseEnvFile(envFile) : { path: null, values: {} };
  if (envFileInfo.path) {
    console.log(`Loaded backend environment variables from: ${envFileInfo.path}`);
  }

  if (action === "quick-start" || action === "dev") {
    const targets = resolveTargets(positionals[1], false);
    await runQuickStart(targets, envFileInfo, expectEnv);
    return;
  }

  if (action === "start") {
    const targets = resolveTargets(positionals[1], false);
    let ok = true;
    for (const name of targets) {
      const started = await startService(name, envFileInfo, expectEnv);
      if (!started) ok = false;
    }
    process.exit(ok ? 0 : 1);
  }

  if (action === "stop") {
    const targets = resolveTargets(positionals[1], true);
    let ok = true;
    for (const name of targets) {
      const stopped = await stopService(name);
      if (!stopped) ok = false;
    }
    process.exit(ok ? 0 : 1);
  }

  if (action === "restart") {
    const stopTargets = resolveTargets(positionals[1], true);
    const startTargets = resolveTargets(positionals[1], false);
    let ok = true;
    for (const name of stopTargets) {
      const stopped = await stopService(name);
      if (!stopped) ok = false;
    }
    if (!ok) process.exit(1);
    for (const name of startTargets) {
      const started = await startService(name, envFileInfo, expectEnv);
      if (!started) ok = false;
    }
    process.exit(ok ? 0 : 1);
  }

  if (action === "status") {
    showStatus();
    return;
  }

  if (action === "logs") {
    const targets = resolveTargets(positionals[1], false);
    showLogs(targets, lines);
    return;
  }

  throw new Error(`Unknown command "${action}". Run with --help for usage.`);
}

main().catch((error) => {
  console.error(error?.message || "Zenith runner failed.");
  process.exit(1);
});
