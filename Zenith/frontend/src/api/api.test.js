import { describe, expect, test } from "bun:test";
import {
  ACCESS_KEY_LENGTH,
  ApiClientError,
  LIMITS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  STAR_COLORS,
  buildSavePayload,
  checkApiHealth,
  createSeedUniverseRecord,
  estimateUniverseMetrics,
  extractRoomCodeFromText,
  formatRoomCode,
  isValidAccessKey,
  isValidRoomCode,
  normalizeRoomCode,
  stripRoomCodeMask,
} from "./index.js";
import { createMockBackend } from "./mock-store.js";

describe("room code and access key helpers", () => {
  test("normalizes strictly, masks/extracts for UI inputs, and validates 6-char room codes", () => {
    expect(ROOM_CODE_ALPHABET).toBe("ABCDEFGHJKLMNPQRSTUVWXYZ23456789");
    expect(ROOM_CODE_ALPHABET).toHaveLength(32);
    expect(ROOM_CODE_LENGTH).toBe(6);
    expect(ACCESS_KEY_LENGTH).toBe(22);

    expect(normalizeRoomCode("  k4m9pt  ")).toBe("K4M9PT");
    expect(normalizeRoomCode("K4M-9PT")).toBe("");
    expect(normalizeRoomCode("k4m! 9pt")).toBe("");
    expect(normalizeRoomCode("K4M0PT")).toBe("");
    expect(normalizeRoomCode("K4MOPT")).toBe("");
    expect(normalizeRoomCode("K4M1PT")).toBe("");
    expect(normalizeRoomCode("K4MIPT")).toBe("");

    expect(stripRoomCodeMask("k4m! 0O1I-9pt")).toBe("K4M9PT");
    expect(extractRoomCodeFromText("Room code: K4M-9PT")).toBe("K4M9PT");
    expect(extractRoomCodeFromText("Room code: k4m9pt")).toBe("K4M9PT");
    expect(extractRoomCodeFromText("Universe: Test\nRoom code: K4M-9PT\nOwner key: abc")).toBe("K4M9PT");
    expect(extractRoomCodeFromText("Join using k4m 9pt.")).toBe("K4M9PT");
    expect(extractRoomCodeFromText("0O1I k4m-9pt")).toBe("K4M9PT");
    expect(extractRoomCodeFromText("Please enter K4M-9PT")).toBe("K4M9PT");
    expect(extractRoomCodeFromText("Secret backup: K4M-9PT")).toBe("K4M9PT");
    expect(extractRoomCodeFromText("Room code:\nBackup key: K4M-9PT")).toBe("K4M9PT");
    expect(extractRoomCodeFromText("Owner key: AbCdEf-GhJkLmNpQrStUv")).toBe("");
    expect(extractRoomCodeFromText("Room code: ABCDEF")).toBe("ABCDEF");
    expect(extractRoomCodeFromText("New key K4M9PT")).toBe("K4M9PT");
    expect(extractRoomCodeFromText("k4m-9pt")).toBe("K4M9PT");

    expect(formatRoomCode("k4m9pt")).toBe("K4M-9PT");
    expect(formatRoomCode("k4m9")).toBe("K4M-9");
    expect(formatRoomCode("k4m0o1i9pt")).toBe("K4M-9PT");

    expect(isValidRoomCode("K4M9PT")).toBe(true);
    expect(isValidRoomCode("  k4m9pt  ")).toBe(true);
    expect(isValidRoomCode("K4M-9PT")).toBe(false);
    expect(isValidRoomCode("k4m 9pt")).toBe(false);
    expect(isValidRoomCode("K4M0PT")).toBe(false);
    expect(isValidRoomCode("K4MOPT")).toBe(false);
    expect(isValidRoomCode("K4M1PT")).toBe(false);
    expect(isValidRoomCode("K4MIPT")).toBe(false);
    expect(isValidRoomCode("K4M9PTX")).toBe(false);
  });

  test("validates 22-character base64url access keys strictly", () => {
    expect(isValidAccessKey("owner_mock_key_0000001")).toBe(true);
    expect(isValidAccessKey("AbCdEf0123_-AbCdEf0123")).toBe(true);
    expect(isValidAccessKey("a".repeat(21))).toBe(false);
    expect(isValidAccessKey("a".repeat(23))).toBe(false);
    expect(isValidAccessKey("a".repeat(43))).toBe(false);
    expect(isValidAccessKey("bad+char/in=key0000000")).toBe(false);
    expect(isValidAccessKey(null)).toBe(false);
    expect(isValidAccessKey(12345)).toBe(false);
  });
});

describe("canonical save payload & metrics", () => {
  test("buildSavePayload preserves valid star.color or system.starColors and strips transient/invalid fields", () => {
    const payload = buildSavePayload({
      id: "sys-1",
      galaxyId: "gal-1",
      starColors: {
        s1: "rose",
        s2: "gold",
        s3: "invalid-fallback",
        s4: "sky",
      },
      stars: [
        {
          id: "s1",
          name: "  North Star  ",
          galaxyId: "gal-1",
          systemId: "sys-1",
          position: { x: 10, y: 20 },
          color: "iris",
          selected: true,
          measured: { width: 52, height: 52 },
          description: "Notes  ",
          tags: [" core ", "core", "alpha"],
        },
        {
          id: "s2",
          name: "Fallback Color Star",
          galaxyId: "gal-1",
          systemId: "sys-1",
          position: { x: 30, y: 40 },
        },
        {
          id: "s3",
          name: "Omitted Color Star",
          galaxyId: "gal-1",
          systemId: "sys-1",
          position: { x: 50, y: 60 },
        },
        {
          id: "s4",
          name: "Explicit Invalid Color Star",
          galaxyId: "gal-1",
          systemId: "sys-1",
          position: { x: 70, y: 80 },
          color: "neon",
        },
      ],
      connections: [
        {
          id: "e1",
          source: "s1",
          target: "s2",
          label: "   ",
          tags: [" link ", ""],
          selected: true,
        },
      ],
    }, 3);

    expect(payload.expectedRevision).toBe(3);
    expect(payload.stars[0]).toEqual({
      id: "s1",
      name: "North Star",
      galaxyId: "gal-1",
      systemId: "sys-1",
      position: { x: 10, y: 20 },
      color: "iris",
      description: "Notes  ",
      tags: ["core", "alpha"],
    });
    expect("selected" in payload.stars[0]).toBe(false);
    expect("measured" in payload.stars[0]).toBe(false);

    // Falls back to system.starColors when star.color is undefined.
    expect(payload.stars[1].color).toBe("gold");

    // Omits color when fallback or explicit color is unset/invalid.
    expect("color" in payload.stars[2]).toBe(false);
    expect("color" in payload.stars[3]).toBe(false);

    expect(payload.connections[0]).toEqual({
      id: "e1",
      source: "s1",
      target: "s2",
      tags: ["link"],
    });
    expect("label" in payload.connections[0]).toBe(false);
    expect("selected" in payload.connections[0]).toBe(false);
  });

  test("estimateUniverseMetrics measures seed counts, persisted star.color overhead, and budgets accurately", () => {
    const seed = createSeedUniverseRecord();
    const metrics = estimateUniverseMetrics(seed, "sys-curricular");
    expect(metrics.counts.galaxies).toBe(3);
    expect(metrics.counts.systems).toBe(5);
    expect(metrics.counts.activeStars).toBe(6);
    expect(metrics.counts.activeConnections).toBe(4);
    expect(metrics.counts.totalStars).toBe(11);
    expect(metrics.counts.totalConnections).toBe(6);
    expect(metrics.counts.grants).toBe(2);
    expect(metrics.counts.viewers).toBe(1);
    expect(metrics.sizes.contentBytes).toBeGreaterThan(0);
    expect(metrics.sizes.contentBytes).toBeLessThan(LIMITS.MAX_BSON_CONTENT_BYTES);
    expect(metrics.sizes.metaBytes).toBeGreaterThan(0);
    expect(metrics.sizes.metaBytes).toBeLessThan(LIMITS.MAX_BSON_META_BYTES);
    expect(metrics.sizes.activeSystemJsonBytes).toBeGreaterThan(0);
    expect(metrics.sizes.activeSystemJsonBytes).toBeLessThan(LIMITS.MAX_GRAPH_SAVE_BYTES);

    const colorlessGraphs = Object.fromEntries(
      Object.entries(seed.graphs).map(([sysId, graph]) => [
        sysId,
        {
          ...graph,
          stars: graph.stars.map(({ color: _omitted, ...rest }) => rest),
        },
      ]),
    );
    const colorlessMetrics = estimateUniverseMetrics(
      { ...seed, graphs: colorlessGraphs, starColors: undefined },
      "sys-curricular",
    );
    expect(metrics.sizes.contentBytes).toBeGreaterThan(colorlessMetrics.sizes.contentBytes);
    expect(metrics.sizes.activeSystemJsonBytes).toBeGreaterThan(colorlessMetrics.sizes.activeSystemJsonBytes);

    // Passing starColors map with colorless graphs produces the exact same persisted size estimate.
    const mapBackedMetrics = estimateUniverseMetrics(
      { ...seed, graphs: colorlessGraphs, starColors: seed.starColors },
      "sys-curricular",
    );
    expect(mapBackedMetrics.sizes.contentBytes).toBe(metrics.sizes.contentBytes);
    expect(mapBackedMetrics.sizes.activeSystemJsonBytes).toBe(metrics.sizes.activeSystemJsonBytes);
  });
});

describe("health checks", () => {
  test("handles 200 ready, 503 degraded, 502 unreachable, and simulated modes", async () => {
    const ready = await checkApiHealth({
      fetchImpl: async () => Response.json({ data: { status: "ready" } }, { status: 200 }),
    });
    expect(ready).toMatchObject({ status: "ready", source: "live", httpStatus: 200 });

    const degraded = await checkApiHealth({
      fetchImpl: async () => Response.json({
        error: { code: "DATABASE_UNAVAILABLE", message: "Ping failed." },
      }, { status: 503 }),
    });
    expect(degraded).toMatchObject({
      status: "degraded",
      source: "live",
      httpStatus: 503,
      code: "DATABASE_UNAVAILABLE",
    });

    const unreachable = await checkApiHealth({
      fetchImpl: async () => Response.json({
        error: { code: "API_UNAVAILABLE", message: "The staging API is unreachable. Check the SSH tunnel." },
      }, { status: 502 }),
    });
    expect(unreachable).toMatchObject({
      status: "unreachable",
      source: "live",
      httpStatus: 502,
      code: "API_UNAVAILABLE",
    });

    const simDegraded = await checkApiHealth({ labConfig: { healthMode: "degraded" } });
    expect(simDegraded).toMatchObject({
      status: "degraded",
      source: "simulated",
      httpStatus: 503,
      code: "DATABASE_UNAVAILABLE",
    });

    const simReady = await checkApiHealth({ labConfig: { healthMode: "simulated", simulatedLatencyMs: 0 } });
    expect(simReady).toMatchObject({ status: "ready", source: "simulated", httpStatus: 200, latencyMs: 0 });
  });
});

describe("mock backend contracts", () => {
  test("createUniverse enforces creationAttemptId uniqueness and returns one-time keys", async () => {
    const mock = createMockBackend();
    const attemptId = "11111111-1111-4111-8111-111111111111";
    const created = await mock.createUniverse({
      creationAttemptId: attemptId,
      name: "Lab Universe",
      recovery: { kind: "code" },
    });
    expect(isValidRoomCode(created.universe.roomCode)).toBe(true);
    expect(created.universe.viewerAccess).toBe("key");
    expect(isValidAccessKey(created.credentials.ownerKey)).toBe(true);
    expect(isValidAccessKey(created.credentials.viewerKey)).toBe(true);
    expect(created.credentials.recovery.kind).toBe("code");

    await expect(mock.createUniverse({
      creationAttemptId: attemptId,
      name: "Duplicate Attempt",
      recovery: { kind: "code" },
    })).rejects.toMatchObject({ status: 409, code: "CONFLICT" });
  });

  test("joinSession accepts sample credentials and rejects mismatches uniformly", async () => {
    const mock = createMockBackend();
    const raw = mock.getRawHierarchy();
    expect(isValidRoomCode(raw.sampleCredentials.roomCode)).toBe(true);
    expect(isValidAccessKey(raw.sampleCredentials.ownerKey)).toBe(true);
    expect(isValidAccessKey(raw.sampleCredentials.viewerKey)).toBe(true);
    const joined = await mock.joinSession({
      roomCode: raw.sampleCredentials.roomCode,
      role: "viewer",
      key: raw.sampleCredentials.viewerKey,
    });
    expect(joined.role).toBe("viewer");
    expect(joined.permissions).toEqual({ canEdit: false, canManageAccess: false });

    await expect(mock.joinSession({
      roomCode: raw.sampleCredentials.roomCode,
      role: "owner",
      key: raw.sampleCredentials.viewerKey,
    })).rejects.toMatchObject({ status: 401, code: "UNAUTHORIZED" });

    await expect(mock.joinSession({
      roomCode: "ZZZZZZ",
      role: "owner",
      key: "wrong",
    })).rejects.toMatchObject({ status: 401, code: "UNAUTHORIZED" });
  });

  test("supports public viewer access creation, join, rotate, revoke, and public toggle", async () => {
    const mock = createMockBackend();
    const created = await mock.createUniverse({
      creationAttemptId: "44444444-4444-4444-8444-444444444444",
      name: "Public Universe",
      recovery: { kind: "code" },
      viewerAccess: "public",
    });
    expect(created.universe.viewerAccess).toBe("public");
    expect(created.credentials.viewerKey).toBeNull();
    const roomCode = created.universe.roomCode;

    // Public viewer joins without a key; providing a key is rejected.
    const publicJoin = await mock.joinSession({ roomCode, role: "viewer" });
    expect(publicJoin.role).toBe("viewer");
    expect(publicJoin.universe.viewerAccess).toBe("public");
    await expect(mock.joinSession({ roomCode, role: "viewer", key: "unexpected-key" })).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHORIZED",
    });
    await expect(mock.joinSession({ roomCode, role: "viewer", key: 12345 })).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHORIZED",
    });

    // Switch back to owner before managing viewer access.
    await mock.joinSession({ roomCode, role: "owner", key: created.credentials.ownerKey });

    // Rotating from public enables key-protected viewer access.
    const rotated = await mock.rotateViewerKey({ universeId: created.universe.id, action: "rotate" });
    expect(rotated.viewerAccess).toBe("key");
    expect(rotated.action).toBe("rotate");
    expect(isValidAccessKey(rotated.viewerKey)).toBe(true);
    await expect(mock.joinSession({ roomCode, role: "viewer", key: "" })).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHORIZED",
    });
    const keyedJoin = await mock.joinSession({ roomCode, role: "viewer", key: rotated.viewerKey });
    expect(keyedJoin.role).toBe("viewer");

    // Revoking disables viewer access.
    await mock.joinSession({ roomCode, role: "owner", key: created.credentials.ownerKey });
    const revoked = await mock.rotateViewerKey({ universeId: created.universe.id, action: "revoke" });
    expect(revoked).toEqual({ role: "viewer", action: "revoke", viewerAccess: "off" });
    await expect(mock.joinSession({ roomCode, role: "viewer", key: rotated.viewerKey })).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHORIZED",
    });
    await expect(mock.joinSession({ roomCode, role: "viewer" })).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHORIZED",
    });

    // Switching back to public allows keyless joins again.
    const madePublic = await mock.rotateViewerKey({ universeId: created.universe.id, action: "public" });
    expect(madePublic).toEqual({ role: "viewer", action: "public", viewerAccess: "public" });
    const reopened = await mock.joinSession({ roomCode, role: "viewer", key: "" });
    expect(reopened.role).toBe("viewer");
  });

  test("saveSystemGraph validates strict schema, persists optional star.color, increments revision, and simulates conflicts/limits/lost", async () => {
    let labConfig = { backendState: "ready", role: "owner" };
    const mock = createMockBackend({ getLabConfig: () => labConfig });
    const snapshot = await mock.getSystemSnapshot("sys-curricular");
    expect(snapshot.graph.stars[0].color).toBe("iris");
    expect(snapshot.graph.stars[1].color).toBe("sky");
    const payload = buildSavePayload(snapshot.graph, snapshot.revision);

    // Rejects unknown transient fields like `selected`.
    await expect(mock.saveSystemGraph({
      systemId: "sys-curricular",
      expectedRevision: snapshot.revision,
      stars: [{ ...payload.stars[0], selected: true }],
      connections: [],
    })).rejects.toMatchObject({
      status: 400,
      code: "INVALID_GRAPH",
      details: { field: "stars[0].selected" },
    });

    // Rejects invalid `star.color` values with field path `stars[i].color`.
    for (const invalidColor of ["", "violet", "IRIS", null, 123]) {
      await expect(mock.saveSystemGraph({
        systemId: "sys-curricular",
        expectedRevision: snapshot.revision,
        stars: [{ ...payload.stars[0], color: invalidColor }],
        connections: [],
      })).rejects.toMatchObject({
        status: 400,
        code: "INVALID_GRAPH",
        details: { field: "stars[0].color" },
      });
    }

    // Persists all valid STAR_COLORS and allows omitted `color` for backwards compatibility.
    const mixedStars = payload.stars.map((s, idx) => {
      if (idx < STAR_COLORS.length) {
        return { ...s, color: STAR_COLORS[idx] };
      }
      const { color: _omitted, ...legacyStar } = s;
      return legacyStar;
    });
    const saved = await mock.saveSystemGraph({
      systemId: "sys-curricular",
      expectedRevision: payload.expectedRevision,
      stars: mixedStars,
      connections: payload.connections,
    });
    expect(saved.revision).toBe(snapshot.revision + 1);
    expect(saved.graph.stars.slice(0, STAR_COLORS.length).map((s) => s.color)).toEqual([...STAR_COLORS]);
    expect("color" in saved.graph.stars[STAR_COLORS.length]).toBe(false);

    const fetchedAfterSave = await mock.getSystemSnapshot("sys-curricular");
    expect(fetchedAfterSave.graph.stars.slice(0, STAR_COLORS.length).map((s) => s.color)).toEqual([...STAR_COLORS]);
    expect("color" in fetchedAfterSave.graph.stars[STAR_COLORS.length]).toBe(false);

    // Stale expectedRevision produces 409 REVISION_CONFLICT with currentRevision.
    await expect(mock.saveSystemGraph({
      systemId: "sys-curricular",
      ...payload,
    })).rejects.toMatchObject({
      status: 409,
      code: "REVISION_CONFLICT",
      details: { currentRevision: saved.revision },
    });

    // Simulated 409 UNIVERSE_LIMIT and 413 PAYLOAD_TOO_LARGE.
    labConfig = { backendState: "limit", limitMode: "409", role: "owner" };
    await expect(mock.saveSystemGraph({
      systemId: "sys-curricular",
      ...buildSavePayload(saved.graph, saved.revision),
    })).rejects.toMatchObject({
      status: 409,
      code: "UNIVERSE_LIMIT",
      details: { field: "hierarchy", limit: LIMITS.MAX_BSON_CONTENT_BYTES },
    });

    labConfig = { backendState: "limit", limitMode: "413", role: "owner" };
    await expect(mock.saveSystemGraph({
      systemId: "sys-curricular",
      ...buildSavePayload(saved.graph, saved.revision),
    })).rejects.toMatchObject({ status: 413, code: "PAYLOAD_TOO_LARGE" });

    // Simulated lost response commits the write and throws an uncertain ApiClientError.
    labConfig = { backendState: "lost", role: "owner" };
    let caught = null;
    try {
      await mock.saveSystemGraph({
        systemId: "sys-curricular",
        ...buildSavePayload(saved.graph, saved.revision),
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ApiClientError);
    expect(caught.uncertain).toBe(true);

    labConfig = { backendState: "ready", role: "owner" };
    const reconciled = await mock.getSystemSnapshot("sys-curricular");
    expect(reconciled.revision).toBe(saved.revision + 1);
  });

  test("mock backend rejects unpaired UTF-16 surrogates, omits empty star metadata, and aligns same-password recovery field", async () => {
    const mock = createMockBackend();
    const initialPassword = "first-valid-password-1";

    // Unpaired surrogates rejected on universe name and password recovery setup.
    await expect(mock.createUniverse({
      creationAttemptId: "22222222-2222-4222-8222-222222222222",
      name: "Bad\ud800Universe",
      recovery: { kind: "code" },
    })).rejects.toMatchObject({ status: 400, code: "INVALID_REQUEST", details: { field: "name" } });

    await expect(mock.createUniverse({
      creationAttemptId: "22222222-2222-4222-8222-222222222222",
      name: "Password Universe",
      recovery: { kind: "password", password: "bad-password-\udc00" },
    })).rejects.toMatchObject({ status: 400, code: "INVALID_REQUEST", details: { field: "recovery.password" } });

    const created = await mock.createUniverse({
      creationAttemptId: "33333333-3333-4333-8333-333333333333",
      name: "Parity Universe",
      recovery: { kind: "password", password: initialPassword },
    });

    // Same-password recovery reports field "newRecovery" matching backend recovery-service.js.
    await expect(mock.recoverAccess({
      roomCode: created.universe.roomCode,
      recovery: { kind: "password", password: initialPassword },
      newRecovery: { kind: "password", password: initialPassword },
    })).rejects.toMatchObject({ status: 400, code: "INVALID_REQUEST", details: { field: "newRecovery" } });

    // Unpaired surrogates rejected on galaxy and system names.
    await expect(mock.createGalaxy({
      universeId: created.universe.id,
      name: "Bad\ud800Galaxy",
    })).rejects.toMatchObject({ status: 400, code: "INVALID_REQUEST", details: { field: "name" } });

    const { galaxy, system } = await mock.createGalaxy({
      universeId: created.universe.id,
      name: "Valid Galaxy",
    });

    await expect(mock.createSystem({
      galaxyId: galaxy.id,
      name: "Bad\udc00System",
    })).rejects.toMatchObject({ status: 400, code: "INVALID_REQUEST", details: { field: "name" } });

    const baseStar = (id) => ({
      id,
      name: `Star ${id}`,
      galaxyId: galaxy.id,
      systemId: system.id,
      position: { x: 10, y: 20 },
    });

    const invalidGraphCases = [
      ["stars[0].name", { stars: [{ ...baseStar("s1"), name: "bad\ud800" }], connections: [] }],
      ["stars[0].description", { stars: [{ ...baseStar("s1"), description: "bad\udc00" }], connections: [] }],
      ["stars[0].tags[0]", { stars: [{ ...baseStar("s1"), tags: ["bad\ud800"] }], connections: [] }],
      [
        "connections[0].label",
        {
          stars: [baseStar("s1"), baseStar("s2")],
          connections: [{ id: "e1", source: "s1", target: "s2", label: "bad\ud800", tags: [] }],
        },
      ],
      [
        "connections[0].tags[0]",
        {
          stars: [baseStar("s1"), baseStar("s2")],
          connections: [{ id: "e1", source: "s1", target: "s2", tags: ["bad\udc00"] }],
        },
      ],
    ];
    for (const [field, graph] of invalidGraphCases) {
      await expect(mock.saveSystemGraph({
        systemId: system.id,
        expectedRevision: 0,
        ...graph,
      })).rejects.toMatchObject({ status: 400, code: "INVALID_GRAPH", details: { field } });
    }

    // Empty star description and empty star tags are omitted; trimmed max-length fields pass.
    const saved = await mock.saveSystemGraph({
      systemId: system.id,
      expectedRevision: 0,
      stars: [
        { ...baseStar("s1"), name: `  ${"n".repeat(LIMITS.MAX_NAME_LENGTH)}  `, description: "", tags: [] },
        { ...baseStar("s2"), description: "   ", tags: [`  ${"t".repeat(LIMITS.MAX_TAG_LENGTH)}  `] },
      ],
      connections: [
        { id: "e1", source: "s1", target: "s2", label: `  ${"l".repeat(LIMITS.MAX_NAME_LENGTH)}  `, tags: [] },
      ],
    });
    expect(saved.graph.stars[0].name).toHaveLength(LIMITS.MAX_NAME_LENGTH);
    expect("description" in saved.graph.stars[0]).toBe(false);
    expect("tags" in saved.graph.stars[0]).toBe(false);
    expect(saved.graph.stars[1].description).toBe("   ");
    expect(saved.graph.stars[1].tags).toEqual(["t".repeat(LIMITS.MAX_TAG_LENGTH)]);
    expect(saved.graph.connections[0].label).toHaveLength(LIMITS.MAX_NAME_LENGTH);
    expect(saved.graph.connections[0].tags).toEqual([]);
  });
});
