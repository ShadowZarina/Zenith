import { describe, expect, test } from "bun:test";
import * as apiModule from "./index.js";
import {
  ApiClientError,
  createJsonRequest,
  createLiveApi,
  createZenithApi,
} from "./index.js";

/**
 * Helper to create a recording mock fetch implementation.
 * @param {(url: string, init: RequestInit | undefined) => Response | Promise<Response>} handler
 */
function createRecordingFetch(handler) {
  /** @type {Array<{ url: string, init: RequestInit | undefined, headers: Headers }>} */
  const calls = [];
  /** @type {typeof fetch} */
  const fetchImpl = async (url, init) => {
    const entry = {
      url: String(url),
      init,
      headers: new Headers(init?.headers),
    };
    calls.push(entry);
    return handler(entry.url, init);
  };
  return { calls, fetchImpl };
}

describe("createJsonRequest headers & body handling", () => {
  test("sets X-Zenith-Request only for mutations and omits Content-Type when body is undefined", async () => {
    const { calls, fetchImpl } = createRecordingFetch(() => Response.json({ data: { ok: true } }));

    await createJsonRequest("/api/example", { method: "GET", fetchImpl });
    await createJsonRequest("/api/example", { method: "head", fetchImpl });
    await createJsonRequest("/api/example", { method: "post", body: { a: 1 }, fetchImpl });
    await createJsonRequest("/api/example", { method: "PUT", body: { b: 2 }, fetchImpl });
    await createJsonRequest("/api/example", { method: "PATCH", body: { name: "Renamed" }, fetchImpl });
    await createJsonRequest("/api/example", { method: "DELETE", fetchImpl });

    expect(calls[0].init?.method).toBe("GET");
    expect(calls[0].headers.get("X-Zenith-Request")).toBeNull();
    expect(calls[0].headers.get("Accept")).toBe("application/json");
    expect(calls[0].headers.has("Content-Type")).toBe(false);
    expect(calls[0].init?.body).toBeUndefined();
    expect(calls[0].init?.credentials).toBe("same-origin");

    expect(calls[1].init?.method).toBe("HEAD");
    expect(calls[1].headers.get("X-Zenith-Request")).toBeNull();
    expect(calls[1].init?.body).toBeUndefined();

    expect(calls[2].init?.method).toBe("POST");
    expect(calls[2].headers.get("X-Zenith-Request")).toBe("1");
    expect(calls[2].headers.get("Content-Type")).toBe("application/json");
    expect(calls[2].init?.body).toBe(JSON.stringify({ a: 1 }));

    expect(calls[3].init?.method).toBe("PUT");
    expect(calls[3].headers.get("X-Zenith-Request")).toBe("1");
    expect(calls[3].headers.get("Content-Type")).toBe("application/json");
    expect(calls[3].init?.body).toBe(JSON.stringify({ b: 2 }));

    expect(calls[4].init?.method).toBe("PATCH");
    expect(calls[4].headers.get("X-Zenith-Request")).toBe("1");
    expect(calls[4].headers.get("Content-Type")).toBe("application/json");
    expect(calls[4].init?.body).toBe(JSON.stringify({ name: "Renamed" }));

    expect(calls[5].init?.method).toBe("DELETE");
    expect(calls[5].headers.get("X-Zenith-Request")).toBe("1");
    expect(calls[5].headers.has("Content-Type")).toBe(false);
    expect(calls[5].init?.body).toBeUndefined();
    expect(calls[5].init?.credentials).toBe("same-origin");
  });
});

describe("createLiveApi endpoints", () => {
  test("calls all 15 live routes with exact methods, encoded IDs, CSRF headers, credentials, and payloads", async () => {
    const specialId = "uni/a b?c#d%e";
    const encodedId = encodeURIComponent(specialId);
    const universe = { id: specialId, name: "Lab", roomCode: "K4M9PT", viewerAccess: "key" };
    const ownerKey = "owner_mock_key_0000001";
    const viewerKey = "viewr_mock_key_0000002";
    const owner = { universe, role: "owner", permissions: { canEdit: true, canManageAccess: true } };
    const { calls, fetchImpl } = createRecordingFetch((url, init) => {
      if (url === "/api/universes" && init?.method === "POST") {
        return Response.json({ data: {
          ...owner,
          credentials: { ownerKey, viewerKey, recovery: { kind: "code", code: "recov_mock_cod_0000003" } },
        } }, { status: 201 });
      }
      if (url === "/api/sessions" && init?.method === "POST") {
        return Response.json({ data: owner });
      }
      if (url === "/api/sessions/current" && init?.method === "GET") {
        return Response.json({ data: owner });
      }
      if (url === "/api/sessions/current" && init?.method === "DELETE") {
        return Response.json({ data: { loggedOut: true } });
      }
      if (url === `/api/universes/${encodedId}` && init?.method === "GET") {
        return Response.json({ data: { ...owner, galaxies: [], systems: [] } });
      }
      if (url === "/api/universes/recovery" && init?.method === "POST") {
        return Response.json({ data: { ...owner, credentials: { ownerKey, recovery: { kind: "password" } } } });
      }
      if (url === `/api/universes/${encodedId}/keys/rotate` && init?.method === "POST") {
        return Response.json({ data: { role: "viewer", action: "rotate", viewerAccess: "key", viewerKey } });
      }
      if (url === `/api/universes/${encodedId}` && init?.method === "DELETE") {
        return Response.json({ data: { state: "deleting" } }, { status: 202 });
      }
      if (url === `/api/universes/${encodedId}/galaxies` && init?.method === "POST") {
        return Response.json({ data: { galaxy: { id: "g1" }, system: { id: "s1" } } }, { status: 201 });
      }
      if (url === `/api/galaxies/${encodedId}/systems` && init?.method === "POST") {
        return Response.json({ data: { system: { id: "s2" } } }, { status: 201 });
      }
      if (url === `/api/universes/${encodedId}` && init?.method === "PATCH") {
        return Response.json({ data: { universe: { ...universe, name: "Lab Prime" } } });
      }
      if (url === `/api/galaxies/${encodedId}` && init?.method === "PATCH") {
        return Response.json({ data: { galaxy: { id: specialId, name: "Core Prime", universeId: specialId } } });
      }
      if (url === `/api/systems/${encodedId}` && init?.method === "PATCH") {
        return Response.json({ data: { system: { id: specialId, name: "Notes Prime", galaxyId: "g1", universeId: specialId, isDefault: false } } });
      }
      if (url === `/api/systems/${encodedId}` && init?.method === "GET") {
        return Response.json({ data: { system: { id: specialId }, revision: 4, graph: { stars: [], connections: [] } } });
      }
      if (url === `/api/systems/${encodedId}/graph` && init?.method === "PUT") {
        return Response.json({ data: { system: { id: specialId }, revision: 5, graph: { stars: [], connections: [] } } });
      }
      return Response.json({ error: { code: "NOT_FOUND", message: `Unexpected ${init?.method} ${url}` } }, { status: 404 });
    });

    const api = createLiveApi({ fetchImpl });

    const created = await api.access.createUniverse({
      creationAttemptId: "11111111-1111-4111-8111-111111111111",
      name: "Lab",
      recovery: { kind: "code" },
    });
    expect(created.universe.id).toBe(specialId);

    const joined = await api.access.joinSession({ roomCode: "K4M9PT", role: "owner", key: ownerKey });
    expect(joined.role).toBe("owner");

    const session = await api.access.getCurrentSession();
    expect(session).toEqual(owner);

    const loggedOut = await api.access.logoutSession();
    expect(loggedOut).toEqual({ loggedOut: true });

    const loaded = await api.access.getUniverse(specialId);
    expect(loaded.universe.id).toBe(specialId);

    const recovered = await api.access.recoverAccess({
      roomCode: "K4M9PT",
      recovery: { kind: "code", code: "recov_mock_cod_0000003" },
      newRecovery: { kind: "password", password: "new-valid-password-1" },
    });
    expect(recovered.role).toBe("owner");

    const rotated = await api.access.rotateViewerKey({ universeId: specialId, action: "rotate" });
    expect(rotated).toEqual({ role: "viewer", action: "rotate", viewerAccess: "key", viewerKey });

    const deleted = await api.access.deleteUniverse(specialId);
    expect(deleted).toEqual({ state: "deleting" });

    const galaxy = await api.hierarchy.createGalaxy({ universeId: specialId, name: "Core" });
    expect(galaxy.galaxy.id).toBe("g1");

    const system = await api.hierarchy.createSystem({ galaxyId: specialId, name: "Notes" });
    expect(system.system.id).toBe("s2");

    const renamedUniverse = await api.hierarchy.renameUniverse(specialId, "Lab Prime");
    expect(renamedUniverse.universe.name).toBe("Lab Prime");

    const renamedGalaxy = await api.hierarchy.renameGalaxy(specialId, "Core Prime");
    expect(renamedGalaxy.galaxy.name).toBe("Core Prime");

    const renamedSystem = await api.hierarchy.renameSystem(specialId, "Notes Prime");
    expect(renamedSystem.system.name).toBe("Notes Prime");

    const snapshot = await api.graph.getSystemSnapshot(specialId);
    expect(snapshot.revision).toBe(4);

    const saved = await api.graph.saveSystemGraph({
      systemId: specialId,
      expectedRevision: 4,
      stars: [],
      connections: [],
    });
    expect(saved.revision).toBe(5);

    expect(calls).toHaveLength(15);

    // Every request uses same-origin credentials and Accept: application/json.
    for (const call of calls) {
      expect(call.init?.credentials).toBe("same-origin");
      expect(call.headers.get("Accept")).toBe("application/json");
    }

    // Mutations carry X-Zenith-Request: 1; GETs do not.
    for (const call of calls) {
      if (call.init?.method === "GET") {
        expect(call.headers.get("X-Zenith-Request")).toBeNull();
        expect(call.init?.body).toBeUndefined();
      } else {
        expect(call.headers.get("X-Zenith-Request")).toBe("1");
      }
    }

    // Exact bodies and bodyless DELETE checks.
    expect(JSON.parse(calls[0].init.body)).toEqual({
      creationAttemptId: "11111111-1111-4111-8111-111111111111",
      name: "Lab",
      recovery: { kind: "code" },
    });
    expect(JSON.parse(calls[1].init.body)).toEqual({
      roomCode: "K4M9PT",
      role: "owner",
      key: ownerKey,
    });
    expect(calls[3].init.body).toBeUndefined();
    expect(calls[3].headers.has("Content-Type")).toBe(false);
    expect(JSON.parse(calls[5].init.body)).toEqual({
      roomCode: "K4M9PT",
      recovery: { kind: "code", code: "recov_mock_cod_0000003" },
      newRecovery: { kind: "password", password: "new-valid-password-1" },
    });
    expect(JSON.parse(calls[6].init.body)).toEqual({ role: "viewer", action: "rotate" });
    expect(calls[7].init.body).toBeUndefined();
    expect(calls[7].headers.has("Content-Type")).toBe(false);
    expect(JSON.parse(calls[8].init.body)).toEqual({ name: "Core" });
    expect(JSON.parse(calls[9].init.body)).toEqual({ name: "Notes" });
    expect(calls[10].init?.method).toBe("PATCH");
    expect(calls[10].url).toBe(`/api/universes/${encodedId}`);
    expect(JSON.parse(calls[10].init.body)).toEqual({ name: "Lab Prime" });
    expect(calls[11].init?.method).toBe("PATCH");
    expect(calls[11].url).toBe(`/api/galaxies/${encodedId}`);
    expect(JSON.parse(calls[11].init.body)).toEqual({ name: "Core Prime" });
    expect(calls[12].init?.method).toBe("PATCH");
    expect(calls[12].url).toBe(`/api/systems/${encodedId}`);
    expect(JSON.parse(calls[12].init.body)).toEqual({ name: "Notes Prime" });
    expect(JSON.parse(calls[14].init.body)).toEqual({ expectedRevision: 4, stars: [], connections: [] });
  });

  test("supports public viewer create, empty-key join, and rotateViewerKey public action", async () => {
    const { calls, fetchImpl } = createRecordingFetch((url, init) => {
      if (url === "/api/universes" && init?.method === "POST") {
        return Response.json({
          data: {
            universe: { id: "u1", name: "Public", roomCode: "K4M9PT", viewerAccess: "public" },
            role: "owner",
            permissions: { canEdit: true, canManageAccess: true },
            credentials: { ownerKey: "owner_mock_key_0000001", viewerKey: null, recovery: { kind: "code", code: "recov_mock_cod_0000003" } },
          },
        }, { status: 201 });
      }
      if (url === "/api/sessions" && init?.method === "POST") {
        return Response.json({
          data: {
            universe: { id: "u1", name: "Public", roomCode: "K4M9PT", viewerAccess: "public" },
            role: "viewer",
            permissions: { canEdit: false, canManageAccess: false },
          },
        });
      }
      if (url === "/api/universes/u1/keys/rotate" && init?.method === "POST") {
        return Response.json({
          data: { role: "viewer", action: "public", viewerAccess: "public" },
        });
      }
      return Response.json({ error: { code: "NOT_FOUND", message: "Unexpected" } }, { status: 404 });
    });

    const api = createLiveApi({ fetchImpl });

    const created = await api.access.createUniverse({
      creationAttemptId: "11111111-1111-4111-8111-111111111111",
      name: "Public",
      recovery: { kind: "code" },
      viewerAccess: "public",
    });
    expect(created.credentials.viewerKey).toBeNull();
    expect(JSON.parse(calls[0].init.body)).toEqual({
      creationAttemptId: "11111111-1111-4111-8111-111111111111",
      name: "Public",
      recovery: { kind: "code" },
      viewerAccess: "public",
    });

    await api.access.joinSession({ roomCode: "K4M9PT", role: "viewer" });
    expect(JSON.parse(calls[1].init.body)).toEqual({
      roomCode: "K4M9PT",
      role: "viewer",
      key: "",
    });

    const rotated = await api.access.rotateViewerKey({ universeId: "u1", action: "public" });
    expect(rotated).toEqual({ role: "viewer", action: "public", viewerAccess: "public" });
    expect(JSON.parse(calls[2].init.body)).toEqual({ role: "viewer", action: "public" });
  });
});

describe("error mapping, Retry-After edge cases, and boot session handling", () => {
  test("maps error envelopes and validates Retry-After strictly", async () => {
    const cases = [
      { header: "", expected: null },
      { header: "   ", expected: null },
      { header: "0", expected: 0 },
      { header: "12", expected: 12 },
      { header: "-5", expected: null },
      { header: "not-a-number", expected: null },
      { header: null, expected: null },
    ];

    for (const { header, expected } of cases) {
      const api = createLiveApi({
        fetchImpl: async () => {
          const headers = new Headers();
          if (header !== null) headers.set("Retry-After", header);
          return Response.json(
            {
              error: {
                code: "RATE_LIMITED",
                message: "Slow down.",
                details: { bucket: "login" },
              },
            },
            { status: 429, headers },
          );
        },
      });

      let caught = null;
      try {
        await api.access.joinSession({ roomCode: "K4M9PT", role: "owner", key: "secret" });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ApiClientError);
      expect(caught.message).toBe("Slow down.");
      expect(caught).toMatchObject({
        status: 429,
        code: "RATE_LIMITED",
        details: { bucket: "login" },
        retryAfter: expected,
        uncertain: false,
      });
    }
  });

  test("getCurrentSession returns null on 401 and throws ApiClientError (uncertain: false) on 503, 502, or network error", async () => {
    const unauth = createLiveApi({
      fetchImpl: async () => Response.json({ error: { code: "UNAUTHORIZED", message: "No session." } }, { status: 401 }),
    });
    expect(await unauth.access.getCurrentSession()).toBeNull();

    const degraded = createLiveApi({
      fetchImpl: async () => Response.json({ error: { code: "DATABASE_UNAVAILABLE", message: "Down." } }, { status: 503 }),
    });
    await expect(degraded.access.getCurrentSession()).rejects.toMatchObject({
      status: 503,
      code: "DATABASE_UNAVAILABLE",
      uncertain: false,
    });

    const proxyDown = createLiveApi({
      fetchImpl: async () => Response.json({ error: { code: "API_UNAVAILABLE", message: "Tunnel down." } }, { status: 502 }),
    });
    await expect(proxyDown.access.getCurrentSession()).rejects.toMatchObject({
      status: 502,
      code: "API_UNAVAILABLE",
      uncertain: false,
    });

    const networkDrop = createLiveApi({
      fetchImpl: async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    await expect(networkDrop.access.getCurrentSession()).rejects.toMatchObject({
      status: 0,
      code: "API_UNAVAILABLE",
      uncertain: false,
    });
  });

  test("read endpoints reject malformed 2xx envelopes with uncertain: false", async () => {
    const api = createLiveApi({
      fetchImpl: async () => Response.json({ ok: true }, { status: 200 }),
    });
    await expect(api.graph.getSystemSnapshot("sys-1")).rejects.toMatchObject({
      status: 200,
      code: "INTERNAL_ERROR",
      uncertain: false,
    });
  });
});

describe("non-idempotent mutation uncertainty", () => {
  const nonIdempotentCalls = [
    {
      name: "createUniverse",
      invoke: (api) => api.access.createUniverse({
        creationAttemptId: "11111111-1111-4111-8111-111111111111",
        name: "Lab",
        recovery: { kind: "code" },
      }),
    },
    {
      name: "recoverAccess",
      invoke: (api) => api.access.recoverAccess({
        roomCode: "K4M9PT",
        recovery: { kind: "code", code: "old" },
        newRecovery: { kind: "code" },
      }),
    },
    {
      name: "joinSession",
      invoke: (api) => api.access.joinSession({ roomCode: "K4M9PT", role: "viewer" }),
    },
    ...["rotate", "public", "revoke"].map((action) => ({
      name: action,
      invoke: (api) => api.access.rotateViewerKey({ universeId: "u1", action }),
    })),
    {
      name: "saveSystemGraph",
      invoke: (api) => api.graph.saveSystemGraph({
        systemId: "sys-1",
        expectedRevision: 1,
        stars: [],
        connections: [],
      }),
    },
  ];

  for (const { name, invoke } of nonIdempotentCalls) {
    test(`${name} marks uncertain: true on network drop, AbortError, server failure, and malformed 2xx`, async () => {
      const networkApi = createLiveApi({
        fetchImpl: async () => {
          throw new TypeError("Network dropped");
        },
      });
      await expect(invoke(networkApi)).rejects.toMatchObject({
        status: 0,
        code: "NETWORK_LOST",
        uncertain: true,
      });

      const abortApi = createLiveApi({
        fetchImpl: async () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          throw err;
        },
      });
      await expect(invoke(abortApi)).rejects.toMatchObject({
        status: 0,
        code: "NETWORK_LOST",
        uncertain: true,
      });

      const proxy502Api = createLiveApi({
        fetchImpl: async () => Response.json(
          { error: { code: "API_UNAVAILABLE", message: "Upstream lost." } },
          { status: 502 },
        ),
      });
      await expect(invoke(proxy502Api)).rejects.toMatchObject({
        status: 502,
        code: "API_UNAVAILABLE",
        uncertain: true,
      });

      const unavailable = createLiveApi({
        fetchImpl: async () => Response.json(
          { error: { code: "DATABASE_UNAVAILABLE", message: "Database unavailable." } },
          { status: 503 },
        ),
      });
      await expect(invoke(unavailable)).rejects.toMatchObject({
        status: 503, code: "DATABASE_UNAVAILABLE", uncertain: true,
      });

      for (const badResponse of [
        () => Response.json({}, { status: 200 }),
        () => Response.json({ data: null }, { status: 200 }),
        () => Response.json([], { status: 200 }),
        () => new Response("not-json", { status: 200, headers: { "Content-Type": "text/plain" } }),
      ]) {
        const malformedApi = createLiveApi({ fetchImpl: async () => badResponse() });
        await expect(invoke(malformedApi)).rejects.toMatchObject({
          status: 200,
          code: "INTERNAL_ERROR",
          uncertain: true,
        });
      }
    });
  }

  test("incomplete credential receipts cannot confirm an access change", async () => {
    const universe = { id: "u1", name: "Lab", roomCode: "K4M9PT", viewerAccess: "key" };
    const credentials = { ownerKey: "owner_mock_key_0000001", recovery: { kind: "code" } };
    const api = createLiveApi({
      fetchImpl: async () => Response.json({ data: { universe, role: "owner", credentials } }),
    });
    await expect(api.access.createUniverse({
      name: "Lab", creationAttemptId: "11111111-1111-4111-8111-111111111111", recovery: { kind: "code" },
    })).rejects.toMatchObject({ uncertain: true });
    await expect(api.access.recoverAccess({
      roomCode: universe.roomCode, recovery: { kind: "code", code: "recov_mock_cod_0000003" },
      newRecovery: { kind: "code" },
    })).rejects.toMatchObject({ uncertain: true });

    for (const data of [
      { role: "viewer", action: "rotate", viewerAccess: "key" },
      { role: "viewer", action: "public", viewerAccess: "public" },
    ]) {
      const sharing = createLiveApi({ fetchImpl: async () => Response.json({ data }) });
      await expect(sharing.access.rotateViewerKey({ universeId: "u1", action: "rotate" }))
        .rejects.toMatchObject({ uncertain: true });
    }
  });

  test("definite access denials preserve their status and do not signal a write", async () => {
    for (const status of [401, 403, 429]) {
      const api = createLiveApi({
        fetchImpl: async () => Response.json({ error: { code: "FORBIDDEN", message: "Denied." } }, { status }),
      });
      await expect(api.access.rotateViewerKey({ universeId: "u1", action: "public" }))
        .rejects.toMatchObject({ status, uncertain: false });
    }
  });

  test("saveSystemGraph throws ApiClientError with status 502 and uncertain: true on non-JSON HTML 502", async () => {
    const html502Api = createLiveApi({
      fetchImpl: async () => new Response("<html>Bad Gateway</html>", {
        status: 502,
        headers: { "Content-Type": "text/html" },
      }),
    });

    let caught = null;
    try {
      await html502Api.graph.saveSystemGraph({
        systemId: "sys-1",
        expectedRevision: 1,
        stars: [],
        connections: [],
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApiClientError);
    expect(caught).toMatchObject({
      status: 502,
      uncertain: true,
    });
  });
});

describe("createZenithApi live-only surface", () => {
  test("exposes live adapter methods without mock-store helpers", () => {
    const api = createZenithApi({
      fetchImpl: async () => Response.json({ data: { status: "ready" } }),
    });
    expect(typeof api.checkHealth).toBe("function");
    expect(typeof api.access.createUniverse).toBe("function");
    expect(typeof api.hierarchy.createGalaxy).toBe("function");
    expect(typeof api.hierarchy.createSystem).toBe("function");
    expect(typeof api.hierarchy.renameUniverse).toBe("function");
    expect(typeof api.hierarchy.renameGalaxy).toBe("function");
    expect(typeof api.hierarchy.renameSystem).toBe("function");
    expect(typeof api.graph.saveSystemGraph).toBe("function");
    expect("getGrantsSummary" in api.access).toBe(false);
    expect("getRawHierarchy" in api.hierarchy).toBe(false);
    expect("createMockBackend" in apiModule).toBe(false);
  });
});
