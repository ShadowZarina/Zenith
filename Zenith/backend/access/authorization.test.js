import { expect, test } from "bun:test";
import { createFixtureRecords } from "../testing/fixtures.js";
import { requireSession } from "./authorization.js";
import { METADATA_ONLY_PROJECTION } from "./session-repository.js";
import { issueSession, sessionVerifier } from "./session-service.js";

const now = new Date("2026-12-28T00:00:00Z");

function fixture(role = "owner") {
  const { universe } = createFixtureRecords(now);
  const { candidate, token } = issueSession(universe, role, now);
  const request = new Request("https://zenith.example/api/sessions/current", {
    headers: { Cookie: "zenith_session=" + token },
  });
  const queries = [];
  const optionsSeen = [];
  const database = { collection(name) {
    expect(name).toBe("universes");
    return {
      async findOne(filter, options) {
        queries.push(filter);
        optionsSeen.push(options);
        return candidate;
      },
    };
  } };
  return { database, request, queries, optionsSeen, candidate, token };
}

test("authorization queries only the active schema and explicitly covers the partial index", async () => {
  const { database, request, queries, optionsSeen, candidate, token } = fixture();
  const access = await requireSession(database, request, { owner: true, universeId: candidate._id, now });
  expect(access.session.role).toBe("owner");
  expect(queries).toEqual([{
    schemaVersion: 2, state: "active",
    "sessions.tokenVerifier": { $eq: sessionVerifier(token), $exists: true },
  }]);
  expect(optionsSeen).toEqual([undefined]);
  expect(JSON.stringify(queries)).not.toContain(token);
});

test("authorization forwards an explicit projection option when requested", async () => {
  const { database, request, optionsSeen, candidate } = fixture();
  await requireSession(database, request, {
    universeId: candidate._id, now, projection: METADATA_ONLY_PROJECTION,
  });
  expect(optionsSeen).toEqual([{ projection: METADATA_ONLY_PROJECTION }]);
});

test("unrelated targets return 404 and viewer writes return 403", async () => {
  const { database, request, candidate } = fixture("viewer");
  await expect(requireSession(database, request, { now, universeId: "other", owner: true }))
    .rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(requireSession(database, request, { now, universeId: candidate._id, owner: true }))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
});

test("expired, revoked, rotated and inactive grants fail before pruning", async () => {
  for (const invalidate of [
    (universe) => { universe.sessions.at(-1).expiresAt = now; },
    (universe) => { universe.sessions.at(-1).revokedAt = now; },
    (universe) => { universe.credentials.viewer.version++; },
    (universe) => { universe.credentials.viewer.verifier = null; },
    (universe) => { universe.viewerAccess = "off"; },
    (universe) => { universe.state = "deleting"; },
    (universe) => { universe.sessions.at(-1).universeId = "other"; },
  ]) {
    const { database, request, candidate } = fixture("viewer");
    invalidate(candidate);
    await expect(requireSession(database, request, { now })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  }
  const pub = fixture("viewer");
  pub.candidate.viewerAccess = "public";
  pub.candidate.credentials.viewer.verifier = null;
  expect((await requireSession(pub.database, pub.request, { now })).session.role).toBe("viewer");
});

test("an invalid cookie does not reach the database and storage errors are sanitized", async () => {
  const { database, request, queries } = fixture();
  await expect(requireSession(database, new Request(request.url))).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  expect(queries).toHaveLength(0);
  await expect(requireSession({ collection() { throw new Error("private"); } }, request))
    .rejects.toMatchObject({ code: "DATABASE_UNAVAILABLE" });
});
