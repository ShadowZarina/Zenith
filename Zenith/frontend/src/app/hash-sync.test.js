import { describe, expect, test } from "bun:test";
import { demoHierarchy } from "./demo-fixtures.js";
import { buildViewerInviteUrl, clearWindowHash, formatNavigationHash, parseInviteHash, parseNavigationHash } from "./hash-sync.js";
import { entryNavigation, navigate } from "./navigation.js";

const go = (navigation, type, id) => navigate(demoHierarchy, navigation, { type, id });

describe("hash-sync", () => {
  test("round-trips all four navigation screens", () => {
    const entry = entryNavigation();
    const universe = go(entry, "enter");
    const galaxy = go(universe, "open-galaxy", "school");
    const system = go(galaxy, "open-system", "school-general");

    expect(formatNavigationHash(entry)).toBe("");
    expect(parseNavigationHash("", demoHierarchy)).toEqual(entry);
    expect(parseNavigationHash("#/", demoHierarchy)).toEqual(entry);

    expect(formatNavigationHash(universe)).toBe("#/u/demo-universe");
    expect(parseNavigationHash("#/u/demo-universe", demoHierarchy)).toEqual(universe);

    expect(formatNavigationHash(galaxy)).toBe("#/u/demo-universe/g/school");
    expect(parseNavigationHash("#/u/demo-universe/g/school", demoHierarchy)).toEqual(galaxy);

    expect(formatNavigationHash(system)).toBe("#/u/demo-universe/g/school/s/school-general");
    expect(parseNavigationHash("#/u/demo-universe/g/school/s/school-general", demoHierarchy)).toEqual(system);
  });

  test("falls back safely on malformed URI encoding and invalid or cross-parent IDs", () => {
    const entry = entryNavigation();
    const universe = go(entry, "enter");
    const school = go(universe, "open-galaxy", "school");

    expect(parseNavigationHash("#/u/%E0%A4%A", demoHierarchy)).toEqual(entry);
    expect(parseNavigationHash("#/u/demo-universe/g/%E0%A4%A", demoHierarchy)).toEqual(universe);
    expect(parseNavigationHash("#/u/demo-universe/g/school/s/%E0%A4%A", demoHierarchy)).toEqual(school);
    expect(parseNavigationHash("#/unknown/path", demoHierarchy)).toEqual(entry);
    expect(parseNavigationHash("#/u/other-universe/g/school", demoHierarchy)).toEqual(entry);
    expect(parseNavigationHash("#/u/demo-universe/g/missing", demoHierarchy)).toEqual(universe);
    expect(parseNavigationHash("#/u/demo-universe/g/school/s/personal-general", demoHierarchy)).toEqual(school);
    expect(parseNavigationHash("#/u/demo-universe/g/school/s/missing", demoHierarchy)).toEqual(school);
  });

  test("builds and parses keyed and public viewer invite hashes safely", () => {
    const validKey = "viewr_mock_key_0000002";

    expect(buildViewerInviteUrl({
      roomCode: "k4m9pt",
      viewerKey: validKey,
      origin: "https://zenith.example",
      pathname: "/",
    })).toBe(`https://zenith.example/#/join/K4M9PT/${validKey}`);

    expect(buildViewerInviteUrl({
      roomCode: "K4M9PT",
      origin: "https://zenith.example",
      pathname: "/app/",
    })).toBe("https://zenith.example/app/#/join/K4M9PT");

    expect(buildViewerInviteUrl({
      roomCode: "K4M-9PT",
      origin: "https://zenith.example",
      pathname: "/",
    })).toBe("");
    expect(buildViewerInviteUrl({
      roomCode: "K4M9PT",
      viewerKey: "too-short",
      origin: "https://zenith.example",
      pathname: "/",
    })).toBe("");

    expect(parseInviteHash(`#/join/K4M9PT/${validKey}`)).toEqual({ roomCode: "K4M9PT", viewerKey: validKey });
    expect(parseInviteHash("#/join/k4m9pt")).toEqual({ roomCode: "K4M9PT", viewerKey: "" });
    expect(parseInviteHash(`/join/K4M9PT/${validKey}/`)).toEqual({ roomCode: "K4M9PT", viewerKey: validKey });

    expect(parseInviteHash("#/join/K4M0PT")).toBeNull();
    expect(parseInviteHash("#/join/K4M-9PT")).toBeNull();
    expect(parseInviteHash("#/join/K4M9PT/bad-key")).toBeNull();
    expect(parseInviteHash("#/join/%E0%A4%A")).toBeNull();
    expect(parseInviteHash("#/join/K4M9PT/%E0%A4%A")).toBeNull();
    expect(parseInviteHash("#/u/demo-universe")).toBeNull();

    // Navigation hash parser safely ignores invite links.
    expect(parseNavigationHash(`#/join/K4M9PT/${validKey}`, demoHierarchy)).toEqual(entryNavigation());
    expect(parseNavigationHash("#/join/K4M9PT", demoHierarchy)).toEqual(entryNavigation());
  });

  test("clearWindowHash removes the hash while preserving pathname and search", () => {
    const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, "window");
    const originalWindow = globalThis.window;
    const calls = [];
    globalThis.window = {
      location: { pathname: "/app/", search: "?mode=live", hash: "#/join/K4M9PT/viewr_mock_key_0000002" },
      history: {
        replaceState: (state, title, url) => {
          calls.push([state, title, url]);
        },
      },
    };
    try {
      clearWindowHash();
      expect(calls).toEqual([[null, "", "/app/?mode=live"]]);
    } finally {
      if (hadWindow) {
        globalThis.window = originalWindow;
      } else {
        delete globalThis.window;
      }
    }
  });
});
