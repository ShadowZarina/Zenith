import { useEffect, useState } from "react";
import { Handle, NodeToolbar, Position, useUpdateNodeInternals } from "@xyflow/react";
import { Check, Link2, Pencil, SlidersHorizontal, Trash2, X } from "lucide-react";
import { LIMITS, STAR_COLOR_HEX } from "../../api/index.js";
import { useCanvasActions } from "./canvas-context.js";

function resolveSwatchHex(value) {
  if (typeof value === "string" && value.length > 0) {
    return STAR_COLOR_HEX[value] ?? value;
  }
  return STAR_COLOR_HEX.iris;
}

export function StarNode({ id, data, selected }) {
  const actions = useCanvasActions();
  const updateNodeInternals = useUpdateNodeInternals();
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftName, setDraftName] = useState(data.name ?? "");
  const [isHovered, setIsHovered] = useState(false);

  useEffect(() => {
    updateNodeInternals(id);
  }, [id, updateNodeInternals]);

  useEffect(() => {
    if (!selected) {
      setIsRenaming(false);
    }
  }, [selected]);

  const isIsolated = Boolean(actions.isStarIsolated?.(id));
  const isTargetHover = Boolean(data.choosingTarget && !data.isSource && isHovered);
  const swatchHex = resolveSwatchHex(actions.getStarColor?.(id));

  const showInspect = Boolean(actions.showInspectInToolbar && actions.inspectStar);
  const showEditControls = Boolean(actions.canEdit);
  const showToolbar = Boolean(
    selected &&
    !data.isSource &&
    !data.choosingTarget &&
    !actions.hideNodeToolbar &&
    !actions.hasOpenEdgeCard &&
    (showInspect || showEditControls),
  );

  function startRename() {
    setDraftName(data.name ?? "");
    setIsRenaming(true);
  }

  function cancelRename() {
    setDraftName(data.name ?? "");
    setIsRenaming(false);
  }

  function commitRename(event) {
    event.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) return;
    actions.renameStar?.({ id, name: trimmed });
    setIsRenaming(false);
  }

  function handleLabelClick(event) {
    event.stopPropagation();
    actions.selectStar(id);
  }

  const nodeClass = [
    "star-node",
    selected ? "is-selected" : "",
    data.isSource ? "is-source" : "",
    isIsolated ? "is-isolated" : "",
    isTargetHover ? "is-target-hover" : "",
  ].filter(Boolean).join(" ");

  return (
    <div
      className={nodeClass}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <Handle id="in" className="star-center-handle" type="target" position={Position.Left} isConnectable={false} />

      {showToolbar && (
        <NodeToolbar
          isVisible
          position={Position.Top}
          align="center"
          offset={10}
          className="nodrag nopan nowheel"
        >
          <div
            className="node-toolbar nodrag nopan nowheel"
            role="toolbar"
            aria-label={`Actions for ${data.name}`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
          >
            {isRenaming ? (
              <form
                className="node-toolbar-rename"
                onSubmit={commitRename}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Escape") {
                    event.preventDefault();
                    cancelRename();
                  }
                }}
              >
                <input
                  className="input"
                  value={draftName}
                  maxLength={LIMITS.MAX_NAME_LENGTH}
                  autoFocus
                  aria-label="Star name"
                  onChange={(event) => setDraftName(event.target.value)}
                />
                <button type="submit" aria-label="Save name" title="Save name" disabled={!draftName.trim()}>
                  <Check size={13} strokeWidth={1.5} aria-hidden="true" />
                </button>
                <button type="button" aria-label="Cancel rename" title="Cancel" onClick={cancelRename}>
                  <X size={13} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </form>
            ) : (
              <>
                {showInspect && (
                  <button
                    type="button"
                    aria-label={`Inspect ${data.name}`}
                    onClick={() => actions.inspectStar?.(id)}
                  >
                    <SlidersHorizontal size={13} strokeWidth={1.5} aria-hidden="true" />
                    <span>Inspect</span>
                  </button>
                )}

                {showInspect && showEditControls && <span className="tb-sep" aria-hidden="true" />}

                {showEditControls && (
                  <>
                    <button
                      type="button"
                      aria-label={`Connect from ${data.name}`}
                      onClick={() => actions.startConnection(id)}
                    >
                      <Link2 size={13} strokeWidth={1.5} aria-hidden="true" />
                      <span>Connect</span>
                    </button>

                    {actions.renameStar && (
                      <button
                        type="button"
                        aria-label={`Rename ${data.name}`}
                        onClick={startRename}
                      >
                        <Pencil size={13} strokeWidth={1.5} aria-hidden="true" />
                        <span>Rename</span>
                      </button>
                    )}

                    {actions.removeStar && (
                      <>
                        <span className="tb-sep" aria-hidden="true" />
                        <button
                          type="button"
                          className="is-danger"
                          aria-label={`Delete ${data.name}`}
                          title="Delete star"
                          onClick={() => actions.removeStar?.(id)}
                        >
                          <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </NodeToolbar>
      )}

      <div
        className="star-sprite"
        data-sprite-slot="star"
        style={isTargetHover ? {
          borderStyle: "solid",
          borderColor: "var(--accent-aurora)",
          backgroundColor: "rgba(124, 192, 181, 0.12)",
        } : undefined}
      >
        {data.isSource && (
          <span className="star-source-badge" aria-hidden="true">SOURCE</span>
        )}
        <span
          className="star-slot-swatch"
          style={{ backgroundColor: swatchHex }}
          aria-hidden="true"
        />
        <span className="star-slot-tag" aria-hidden="true">STAR</span>
      </div>

      <span
        className="star-label nodrag nopan"
        style={{
          pointerEvents: "auto",
          maxWidth: "140px",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
        title={data.name}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={handleLabelClick}
      >
        {data.name}
      </span>

      <Handle id="out" className="star-center-handle" type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}
