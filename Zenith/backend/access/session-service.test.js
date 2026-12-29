import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { SESSION_TTL_MS, limits, findCurrentSession } from "../contracts/model.js";
import { assertUniverseAggregate } from "../db/universes.js";
import { createFixtureRecords } from "../testing/fixtures.js";
import { issueSession, readSessionVerifier, sessionCookie, sessionVerifier } from "./session-service.js";

const now = new Date("2026-12-28T00:00:00Z");
const token = "X".repeat(43);
const request = (headers) => new Request("http://127.0.0.1/api/sessions", { headers });

test("issuance stores an independent verifier and fixed role version for exactly seven days", () => {
  const { universe } = createFixtureRecords(now);
  universe.credentials.viewer.version = 4;
  const first = issueSession(universe, "viewer", now);
  const second = issueSession(first.candidate, "owner", now);
  expect(first.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(second.token).not.toBe(first.token);
  expect(JSON.stringify(second.candidate)).not.toContain(first.token);
  expect(JSON.stringify(second.candidate)).not.toContain(second.token);
  expect(universe.sessions).toHaveLength(1);
  const verifier = createHash("sha256").update("session:" + first.token).digest("hex");
  const grant = findCurrentSession(second.candidate, verifier, now);
  expect(grant).toMatchObject({
    role: "viewer", universeId: universe._id, credentialVersion: 4, createdAt: now,
    expiresAt: new Date(now.getTime() + SESSION_TTL_MS), revokedAt: null,
  });
  expect(findCurrentSession(second.candidate, verifier, grant.expiresAt)).toBeNull();
  expect(findCurrentSession(second.candidate, sessionVerifier(second.token), now).role).toBe("owner");
});

test("issuance prunes stale grants, preserves the reserved owner slot and logs safe cap rejections", () => {
  const { universe, session } = createFixtureRecords(now);
  const viewers = Array.from({ length: limits.viewerSessions }, (_, index) => ({
    ...session, role: "viewer", _id: "viewer-" + index, tokenVerifier: String(index).padStart(64, "0"),
  }));
  universe.sessions = [...viewers, { ...session, expiresAt: now }];
  const { candidate } = issueSession(universe, "owner", now);
  expect(candidate.sessions).toHaveLength(limits.sessions);
  expect(candidate.sessions).not.toContain(session);
  expect(() => assertUniverseAggregate(candidate)).not.toThrow();

  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (line) => warnings.push(line);
  const captureError = (fn) => {
    try {
      fn();
    } catch (error) {
      return error;
    }
    throw new Error("Expected session cap rejection.");
  };
  try {
    expect(captureError(() => issueSession({ ...universe, sessions: viewers }, "viewer", now))).toMatchObject({
      code: "UNIVERSE_LIMIT",
      details: { field: "viewerSessions", limit: limits.viewerSessions, reason: "viewer_limit_reached" },
    });
    expect(captureError(() => issueSession(candidate, "owner", now))).toMatchObject({
      code: "UNIVERSE_LIMIT",
      details: { field: "sessions", limit: limits.sessions, reason: "session_limit_reached" },
    });
  } finally {
    console.warn = originalWarn;
  }

  expect(warnings).toHaveLength(2);
  expect(JSON.parse(warnings[0])).toEqual({
    event: "session.limit_rejected",
    universeId: universe._id,
    role: "viewer",
    field: "viewerSessions",
    activeCount: limits.viewerSessions,
    limit: limits.viewerSessions,
    prunedCount: 0,
  });
  expect(JSON.parse(warnings[1])).toEqual({
    event: "session.limit_rejected",
    universeId: universe._id,
    role: "owner",
    field: "sessions",
    activeCount: limits.sessions,
    limit: limits.sessions,
    prunedCount: 0,
  });
  for (const line of warnings) {
    expect(line).not.toContain(universe.roomCode);
    expect(line).not.toContain(session.tokenVerifier);
    expect(line).not.toContain(universe.credentials.owner.verifier);
  }
});

test("inactive rooms, revoked keys and unsupported roles cannot issue sessions", () => {
  const { universe } = createFixtureRecords(now);
  expect(() => issueSession(universe, "editor", now)).toThrow("Valid access is required.");
  universe.credentials.viewer.verifier = null;
  expect(() => issueSession(universe, "viewer", now)).toThrow("Valid access is required.");
  const publicUniverse = { ...universe, viewerAccess: "public" };
  const issued = issueSession(publicUniverse, "viewer", now);
  expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(findCurrentSession(issued.candidate, sessionVerifier(issued.token), now).role).toBe("viewer");
  expect(() => issueSession({ ...universe, viewerAccess: "off" }, "viewer", now)).toThrow("Valid access is required.");
  universe.state = "deleting";
  expect(() => issueSession(universe, "owner", now)).toThrow("Valid access is required.");
});

test("only one valid named cookie supplies a verifier", () => {
  expect(readSessionVerifier(request({ Cookie: "other=a; zenith_session=" + token }))).toBe(sessionVerifier(token));
  for (const cookie of ["", "other=" + token, "zenith_session=invalid", "zenith_session=" + token + "=",
    "zenith_session=" + token + "; zenith_session=" + token]) {
    expect(readSessionVerifier(request({ Cookie: cookie }))).toBeNull();
  }
});

test("issuance and clearing share host-only cookie attributes and respect the browser origin", () => {
  for (const [origin, secure] of [["https://zenith.example", "; Secure"], ["http://localhost:3000", ""]]) {
    const incoming = request({ Origin: origin });
    const attributes = "; Path=/api; HttpOnly; SameSite=Strict; Max-Age=";
    expect(sessionCookie(incoming, token)).toBe("zenith_session=" + token + attributes + "604800" + secure);
    expect(sessionCookie(incoming)).toBe("zenith_session=" + attributes + "0" + secure);
  }
  expect(sessionCookie(request({}), token)).toEndWith("; Secure");
});
