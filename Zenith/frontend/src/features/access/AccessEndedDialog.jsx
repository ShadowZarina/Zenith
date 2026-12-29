import { formatRoomCode, normalizeRoomCode, stripRoomCodeMask } from "../../api/index.js";
import { Button, Dialog, DialogPopup } from "../../components/ui/index.js";

export function getAccessEndedDialogModel(notice) {
  if (!notice || typeof notice !== "object") return null;
  const code = notice.code === 4404 ? 4404 : 4401;
  const role = notice.role === "owner" ? "owner" : "viewer";
  const cleanRoomCode = normalizeRoomCode(stripRoomCodeMask(notice.roomCode ?? "")) || "";
  const formattedRoomCode = cleanRoomCode ? formatRoomCode(cleanRoomCode) : "";

  if (code === 4404) {
    return {
      code: 4404,
      role,
      roomCode: cleanRoomCode,
      formattedRoomCode,
      title: "Universe deleted",
      message: "This universe was deleted by the Editor (owner).",
      canJoinAgain: false,
      backLabel: "Back to Entry",
      joinAgainLabel: null,
    };
  }

  if (role === "owner") {
    return {
      code: 4401,
      role: "owner",
      roomCode: cleanRoomCode,
      formattedRoomCode,
      title: "Session ended",
      message: "Your session ended — sign in again with your current owner key.",
      canJoinAgain: true,
      backLabel: "Back to Entry",
      joinAgainLabel: "Join again",
    };
  }

  return {
    code: 4401,
    role: "viewer",
    roomCode: cleanRoomCode,
    formattedRoomCode,
    title: "Access ended",
    message: "Your viewer access ended — it was rotated, revoked, or changed by the Editor (owner).",
    canJoinAgain: true,
    backLabel: "Back to Entry",
    joinAgainLabel: "Join again",
  };
}

export function buildJoinAgainPrefill(notice) {
  const model = getAccessEndedDialogModel(notice);
  if (!model || !model.canJoinAgain) return null;
  return {
    roomCode: model.roomCode,
    role: model.role,
    key: "",
  };
}

export function AccessEndedDialog({
  notice = null,
  onBackToEntry,
  onJoinAgain,
  portalContainer,
}) {
  const model = getAccessEndedDialogModel(notice);
  if (!model) return null;

  function handleBack() {
    onBackToEntry?.();
  }

  function handleJoinAgain() {
    const prefill = buildJoinAgainPrefill(notice);
    if (!prefill) {
      onBackToEntry?.();
      return;
    }
    onJoinAgain?.(prefill);
  }

  return (
    <Dialog
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          handleBack();
        }
      }}
    >
      <DialogPopup
        role="alertdialog"
        aria-modal="true"
        title={model.title}
        description={model.message}
        container={portalContainer}
        closeLabel={model.backLabel}
        footer={(
          <>
            <Button
              variant={model.canJoinAgain ? "ghost" : "primary"}
              onClick={handleBack}
            >
              {model.backLabel}
            </Button>
            {model.canJoinAgain ? (
              <Button variant="primary" onClick={handleJoinAgain}>
                {model.joinAgainLabel}
              </Button>
            ) : null}
          </>
        )}
      >
        {model.canJoinAgain && model.formattedRoomCode ? (
          <p style={{ margin: 0, fontSize: "12.5px", lineHeight: 1.5, color: "var(--ink-muted)" }}>
            Room code{" "}
            <span className="mono" style={{ color: "var(--ink-primary)" }}>
              {model.formattedRoomCode}
            </span>
          </p>
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}
