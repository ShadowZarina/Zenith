import { useState } from "react";
import { FlaskConical } from "lucide-react";
import { Button } from "../../components/ui/index.js";
import { CreateUniverseDialog } from "./CreateUniverseDialog.jsx";
import { CustodyModal } from "./CustodyModal.jsx";
import { HealthBadge } from "./HealthBadge.jsx";
import { JoinCard } from "./JoinCard.jsx";
import { MarginConstellations } from "./MarginConstellations.jsx";
import { RecoverAccessDialog } from "./RecoverAccessDialog.jsx";

function toCustodyPayload(result, isRecovery) {
  if (!result?.universe || !result?.credentials?.ownerKey) return null;
  return {
    universeName: result.universe.name,
    roomCode: result.universe.roomCode,
    viewerAccess: result.universe.viewerAccess ?? "key",
    ownerKey: result.credentials.ownerKey,
    viewerKey: result.credentials.viewerKey,
    recovery: result.credentials.recovery,
    isRecovery,
  };
}

export function EntryScreen({
  health = null,
  healthChecking = false,
  onRecheckHealth,
  onToggleLab,
  labOpen = false,
  onExploreSandbox,
  onJoin,
  joining = false,
  onCreateUniverse,
  onRecoverAccess,
  onCreateSuccess,
  onRecoverSuccess,
  onAcknowledgeCustody,
  resumableSession = null,
  onResumeSession,
  onCheckSession,
  pendingInvite = null,
  rejoinPrefill = null,
  onClearInvite,
  createOpen: controlledCreateOpen,
  onCreateOpenChange,
  recoverOpen: controlledRecoverOpen,
  onRecoverOpenChange,
  sampleCredentials = null,
  portalContainer,
  backendState = "ready",
  bootError = null,
  bootRetrying = false,
  onRetryBoot,
}) {
  const [internalCreateOpen, setInternalCreateOpen] = useState(false);
  const [internalRecoverOpen, setInternalRecoverOpen] = useState(false);
  const [internalCustody, setInternalCustody] = useState(null);

  const createOpen = controlledCreateOpen !== undefined ? controlledCreateOpen : internalCreateOpen;
  const setCreateOpen = onCreateOpenChange ?? setInternalCreateOpen;
  const recoverOpen = controlledRecoverOpen !== undefined ? controlledRecoverOpen : internalRecoverOpen;
  const setRecoverOpen = onRecoverOpenChange ?? setInternalRecoverOpen;

  async function handleCreateUniverse(payload) {
    const result = await onCreateUniverse?.(payload);
    setCreateOpen(false);
    if (onCreateSuccess) {
      onCreateSuccess(result);
    } else if (result?.credentials) {
      setInternalCustody(toCustodyPayload(result, false));
    }
    return result;
  }

  async function handleRecoverAccess(payload) {
    const result = await onRecoverAccess?.(payload);
    if (onRecoverSuccess) {
      onRecoverSuccess(result);
    } else if (result?.credentials) {
      setInternalCustody(toCustodyPayload(result, true));
    }
    return result;
  }

  function handleAcknowledgeInternal() {
    const finished = internalCustody;
    setInternalCustody(null);
    onAcknowledgeCustody?.(finished);
  }

  return (
    <main className="page-entry" style={{ paddingTop: "60px" }}>
      <MarginConstellations />

      <div
        style={{
          position: "absolute",
          top: "14px",
          right: "16px",
          zIndex: "var(--z-header)",
          display: "flex",
          alignItems: "center",
          gap: "8px",
        }}
      >
        <HealthBadge
          health={health}
          checking={healthChecking}
          onRecheck={onRecheckHealth}
          backendState={backendState}
          portalContainer={portalContainer}
        />
        {onToggleLab ? (
          <Button
            size="icon"
            active={labOpen}
            onClick={onToggleLab}
            aria-label={labOpen ? "Close Lab testbench" : "Open Lab testbench"}
            aria-expanded={labOpen}
            title="Lab testbench"
          >
            <FlaskConical size={15} strokeWidth={1.5} aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      <div className="entry-content">
        <div style={{ display: "flex", flexDirection: "column", gap: "10px", alignItems: "center" }}>
          <h1 className="entry-title">
            <span className="entry-guillemet" aria-hidden="true">«</span>
            Zenith
            <span className="entry-guillemet" aria-hidden="true">»</span>
          </h1>
          <p className="entry-lead">
            A quiet spatial map for ideas, organizations, and constellations — no account required.
          </p>
        </div>

        {bootError ? (
          <div
            role="alert"
            className="entry-error"
            style={{
              width: "100%",
              maxWidth: "420px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0, flex: "1 1 200px" }}>
              <span>{bootError.message || "Could not check your current session with the live API."}</span>
              {bootError.code ? (
                <span className="mono" style={{ fontSize: "10.5px", opacity: 0.8 }}>
                  {bootError.code}
                </span>
              ) : null}
            </div>
            {onRetryBoot ? (
              <Button
                size="sm"
                onClick={onRetryBoot}
                disabled={bootRetrying}
                aria-busy={bootRetrying || undefined}
              >
                {bootRetrying ? "Checking…" : "Retry"}
              </Button>
            ) : null}
          </div>
        ) : null}

        <JoinCard
          onJoin={onJoin}
          onCheckSession={onCheckSession}
          disabled={bootRetrying || joining}
          sampleCredentials={sampleCredentials}
          pendingInvite={pendingInvite}
          rejoinPrefill={rejoinPrefill}
          onClearInvite={onClearInvite}
        />

        {resumableSession?.universe?.name && onResumeSession ? (
          <div style={{ display: "flex", justifyContent: "center" }}>
            <Button variant="ghost" disabled={joining || bootRetrying} onClick={onResumeSession}>
              {`Resume "${resumableSession.universe.name}" (${resumableSession.role === "owner" ? "Editor (owner)" : "Viewer"})`}
            </Button>
          </div>
        ) : null}

        <div className="entry-actions-row">
          <Button variant="ghost" disabled={joining} onClick={onExploreSandbox}>
            Explore Sandbox
          </Button>
          <Button disabled={joining || bootRetrying} onClick={() => setCreateOpen(true)}>
            Create Universe
          </Button>
          <Button variant="ghost" disabled={joining || bootRetrying} onClick={() => setRecoverOpen(true)}>
            Recover Access
          </Button>
        </div>
      </div>

      <CreateUniverseDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreateUniverse={handleCreateUniverse}
          onCheckSession={onCheckSession}
        portalContainer={portalContainer}
      />

      <RecoverAccessDialog
        open={recoverOpen}
        onOpenChange={setRecoverOpen}
        onRecoverAccess={handleRecoverAccess}
          onCheckSession={onCheckSession}
        portalContainer={portalContainer}
      />

      <CustodyModal
        open={Boolean(internalCustody)}
        custody={internalCustody}
        onAcknowledge={handleAcknowledgeInternal}
        portalContainer={portalContainer}
      />
    </main>
  );
}
