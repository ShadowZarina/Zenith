import { formatRoomCode } from "../../api/index.js";
import { Button, Dialog, DialogPopup } from "../../components/ui/index.js";

export function getViewerJoinMessage({ owner, hasUnsavedChanges, saving }) {
  const ownerWarning = owner
    ? `Joining replaces your Editor (owner) session for “${owner.name}” in this browser. To return as owner, use your owner key or recovery credential.`
    : "";
  const draftWarning = saving
    ? "Saving your edits. Wait for the save to finish before switching."
    : hasUnsavedChanges
      ? "You have unsaved edits. Keep working to save them, or discard them and join."
      : "";
  return {
    ownerWarning,
    draftWarning,
    confirmLabel: hasUnsavedChanges ? "Discard drafts and join as Viewer" : "Join as Viewer",
  };
}

export function ViewerJoinDialog({
  prompt, hasUnsavedChanges, saving, joining, error, onCancel, onConfirm, portalContainer,
}) {
  if (!prompt) return null;
  const { ownerWarning, draftWarning, confirmLabel } = getViewerJoinMessage({
    owner: prompt.owner, hasUnsavedChanges, saving,
  });
  return (
    <Dialog open onOpenChange={(open, details) => {
      if (open) return;
      if (joining) details?.cancel?.();
      else onCancel();
    }}>
      <DialogPopup
        title="Join as Viewer"
        description={`Open universe ${formatRoomCode(prompt.input.roomCode)} with read-only access.`}
        container={portalContainer}
        showClose={!joining}
        footer={(
          <>
            <Button variant="ghost" disabled={joining} onClick={onCancel}>
              {hasUnsavedChanges || saving ? "Keep working" : "Cancel"}
            </Button>
            <Button
              variant={hasUnsavedChanges ? "danger" : "primary"}
              disabled={joining || saving}
              onClick={onConfirm}
            >
              {joining ? "Joining…" : confirmLabel}
            </Button>
          </>
        )}
      >
        {ownerWarning ? <p>{ownerWarning}</p> : null}
        {draftWarning ? <p role="status">{draftWarning}</p> : null}
        {error ? <p role="alert" className="entry-error">{error}</p> : null}
      </DialogPopup>
    </Dialog>
  );
}
