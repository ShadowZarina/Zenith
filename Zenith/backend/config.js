export class ConfigurationError extends Error {
  constructor(field, requirement) {
    super(`Invalid ${field}: ${requirement}.`);
    this.name = "ConfigurationError";
  }
}

const environments = ["test", "staging", "production"];
// DCISM may prepend its account name to the database entered in the panel.
const testDatabasePattern = /^(?:[a-z][a-z0-9]*(?:_[a-z0-9]+)*_)?zenith_test_([a-z0-9]+(?:_[a-z0-9]+)*)$/;

export function isTestDatabaseName(name) {
  if (typeof name !== "string" || name.length > 63) return false;
  const match = testDatabasePattern.exec(name);
  return Boolean(match && match[1].length <= 40 && !/(?:^|_)(?:staging|production)$/.test(match[1]));
}

function required(env, field) {
  const value = env[field];
  if (typeof value !== "string" || !value.trim()) {
    throw new ConfigurationError(field, "a value is required");
  }
  return value.trim();
}

export function readTestDatabaseConfig(env) {
  if (env.ZENITH_ENV !== "test") {
    throw new ConfigurationError("ZENITH_ENV", "explicitly select test for an isolated database");
  }
  const uri = required(env, "ZENITH_TEST_MONGODB_URI");
  const name = required(env, "ZENITH_TEST_MONGODB_DB");
  if (!isTestDatabaseName(name)) {
    throw new ConfigurationError("ZENITH_TEST_MONGODB_DB", "use a dedicated [<account>_]zenith_test_<suffix> database");
  }
  if (env.MONGODB_URI?.trim() || env.MONGODB_DB?.trim()) {
    throw new ConfigurationError("MONGODB_URI / MONGODB_DB", "unset deployment credentials and database names in test mode");
  }
  validateMongoUri(uri, name, "ZENITH_TEST_MONGODB_URI");
  return { uri, name };
}

function validateMongoUri(uri, name, field) {
  if (!/^mongodb(?:\+srv)?:\/\/[^\s]+$/.test(uri)) {
    throw new ConfigurationError(field, "a MongoDB connection URI is required");
  }
  // The driver owns full URI parsing (including replica-set host lists).
  // Detect an explicitly different default database before constructing a client.
  const authority = uri.slice(uri.indexOf("://") + 3).split("?")[0];
  const slash = authority.indexOf("/");
  if (slash !== -1) {
    let defaultDatabase;
    try {
      defaultDatabase = decodeURIComponent(authority.slice(slash + 1));
    } catch {
      throw new ConfigurationError(field, "the default database is malformed");
    }
    if (defaultDatabase && defaultDatabase !== name) {
      throw new ConfigurationError(field, "the URI default database must match the explicitly configured database");
    }
  }
}

function readDeploymentDatabaseConfig(env, environment) {
  const uri = required(env, "MONGODB_URI");
  const name = required(env, "MONGODB_DB");
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(name) || !name.endsWith(`_${environment}`) || name.includes("zenith_test_")) {
    throw new ConfigurationError("MONGODB_DB", `use a dedicated database ending in _${environment}`);
  }
  validateMongoUri(uri, name, "MONGODB_URI");
  return { uri, name };
}

function readOrigins(env, environment) {
  const origins = required(env, "ZENITH_ALLOWED_ORIGINS").split(",").map((origin) => origin.trim());
  for (const origin of origins) {
    try {
      const url = new URL(origin);
      const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
      const secure = url.protocol === "https:";
      const localHttp = environment !== "production" && loopback && url.protocol === "http:";
      if (url.origin !== origin || (!secure && !localHttp)) throw new Error();
    } catch {
      throw new ConfigurationError("ZENITH_ALLOWED_ORIGINS", "list exact HTTPS origins or permitted loopback HTTP origins");
    }
  }
  return [...new Set(origins)];
}

function readStaticDir(env) {
  const value = env.ZENITH_STATIC_DIR;
  if (value === undefined) return null;
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) {
    throw new ConfigurationError("ZENITH_STATIC_DIR", "provide a valid directory path or leave it unset");
  }
  return value.trim();
}

export function readConfig(env = process.env) {
  const environment = required(env, "ZENITH_ENV");
  if (!environments.includes(environment)) {
    throw new ConfigurationError("ZENITH_ENV", "choose test, staging or production");
  }
  const portText = required(env, "ZENITH_PORT");
  const port = Number(portText);
  if (!/^\d+$/.test(portText) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigurationError("ZENITH_PORT", "choose an integer from 1 to 65535");
  }
  const hostname = env.ZENITH_HOST?.trim() || "127.0.0.1";
  if (!/^[a-zA-Z0-9.:-]+$/.test(hostname)) {
    throw new ConfigurationError("ZENITH_HOST", "use a bind address or hostname");
  }
  const database = environment === "test"
    ? readTestDatabaseConfig(env)
    : readDeploymentDatabaseConfig(env, environment);
  return {
    environment,
    hostname,
    port,
    allowedOrigins: readOrigins(env, environment),
    database,
    staticDir: readStaticDir(env),
  };
}
