import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  RENAME_CHAR_COUNT_THRESHOLD,
  RenameEntityDialog,
  getRenameEntityDialogModel,
} from "./RenameEntityDialog.jsx";

describe("getRenameEntityDialogModel", () => {
  test("maps exact titles and descriptions for universe, galaxy, and star system", () => {
    const uni = getRenameEntityDialogModel({ kind: "universe", currentName: "Observatory", draftName: "Observatory" });
    expect(uni.title).toBe("Rename universe");
    expect(uni.description).toContain("universe name");

    const gal = getRenameEntityDialogModel({ kind: "galaxy", currentName: "Core", draftName: "Core" });
    expect(gal.title).toBe("Rename galaxy");
    expect(gal.description).toContain("galaxy’s name");

    const sys = getRenameEntityDialogModel({ kind: "system", currentName: "General", draftName: "General" });
    expect(sys.title).toBe("Rename star system");
    expect(sys.description).toContain("revision intact");
  });

  test("disables submit when empty, whitespace-only, unchanged after trim, or over 120 chars", () => {
    expect(getRenameEntityDialogModel({
      kind: "galaxy",
      currentName: "Core",
      draftName: "Core",
    })).toMatchObject({
      isUnchanged: true,
      canSubmit: false,
      activeError: "",
    });

    expect(getRenameEntityDialogModel({
      kind: "galaxy",
      currentName: "Core",
      draftName: "   Core   ",
    })).toMatchObject({
      trimmedName: "Core",
      isUnchanged: true,
      canSubmit: false,
    });

    expect(getRenameEntityDialogModel({
      kind: "galaxy",
      currentName: "Core",
      draftName: "",
    })).toMatchObject({
      isEmpty: true,
      canSubmit: false,
      activeError: "",
    });

    expect(getRenameEntityDialogModel({
      kind: "galaxy",
      currentName: "Core",
      draftName: "    ",
    })).toMatchObject({
      isEmpty: true,
      canSubmit: false,
      activeError: "Enter a name before saving.",
    });

    expect(getRenameEntityDialogModel({
      kind: "system",
      currentName: "Optics",
      draftName: "A".repeat(121),
    })).toMatchObject({
      isTooLong: true,
      canSubmit: false,
      activeError: "Name must be 120 characters or fewer.",
    });
  });

  test("enables submit for valid changed names and reveals character counter only when approaching limit", () => {
    const shortValid = getRenameEntityDialogModel({
      kind: "universe",
      currentName: "Observatory",
      draftName: "  Deep Field Observatory  ",
    });
    expect(shortValid.trimmedName).toBe("Deep Field Observatory");
    expect(shortValid.canSubmit).toBe(true);
    expect(shortValid.showCharCount).toBe(false);
    expect(shortValid.submitLabel).toBe("Save");
    expect(shortValid.ariaBusy).toBe(false);

    const nearLimit = getRenameEntityDialogModel({
      kind: "universe",
      currentName: "Observatory",
      draftName: "N".repeat(RENAME_CHAR_COUNT_THRESHOLD),
    });
    expect(nearLimit.canSubmit).toBe(true);
    expect(nearLimit.showCharCount).toBe(true);
    expect(nearLimit.charCountText).toBe("100/120");
    expect(nearLimit.charCountTone).toBe("var(--ink-caption)");

    const atMax = getRenameEntityDialogModel({
      kind: "system",
      currentName: "Optics",
      draftName: "S".repeat(120),
    });
    expect(atMax.canSubmit).toBe(true);
    expect(atMax.showCharCount).toBe(true);
    expect(atMax.charCountText).toBe("120/120");
    expect(atMax.charCountTone).toBe("var(--accent-amber)");
  });

  test("reflects submitting state and preserves draft text alongside server errors", () => {
    const pending = getRenameEntityDialogModel({
      kind: "galaxy",
      currentName: "Core",
      draftName: "Core Lab",
      submitting: true,
    });
    expect(pending.canSubmit).toBe(false);
    expect(pending.submitLabel).toBe("Saving…");
    expect(pending.ariaBusy).toBe(true);

    const failed = getRenameEntityDialogModel({
      kind: "galaxy",
      currentName: "Core",
      draftName: "Core Lab",
      submitting: false,
      serverError: "Database temporarily unavailable.",
    });
    expect(failed.trimmedName).toBe("Core Lab");
    expect(failed.activeError).toBe("Database temporarily unavailable.");
    expect(failed.canSubmit).toBe(true);
    expect(failed.ariaBusy).toBe(false);
  });
});

describe("RenameEntityDialog headless render safety", () => {
  test("renders closed and open states for all hierarchy kinds without throwing", () => {
    expect(() => {
      renderToStaticMarkup(createElement(RenameEntityDialog, { open: false }));
    }).not.toThrow();

    for (const kind of ["universe", "galaxy", "system"]) {
      let html = "";
      expect(() => {
        html = renderToStaticMarkup(createElement(RenameEntityDialog, {
          open: true,
          kind,
          entityId: `${kind}-1`,
          currentName: "Current Name",
        }));
      }).not.toThrow();
      expect(typeof html).toBe("string");
    }
  });
});
