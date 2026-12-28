import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ApiClientError,
  LIMITS,
  createSeedUniverseRecord,
  createZenithApi,
} from "../../api/index.js";
import {
  RecoverAccessDialog,
  buildRecoverSubmission,
  formatRecoverError,
  resolveRecoverFailure,
} from "./RecoverAccessDialog.jsx";

const VALID_SEGMENTS = ["4f9a", "2c11", "b807"];
const SAMPLE_RECOVERY_CODE = "bW9jay1yZWNvdmVyeS1jb2RlLTAwMDAwMDAwMDAwMDM";

describe("RecoverAccessDialog module and SSR safety", () => {
  test("renders closed and open states cleanly in headless environment without DOM crashes", () => {
    expect(() =>
      renderToStaticMarkup(
        createElement(RecoverAccessDialog, {
          open: false,
          onOpenChange: () => {},
          onRecoverAccess: async () => {},
        }),
      ),
    ).not.toThrow();

    expect(() =>
      renderToStaticMarkup(
        createElement(RecoverAccessDialog, {
          open: true,
          onOpenChange: () => {},
          onRecoverAccess: async () => {},
        }),
      ),
    ).not.toThrow();
  });

  test("normalizes 3x4 room code segments and builds a valid recoverAccess payload without ReferenceError", async () => {
    const seed = createSeedUniverseRecord();
    const api = createZenithApi({ seed });

    const submission = buildRecoverSubmission({
      segments: VALID_SEGMENTS,
      currentKind: "code",
      currentSecret: seed.credentials.recovery.value,
      newKind: "code",
    });

    expect(submission).toEqual({
      ok: true,
      payload: {
        roomCode: "4F9A2C11B807",
        recovery: { kind: "code", code: SAMPLE_RECOVERY_CODE },
        newRecovery: { kind: "code" },
      },
    });

    const recovered = await api.access.recoverAccess(submission.payload);
    expect(recovered.role).toBe("owner");
    expect(recovered.universe.roomCode).toBe("4F9A2C11B807");
    expect(recovered.credentials.recovery.kind).toBe("code");
  });
});

describe("buildRecoverSubmission validation", () => {
  test("rejects empty, incomplete, non-hex, or oversized room code segments", () => {
    expect(
      buildRecoverSubmission({
        segments: ["", "", ""],
        currentKind: "code",
        currentSecret: SAMPLE_RECOVERY_CODE,
      }),
    ).toEqual({
      ok: false,
      error: "Enter all 12 hexadecimal characters of your room code (XXXX-XXXX-XXXX).",
      focusSegmentIndex: 0,
    });

    expect(
      buildRecoverSubmission({
        segments: ["4F9A", "2C", "B807"],
        currentKind: "code",
        currentSecret: SAMPLE_RECOVERY_CODE,
      }),
    ).toEqual({
      ok: false,
      error: "Enter all 12 hexadecimal characters of your room code (XXXX-XXXX-XXXX).",
      focusSegmentIndex: 1,
    });

    expect(
      buildRecoverSubmission({
        segments: ["4F9A", "2C11", "B80"],
        currentKind: "code",
        currentSecret: SAMPLE_RECOVERY_CODE,
      }),
    ).toEqual({
      ok: false,
      error: "Enter all 12 hexadecimal characters of your room code (XXXX-XXXX-XXXX).",
      focusSegmentIndex: 2,
    });

    expect(
      buildRecoverSubmission({
        segments: ["4F9A", "ZZZZ", "B807"],
        currentKind: "code",
        currentSecret: SAMPLE_RECOVERY_CODE,
      }),
    ).toEqual({
      ok: false,
      error: "Enter all 12 hexadecimal characters of your room code (XXXX-XXXX-XXXX).",
      focusSegmentIndex: 1,
    });

    expect(
      buildRecoverSubmission({
        segments: ["4F9A2", "2C11", "B807"],
        currentKind: "code",
        currentSecret: SAMPLE_RECOVERY_CODE,
      }),
    ).toEqual({
      ok: false,
      error: "Enter all 12 hexadecimal characters of your room code (XXXX-XXXX-XXXX).",
      focusSegmentIndex: 0,
    });
  });

  test("rejects missing current recovery secret with method-specific guidance", () => {
    expect(
      buildRecoverSubmission({
        segments: VALID_SEGMENTS,
        currentKind: "code",
        currentSecret: "",
      }),
    ).toEqual({
      ok: false,
      error: "Enter your current recovery code.",
    });

    expect(
      buildRecoverSubmission({
        segments: VALID_SEGMENTS,
        currentKind: "code",
        currentSecret: "   ",
      }),
    ).toEqual({
      ok: false,
      error: "Enter your current recovery code.",
    });

    expect(
      buildRecoverSubmission({
        segments: VALID_SEGMENTS,
        currentKind: "password",
        currentSecret: "",
      }),
    ).toEqual({
      ok: false,
      error: "Enter your current recovery password.",
    });
  });

  test("enforces new password length bounds (12..128) and preserves exact whitespace", () => {
    const tooShort = "a".repeat(LIMITS.PASSWORD_MIN_LENGTH - 1);
    expect(
      buildRecoverSubmission({
        segments: VALID_SEGMENTS,
        currentKind: "code",
        currentSecret: SAMPLE_RECOVERY_CODE,
        newKind: "password",
        newPassword: tooShort,
        confirmPassword: tooShort,
      }),
    ).toEqual({
      ok: false,
      error: "New recovery password must be 12–128 characters (currently 11).",
    });

    const tooLong = "a".repeat(LIMITS.PASSWORD_MAX_LENGTH + 1);
    expect(
      buildRecoverSubmission({
        segments: VALID_SEGMENTS,
        currentKind: "code",
        currentSecret: SAMPLE_RECOVERY_CODE,
        newKind: "password",
        newPassword: tooLong,
        confirmPassword: tooLong,
      }),
    ).toEqual({
      ok: false,
      error: "New recovery password must be 12–128 characters (currently 129).",
    });

    const minExactWithSpaces = "  ten-chars "; // 12 UTF-16 code units
    expect(minExactWithSpaces.length).toBe(LIMITS.PASSWORD_MIN_LENGTH);
    expect(
      buildRecoverSubmission({
        segments: VALID_SEGMENTS,
        currentKind: "code",
        currentSecret: SAMPLE_RECOVERY_CODE,
        newKind: "password",
        newPassword: minExactWithSpaces,
        confirmPassword: minExactWithSpaces,
      }),
    ).toEqual({
      ok: true,
      payload: {
        roomCode: "4F9A2C11B807",
        recovery: { kind: "code", code: SAMPLE_RECOVERY_CODE },
        newRecovery: { kind: "password", password: minExactWithSpaces },
      },
    });

    const maxExact = "x".repeat(LIMITS.PASSWORD_MAX_LENGTH);
    expect(
      buildRecoverSubmission({
        segments: VALID_SEGMENTS,
        currentKind: "password",
        currentSecret: "current-recovery-pass",
        newKind: "password",
        newPassword: maxExact,
        confirmPassword: maxExact,
      }),
    ).toEqual({
      ok: true,
      payload: {
        roomCode: "4F9A2C11B807",
        recovery: { kind: "password", password: "current-recovery-pass" },
        newRecovery: { kind: "password", password: maxExact },
      },
    });
  });

  test("rejects mismatched password confirmation and reusing the current recovery password", () => {
    expect(
      buildRecoverSubmission({
        segments: VALID_SEGMENTS,
        currentKind: "code",
        currentSecret: SAMPLE_RECOVERY_CODE,
        newKind: "password",
        newPassword: "new-recovery-pass-1",
        confirmPassword: "new-recovery-pass-2",
      }),
    ).toEqual({
      ok: false,
      error: "New recovery passwords do not match.",
    });

    expect(
      buildRecoverSubmission({
        segments: VALID_SEGMENTS,
        currentKind: "password",
        currentSecret: "unchanged-secret-12",
        newKind: "password",
        newPassword: "unchanged-secret-12",
        confirmPassword: "unchanged-secret-12",
      }),
    ).toEqual({
      ok: false,
      error: "Choose a new recovery password different from the current one.",
    });

    // Rotating from password to generated code ignores unused password draft fields.
    expect(
      buildRecoverSubmission({
        segments: VALID_SEGMENTS,
        currentKind: "password",
        currentSecret: "current-secret-12",
        newKind: "code",
        newPassword: "short",
        confirmPassword: "mismatch",
      }),
    ).toEqual({
      ok: true,
      payload: {
        roomCode: "4F9A2C11B807",
        recovery: { kind: "password", password: "current-secret-12" },
        newRecovery: { kind: "code" },
      },
    });
  });
});

describe("formatRecoverError and resolveRecoverFailure", () => {
  test("formats 429 rate-limit, 401 unauthorized, 400 bad request, and 503 unavailable errors", () => {
    expect(
      formatRecoverError(
        new ApiClientError({
          status: 429,
          code: "RATE_LIMITED",
          message: "Server rate limit text",
          retryAfter: 18,
        }),
      ),
    ).toBe("Too many attempts. Try again in 18 seconds.");

    expect(
      formatRecoverError(
        new ApiClientError({
          status: 429,
          code: "RATE_LIMITED",
          message: "",
          retryAfter: 0,
        }),
      ),
    ).toBe("Too many attempts. Please wait a moment before trying again.");

    expect(
      formatRecoverError(
        new ApiClientError({
          status: 401,
          code: "UNAUTHORIZED",
          message: "",
        }),
      ),
    ).toBe("Invalid room code or recovery credential.");

    expect(
      formatRecoverError(
        new ApiClientError({
          status: 400,
          code: "INVALID_REQUEST",
          message: "",
        }),
      ),
    ).toBe("Please check your new recovery settings and try again.");

    expect(
      formatRecoverError(
        new ApiClientError({
          status: 503,
          code: "DATABASE_UNAVAILABLE",
          message: "",
        }),
      ),
    ).toBe("Service temporarily unavailable. Please try again shortly.");

    expect(
      formatRecoverError(
        new ApiClientError({
          status: 500,
          code: "INTERNAL_ERROR",
          message: "",
        }),
      ),
    ).toBe("Unable to recover access. Please try again.");

    expect(formatRecoverError(new Error("Custom transport failure"))).toBe("Custom transport failure");
    expect(formatRecoverError(null)).toBe("Unable to recover access. Please try again.");
  });

  test("identifies uncertain ApiClientError failures for lost-response recovery guardrails", async () => {
    const lostWithMessage = new ApiClientError({
      status: 0,
      code: "NETWORK_LOST",
      message: "Recovery response was lost after commit. Do not retry with the old recovery credential.",
      uncertain: true,
    });
    expect(resolveRecoverFailure(lostWithMessage)).toEqual({
      uncertain: true,
      error: "Recovery response was lost after commit. Do not retry with the old recovery credential.",
    });

    const lostWithoutMessage = new ApiClientError({
      status: 0,
      code: "NETWORK_LOST",
      message: "",
      uncertain: true,
    });
    expect(resolveRecoverFailure(lostWithoutMessage)).toEqual({
      uncertain: true,
      error: "Recovery response was lost after submitting.",
    });

    const normal401 = new ApiClientError({
      status: 401,
      code: "UNAUTHORIZED",
      message: "Invalid room code or recovery credential.",
    });
    expect(resolveRecoverFailure(normal401)).toEqual({
      uncertain: false,
      error: "Invalid room code or recovery credential.",
    });

    // End-to-end check with mock backend in simulated lost-response mode.
    const seed = createSeedUniverseRecord();
    const api = createZenithApi({
      seed,
      getLabConfig: () => ({ backendState: "lost", healthMode: "simulated" }),
    });
    const submission = buildRecoverSubmission({
      segments: VALID_SEGMENTS,
      currentKind: "code",
      currentSecret: seed.credentials.recovery.value,
      newKind: "code",
    });
    let caught = null;
    try {
      await api.access.recoverAccess(submission.payload);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ApiClientError);
    expect(resolveRecoverFailure(caught)).toMatchObject({
      uncertain: true,
    });
  });
});
