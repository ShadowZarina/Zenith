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
  onCreateUniverse,
  onRecoverAccess,
  onCreateSuccess,
  onRecoverSuccess,
  onAcknowledgeCustody,
  resumableSession = null,
  onResumeSession,
  createOpen: controlledCreateOpen,
  onCreateOpenChange,
  recoverOpen: controlledRecoverOpen,
  onRecoverOpenChange,
  sampleCredentials = null,
  portalContainer,
  backendState = "ready",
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
        <div className="entry-medallion-wrap">
          <div className="medallion" data-sprite-slot="medallion" aria-hidden="true">
            <svg width="34" height="34" viewBox="0 0 36 36" fill="none" aria-hidden="true">
              <circle cx="18" cy="18" r="14" stroke="#9ac0ec" strokeOpacity="0.36" strokeWidth="0.9" />
              <path d="M18 4l9.5 14L18 32 8.5 18Z" stroke="#c96b7c" strokeOpacity="0.5" strokeWidth="0.9" />
              <circle cx="18" cy="18" r="4.6" stroke="#7cc0b5" strokeOpacity="0.55" strokeWidth="1" />
              <circle cx="18" cy="18" r="2.2" fill="#cfc4f0" />
              <circle cx="18" cy="18" r="0.9" fill="#f5f6fc" />
              <path
                d="M18 2v4M18 30v4M2 18h4M30 18h4"
                stroke="#b9b0e4"
                strokeOpacity="0.7"
                strokeWidth="1.1"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <span className="masthead-rule">Room-key chart · No accounts</span>
        </div>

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

        <JoinCard
          onJoin={onJoin}
          sampleCredentials={sampleCredentials}
        />

        {resumableSession?.universe?.name && onResumeSession ? (
          <div style={{ display: "flex", justifyContent: "center" }}>
            <Button variant="ghost" onClick={onResumeSession}>
              {`Resume "${resumableSession.universe.name}" (${resumableSession.role})`}
            </Button>
          </div>
        ) : null}

        <div className="entry-actions-row">
          <Button variant="ghost" onClick={onExploreSandbox}>
            Explore Sandbox
          </Button>
          <Button onClick={() => setCreateOpen(true)}>
            Create Universe
          </Button>
          <Button variant="ghost" onClick={() => setRecoverOpen(true)}>
            Recover Access
          </Button>
        </div>
      </div>

      <CreateUniverseDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreateUniverse={handleCreateUniverse}
        portalContainer={portalContainer}
      />

      <RecoverAccessDialog
        open={recoverOpen}
        onOpenChange={setRecoverOpen}
        onRecoverAccess={handleRecoverAccess}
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
