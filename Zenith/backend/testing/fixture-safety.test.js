import { expect, test } from "bun:test";
import { createFixtureRecords, readIntegrationConfig } from "./fixtures.js";
import { isDomainId, isSessionCurrent } from "../contracts/model.js";

const env = { ZENITH_RUN_DB_TESTS: "1", ZENITH_ENV: "test", ZENITH_TEST_MONGODB_URI: "mongodb://fixture.invalid", ZENITH_TEST_MONGODB_DB: "zenith_test_local" };

test("integration requires explicit test mode and a dedicated database without fallback", () => {
  expect(() => readIntegrationConfig({})).toThrow("unavailable");
  expect(() => readIntegrationConfig({ ...env, ZENITH_ENV: "staging" })).toThrow();
  expect(() => readIntegrationConfig({ ...env, ZENITH_TEST_MONGODB_DB: "zenith_production" })).toThrow();
  expect(() => readIntegrationConfig({ ...env, ZENITH_TEST_MONGODB_URI: "", MONGODB_URI: "mongodb://fixture.invalid" })).toThrow();
  expect(readIntegrationConfig(env)).toEqual({ uri: env.ZENITH_TEST_MONGODB_URI, name: env.ZENITH_TEST_MONGODB_DB });
  expect(readIntegrationConfig({ ...env, ZENITH_TEST_MONGODB_DB: "student123_zenith_test_b1" }).name)
    .toBe("student123_zenith_test_b1");
  for (const name of ["student123_zenith_staging", "student123_zenith_production", "student123_zenith_test_"]) {
    expect(() => readIntegrationConfig({ ...env, ZENITH_TEST_MONGODB_DB: name })).toThrow();
  }
  expect(() => readIntegrationConfig({ ...env, MONGODB_DB: "student123_zenith_staging" })).toThrow();
});

test("each fixture owns a distinct namespace with matching parents and scoped session", () => {
  const now = new Date();
  const first = createFixtureRecords(now);
  const second = createFixtureRecords(now);
  expect(first.fixtureRunId).not.toBe(second.fixtureRunId);
  for (const record of [first.universe, first.galaxy, first.system, first.session]) {
    expect(record._id.startsWith(first.fixtureRunId)).toBe(true);
    expect(isDomainId(record._id)).toBe(true);
    expect(record.fixtureRunId).toBe(first.fixtureRunId);
  }
  expect(first.system.galaxyId).toBe(first.galaxy._id);
  expect(first.universe.galaxies).toEqual([first.galaxy]);
  expect(first.universe.systems).toEqual([first.system]);
  expect(first.universe.sessions).toEqual([first.session]);
  expect(isSessionCurrent(first.session, first.universe, now)).toBe(true);
  expect(isSessionCurrent(first.session, second.universe, now)).toBe(false);
});
