import { describe, expect, test } from "bun:test";
import { ConfigurationError, isTestDatabaseName, readConfig, readTestDatabaseConfig } from "./config.js";

const staging = {
  ZENITH_ENV: "staging", ZENITH_PORT: "4300",
  ZENITH_ALLOWED_ORIGINS: "https://example.invalid,http://127.0.0.1:3000",
  MONGODB_URI: "mongodb://fixture.invalid/zenith_staging",
  MONGODB_DB: "zenith_staging",
};

describe("backend configuration", () => {
  test("reads explicit configuration and defaults to loopback", () => {
    const config = readConfig(staging);
    expect(config.port).toBe(4300);
    expect(config.hostname).toBe("127.0.0.1");
    expect(config.allowedOrigins).toEqual(["https://example.invalid", "http://127.0.0.1:3000"]);
    expect(config.database.name).toBe("zenith_staging");
    expect(config.staticDir).toBeNull();
  });

  test("reads optional ZENITH_STATIC_DIR and rejects blank or NUL values", () => {
    expect(readConfig({ ...staging, ZENITH_STATIC_DIR: "  /srv/zenith/dist  " }).staticDir).toBe("/srv/zenith/dist");
    expect(() => readConfig({ ...staging, ZENITH_STATIC_DIR: "" })).toThrow(ConfigurationError);
    expect(() => readConfig({ ...staging, ZENITH_STATIC_DIR: "   " })).toThrow(ConfigurationError);
    expect(() => readConfig({ ...staging, ZENITH_STATIC_DIR: "/srv/dist\0" })).toThrow(ConfigurationError);
  });

  test.each([{}, { ...staging, ZENITH_PORT: "0" }, { ...staging, ZENITH_ENV: "dev" },
    { ...staging, MONGODB_DB: "zenith_production" }, { ...staging, MONGODB_DB: "zenith_test_staging" },
    { ...staging, ZENITH_ALLOWED_ORIGINS: "*" }, { ...staging, ZENITH_ALLOWED_ORIGINS: "https://example.invalid/path" },
    { ...staging, ZENITH_ALLOWED_ORIGINS: "http://example.invalid" }])("rejects incomplete or invalid settings", (env) => {
    expect(() => readConfig(env)).toThrow(ConfigurationError);
  });

  test("requires HTTPS frontend origins in production", () => {
    expect(() => readConfig({ ...staging, ZENITH_ENV: "production", MONGODB_DB: "zenith_production", MONGODB_URI: "mongodb://fixture.invalid/zenith_production" })).toThrow(ConfigurationError);
  });

  test("does not echo malformed credentials", () => {
    try {
      readConfig({ ...staging, MONGODB_URI: "private-credential" });
      throw new Error("Configuration should have failed");
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigurationError);
      expect(error.message).not.toContain("private-credential");
    }
  });

  test("isolated test configuration has no normal-URI fallback", () => {
    expect(() => readConfig({ ...staging, ZENITH_ENV: "test" })).toThrow(ConfigurationError);
    const env = { ZENITH_ENV: "test", ZENITH_TEST_MONGODB_URI: "mongodb://fixture.invalid", ZENITH_TEST_MONGODB_DB: "zenith_test_local" };
    expect(readTestDatabaseConfig(env).name).toBe("zenith_test_local");
    expect(() => readTestDatabaseConfig({ ...env, ZENITH_TEST_MONGODB_DB: "zenith_staging" })).toThrow(ConfigurationError);
    expect(() => readTestDatabaseConfig({ ...env, MONGODB_URI: env.ZENITH_TEST_MONGODB_URI })).toThrow(ConfigurationError);
    expect(() => readTestDatabaseConfig({ ...env, ZENITH_TEST_MONGODB_URI: "mongodb://fixture.invalid/zenith_staging" })).toThrow(ConfigurationError);
    expect(() => readTestDatabaseConfig({ ...env, ZENITH_ENV: "production" })).toThrow(ConfigurationError);
  });

  test.each(["zenith_test_local", "student123_zenith_test_b1", "student_name_zenith_test_b1"]) (
    "accepts dedicated test database %s", (name) => {
      expect(isTestDatabaseName(name)).toBe(true);
      expect(readTestDatabaseConfig({
        ZENITH_ENV: "test", ZENITH_TEST_MONGODB_DB: name,
        ZENITH_TEST_MONGODB_URI: `mongodb://fixture.invalid/${name}`,
      }).name).toBe(name);
    },
  );

  test.each([
    "zenith_staging", "student123_zenith_staging", "student123_zenith_production",
    "student123_zenith_test_b1_staging", "student123_zenith_test_b1_production",
    "student123_zenith_test_", "_zenith_test_b1", "student123__zenith_test_b1",
    "Student123_zenith_test_b1", "student123_zenith_test_b1/other", "zenith_test__b1",
    `a${"b".repeat(50)}_zenith_test_b1`, `zenith_test_${"a".repeat(41)}`,
  ])("rejects non-isolated or malformed database %s", (name) => {
    expect(isTestDatabaseName(name)).toBe(false);
    expect(() => readTestDatabaseConfig({
      ZENITH_ENV: "test", ZENITH_TEST_MONGODB_DB: name,
      ZENITH_TEST_MONGODB_URI: "mongodb://fixture.invalid",
    })).toThrow(ConfigurationError);
  });

  test("deployment rejects test names even when they end in a deployment suffix", () => {
    expect(() => readConfig({
      ...staging, MONGODB_DB: "student123_zenith_test_b1_staging",
      MONGODB_URI: "mongodb://fixture.invalid/student123_zenith_test_b1_staging",
    })).toThrow(ConfigurationError);
  });
});
