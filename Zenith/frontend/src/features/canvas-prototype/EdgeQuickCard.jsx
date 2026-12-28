import { useState } from "react";
import { NodeToolbar, Position, useStore, useViewport } from "@xyflow/react";
import { Trash2, X } from "lucide-react";
import { LIMITS } from "../../api/index.js";
import { STAR_HEIGHT, STAR_WIDTH } from "./flow-nodes.js";

function parseAndValidateTags(raw) {
  const seen = new Set();
  const parsed = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (trimmed.length > LIMITS.MAX_TAG_LENGTH) {
      return {
        ok: false,
        error: `Each tag must be ${LIMITS.MAX_TAG_LENGTH} characters or fewer.`,
      };
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      parsed.push(trimmed);
    }
  }
  if (parsed.length > LIMITS.MAX_TAGS) {
    return {
      ok: false,
      error: `Use at most ${LIMITS.MAX_TAGS} unique tags.`,
    };
  }
  return { ok: true, tags: parsed };
}

export function EdgeQuickCard({ edge, sourceName, targetStar, canEdit, onSave, onClose, onRemove }) {
  const [label, setLabel] = useState(edge.label ?? "");
  const [tags, setTags] = useState((edge.tags ?? []).join(", "));
  const [tagError, setTagError] = useState("");
  const { x, y, zoom } = useViewport();
  const canvasWidth = useStore((state) => state.width);
  const canvasHeight = useStore((state) => state.height);
  const left = targetStar.position.x * zoom + x;
  const right = left + STAR_WIDTH * zoom;
  const top = targetStar.position.y * zoom + y;
  const bottom = top + STAR_HEIGHT * zoom;
  const hasRightSpace = right + 316 <= canvasWidth;
  const hasLeftSpace = left >= 316;
  const position = hasRightSpace ? Position.Right : hasLeftSpace ? Position.Left
    : bottom + 300 <= canvasHeight ? Position.Bottom : Position.Top;
  const isBeside = position === Position.Right || position === Position.Left;
  const anchor = isBeside ? (top + bottom) / 2 : (left + right) / 2;
  const extent = isBeside ? canvasHeight : canvasWidth;
  const align = anchor < extent / 3 ? "start" : anchor > extent * 2 / 3 ? "end" : "center";

  return (
    <NodeToolbar
      nodeId={targetStar.id}
      isVisible
      position={position}
      align={align}
      offset={16}
      className="nodrag nopan nowheel"
      style={{ zIndex: 30 }}
    >
      <section
        className="edge-card"
        aria-label="Connection details"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key !== "Escape") {
            event.stopPropagation();
          }
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "8px",
            marginBottom: "12px",
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: "12.5px",
              fontWeight: 500,
              color: "var(--ink-primary)",
              overflowWrap: "anywhere",
            }}
          >
            {sourceName} — {targetStar.name}
          </p>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            style={{ width: "24px", height: "24px" }}
            aria-label="Dismiss connection details"
            onClick={onClose}
          >
            <X size={13} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        {canEdit ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const checked = parseAndValidateTags(tags);
              if (!checked.ok) {
                setTagError(checked.error);
                return;
              }
              setTagError("");
              onSave({ label, tags: checked.tags });
            }}
          >
            <label htmlFor="edge-label" className="field-label">
              Connection name (optional)
            </label>
            <input
              id="edge-label"
              className="input"
              value={label}
              maxLength={120}
              placeholder="Unnamed connection"
              onChange={(event) => setLabel(event.target.value)}
            />

            <label htmlFor="edge-tags" className="field-label" style={{ marginTop: "12px" }}>
              Tags (optional)
            </label>
            <input
              id="edge-tags"
              className="input"
              value={tags}
              maxLength={600}
              placeholder="team, project"
              aria-describedby={tagError ? "edge-tags-error" : "edge-tags-hint"}
              onChange={(event) => {
                setTags(event.target.value);
                if (tagError) setTagError("");
              }}
            />
            <p id="edge-tags-hint" className="inline-hint">
              Separate up to {LIMITS.MAX_TAGS} unique tags with commas (max {LIMITS.MAX_TAG_LENGTH} chars each).
            </p>
            {tagError ? (
              <p id="edge-tags-error" className="inline-err" role="alert">
                {tagError}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 mt-3">
              <button type="submit" className="btn btn-primary btn-sm">
                Save
              </button>
              <button type="button" className="btn btn-sm" onClick={onClose}>
                Dismiss
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                style={{ marginLeft: "auto" }}
                onClick={onRemove}
              >
                <Trash2 size={12} strokeWidth={1.5} aria-hidden="true" />
                <span>Delete</span>
              </button>
            </div>
          </form>
        ) : (
          <div>
            <dl className="grid gap-2">
              <div>
                <dt className="field-label" style={{ marginBottom: "2px" }}>Connection name</dt>
                <dd style={{ margin: 0, color: "var(--ink-primary)", fontSize: "12.5px" }}>
                  {edge.label || "Unnamed connection"}
                </dd>
              </div>
              <div>
                <dt className="field-label" style={{ marginBottom: "2px" }}>Tags</dt>
                <dd style={{ margin: 0, color: "var(--ink-secondary)", fontSize: "12.5px" }}>
                  {edge.tags?.length ? edge.tags.join(", ") : "No tags"}
                </dd>
              </div>
            </dl>
            <div className="mt-3">
              <button className="btn btn-sm" type="button" onClick={onClose}>
                Dismiss
              </button>
            </div>
          </div>
        )}
      </section>
    </NodeToolbar>
  );
}
