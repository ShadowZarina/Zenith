import { useEffect, useId, useRef, useState } from "react";
import { Check, Copy, Download } from "lucide-react";
import { Button, Dialog, DialogPopup } from "../../components/ui/index.js";
import { formatRoomCode } from "../../api/index.js";

function sanitizeFilename(name) {
  const cleaned = String(name || "zenith-universe")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return cleaned || "zenith-universe";
}

function buildBackupText(custody) {
  const roomCode = formatRoomCode(custody.roomCode);
  const lines = [
    custody.isRecovery ? "ZENITH — ROTATED UNIVERSE CREDENTIALS" : "ZENITH — UNIVERSE CREDENTIALS",
    `Universe: ${custody.universeName || "Untitled universe"}`,
    `Room code: ${roomCode}`,
    `Owner key: ${custody.ownerKey}`,
  ];
  if (custody.viewerKey) {
    lines.push(`Viewer key: ${custody.viewerKey}`);
  }
  if (custody.recovery?.kind === "code" && custody.recovery.code) {
    lines.push(`Recovery code: ${custody.recovery.code}`);
  } else if (custody.recovery?.kind === "password") {
    lines.push("Recovery password: (chosen by you — not stored or echoed here)");
  }
  lines.push("");
  lines.push(`Saved at: ${new Date().toISOString()}`);
  lines.push("Store this file somewhere private. Zenith does not display these keys again.");
  return `${lines.join("\n")}\n`;
}

export function CustodyModal({
  open,
  custody,
  onAcknowledge,
  portalContainer,
}) {
  const idPrefix = useId();
  const checkboxId = `${idPrefix}-saved`;
  const reminderId = `${idPrefix}-reminder`;

  const copyTimerRef = useRef(null);
  const shakeTimerRef = useRef(null);

  const [saved, setSaved] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [copyError, setCopyError] = useState("");
  const [gateShaking, setGateShaking] = useState(false);
  const [escapeReminder, setEscapeReminder] = useState(false);

  useEffect(() => {
    if (open) {
      setSaved(false);
      setCopiedId(null);
      setCopyError("");
      setGateShaking(false);
      setEscapeReminder(false);
    }
  }, [open, custody?.roomCode, custody?.ownerKey]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
    };
  }, []);

  function triggerGateReminder() {
    setEscapeReminder(true);
    if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
    setGateShaking(false);
    requestAnimationFrame(() => {
      setGateShaking(true);
      shakeTimerRef.current = setTimeout(() => {
        setGateShaking(false);
      }, 360);
    });
  }

  async function handleCopy(id, value) {
    setCopyError("");
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setCopyError("Clipboard access was blocked. Select the key text above to copy it manually.");
    }
  }

  function handleDownload() {
    if (!custody) return;
    const content = buildBackupText(custody);
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${sanitizeFilename(custody.universeName)}-keys.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  const formattedRoomCode = custody?.roomCode ? formatRoomCode(custody.roomCode) : "";
  const secretRows = custody
    ? [
      { id: "roomCode", label: "Room code", value: formattedRoomCode },
      { id: "ownerKey", label: "Owner key", value: custody.ownerKey },
      ...(custody.viewerKey
        ? [{ id: "viewerKey", label: "Viewer key", value: custody.viewerKey }]
        : []),
      ...(custody.recovery?.kind === "code" && custody.recovery.code
        ? [{ id: "recoveryCode", label: "Recovery code", value: custody.recovery.code }]
        : []),
    ].filter((row) => Boolean(row.value))
    : [];

  return (
    <Dialog
      open={Boolean(open && custody)}
      disablePointerDismissal={true}
      onOpenChange={(nextOpen, eventDetails) => {
        if (!nextOpen) {
          if (saved) {
            onAcknowledge?.();
          } else {
            eventDetails?.cancel?.();
            triggerGateReminder();
          }
        }
      }}
    >
      <DialogPopup
        title={custody?.isRecovery ? "Save your rotated keys" : "Save your universe keys"}
        description={
          custody?.isRecovery
            ? `Access for "${custody?.universeName || "your universe"}" has been rotated. These new keys are shown once.`
            : `Store these keys for "${custody?.universeName || "your universe"}" now. They are shown only once.`
        }
        showClose={false}
        container={portalContainer}
        footer={(
          <>
            <Button onClick={handleDownload}>
              <Download size={14} strokeWidth={1.5} aria-hidden="true" />
              Download backup (.txt)
            </Button>
            <Button
              variant="primary"
              disabled={!saved}
              onClick={() => onAcknowledge?.()}
            >
              Continue to universe
            </Button>
          </>
        )}
      >
        {secretRows.map((row) => {
          const isCopied = copiedId === row.id;
          return (
            <div key={row.id} className="secret-box">
              <div className="field-label" style={{ marginBottom: 0 }}>
                <span>{row.label}</span>
              </div>
              <div className="secret-box-row">
                <code className="secret-value">{row.value}</code>
                <Button
                  size="sm"
                  onClick={() => handleCopy(row.id, row.value)}
                  aria-label={isCopied ? `${row.label} copied` : `Copy ${row.label}`}
                >
                  {isCopied ? (
                    <Check size={13} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <Copy size={13} strokeWidth={1.5} aria-hidden="true" />
                  )}
                  {isCopied ? "Copied" : "Copy"}
                </Button>
              </div>
            </div>
          );
        })}

        {custody?.recovery?.kind === "password" ? (
          <div className="secret-box">
            <div className="field-label" style={{ marginBottom: 0 }}>
              <span>Recovery password</span>
            </div>
            <p style={{ margin: 0, fontSize: "12px", lineHeight: 1.5, color: "var(--ink-muted)" }}>
              Your chosen recovery password is not echoed back here. Keep it somewhere safe — it cannot be retrieved later.
            </p>
          </div>
        ) : null}

        {copyError ? (
          <div className="entry-error" role="alert">
            {copyError}
          </div>
        ) : null}

        <div>
          <label
            htmlFor={checkboxId}
            className={`check-gate${gateShaking ? " is-shaking" : ""}`}
          >
            <input
              id={checkboxId}
              type="checkbox"
              checked={saved}
              onChange={(event) => {
                setSaved(event.target.checked);
                if (event.target.checked && escapeReminder) {
                  setEscapeReminder(false);
                }
              }}
              aria-describedby={escapeReminder ? reminderId : undefined}
            />
            <span>
              I saved these safely
              <span
                style={{
                  display: "block",
                  fontSize: "11.5px",
                  color: "var(--ink-muted)",
                  marginTop: "2px",
                }}
              >
                Required before leaving this screen so you do not lose access.
              </span>
            </span>
          </label>
          {escapeReminder && !saved ? (
            <p id={reminderId} className="inline-err" role="alert">
              Check &ldquo;I saved these safely&rdquo; before continuing.
            </p>
          ) : null}
        </div>
      </DialogPopup>
    </Dialog>
  );
}
