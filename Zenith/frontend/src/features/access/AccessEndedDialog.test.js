import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AccessEndedDialog,
  buildJoinAgainPrefill,
  getAccessEndedDialogModel,
} from "./AccessEndedDialog.jsx";

describe("getAccessEndedDialogModel", () => {
  test("returns viewer 4401 copy with Back to Entry and Join again actions", () => {
    const model = getAccessEndedDialogModel({
      code: 4401,
      role: "viewer",
      roomCode: "k4m-9pt",
    });

    expect(model).toEqual({
      code: 4401,
      role: "viewer",
      roomCode: "K4M9PT",
      formattedRoomCode: "K4M-9PT",
      title: "Access ended",
      message: "Your viewer access ended — it was rotated, revoked, or changed by the Editor (owner).",
      canJoinAgain: true,
      backLabel: "Back to Entry",
      joinAgainLabel: "Join again",
    });
  });

  test("returns owner 4401 copy with Back to Entry and Join again actions", () => {
    const model = getAccessEndedDialogModel({
      code: 4401,
      role: "owner",
      roomCode: "X7B3QR",
    });

    expect(model).toEqual({
      code: 4401,
      role: "owner",
      roomCode: "X7B3QR",
      formattedRoomCode: "X7B-3QR",
      title: "Session ended",
      message: "Your session ended — sign in again with your current owner key.",
      canJoinAgain: true,
      backLabel: "Back to Entry",
      joinAgainLabel: "Join again",
    });
  });

  test("returns 4404 universe-deleted copy with only Back to Entry", () => {
    const model = getAccessEndedDialogModel({
      code: 4404,
      role: "viewer",
      roomCode: "K4M9PT",
    });

    expect(model).toEqual({
      code: 4404,
      role: "viewer",
      roomCode: "K4M9PT",
      formattedRoomCode: "K4M-9PT",
      title: "Universe deleted",
      message: "This universe was deleted by the Editor (owner).",
      canJoinAgain: false,
      backLabel: "Back to Entry",
      joinAgainLabel: null,
    });
  });

  test("returns null when notice is absent", () => {
    expect(getAccessEndedDialogModel(null)).toBeNull();
    expect(getAccessEndedDialogModel(undefined)).toBeNull();
  });
});

describe("buildJoinAgainPrefill", () => {
  test("prefills only the normalized 6-char roomCode and empty key for 4401", () => {
    expect(buildJoinAgainPrefill({ code: 4401, role: "viewer", roomCode: "k4m-9pt" })).toEqual({
      roomCode: "K4M9PT",
      role: "viewer",
      key: "",
    });
    expect(buildJoinAgainPrefill({ code: 4401, role: "owner", roomCode: "X7B3QR" })).toEqual({
      roomCode: "X7B3QR",
      role: "owner",
      key: "",
    });
    expect(buildJoinAgainPrefill({ code: 4404, role: "viewer", roomCode: "K4M9PT" })).toBeNull();
  });
});

describe("AccessEndedDialog headless render safety", () => {
  test("renders closed and open states via renderToStaticMarkup without throwing", () => {
    expect(() => renderToStaticMarkup(createElement(AccessEndedDialog, { notice: null }))).not.toThrow();

    for (const notice of [
      { code: 4401, role: "viewer", roomCode: "K4M9PT" },
      { code: 4401, role: "owner", roomCode: "K4M9PT" },
      { code: 4404, role: "viewer", roomCode: "K4M9PT" },
    ]) {
      let html = "";
      expect(() => {
        html = renderToStaticMarkup(createElement(AccessEndedDialog, { notice }));
      }).not.toThrow();
      expect(typeof html).toBe("string");
    }
  });
});
