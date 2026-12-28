import { useState } from "react";
import { BaseEdge, EdgeLabelRenderer, getStraightPath } from "@xyflow/react";
import { X } from "lucide-react";
import { useCanvasActions } from "./canvas-context.js";

export function ConnectionEdge(props) {
  const actions = useCanvasActions();
  const [hovered, setHovered] = useState(false);
  const [path, labelX, labelY] = getStraightPath(props);

  const isIncident = Boolean(props.data?.isIncident);
  const trimmedLabel = typeof props.label === "string" ? props.label.trim() : "";

  const stroke = props.selected
    ? "var(--accent-nexus)"
    : hovered
      ? "rgba(185, 176, 228, 0.7)"
      : isIncident
        ? "rgba(124, 192, 181, 0.54)"
        : "rgba(214, 222, 245, 0.22)";

  const strokeWidth = props.selected ? 2 : hovered ? 1.75 : isIncident ? 1.5 : 1.25;

  const groupClass = [
    "connection-edge",
    "edge-group",
    props.selected ? "is-selected" : "",
    isIncident ? "is-incident" : "",
  ].filter(Boolean).join(" ");

  return (
    <>
      <g
        className={groupClass}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <BaseEdge
          id={props.id}
          path={path}
          interactionWidth={24}
          style={{
            stroke,
            strokeWidth,
            fill: "none",
            transition: "stroke 140ms, stroke-width 140ms",
          }}
        />
        {actions.canEdit && (
          <foreignObject
            x={labelX - 12}
            y={labelY - (trimmedLabel ? 36 : 12)}
            width={24}
            height={24}
          >
            <button
              type="button"
              className="edge-delete nodrag nopan"
              aria-label="Delete connection"
              title="Delete connection"
              style={{
                width: "24px",
                height: "24px",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: "6px",
                border: "1px solid var(--border-strong)",
                background: "rgba(21, 24, 34, 0.94)",
                color: "var(--ink-secondary)",
                boxShadow: "var(--shadow-sm)",
                opacity: hovered || props.selected ? 1 : undefined,
                pointerEvents: hovered || props.selected ? "all" : undefined,
              }}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                actions.removeConnection(props.id);
              }}
            >
              <X size={12} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </foreignObject>
        )}
      </g>

      {trimmedLabel.length > 0 && (
        <EdgeLabelRenderer>
          <button
            type="button"
            className={`edge-pill nodrag nopan${props.selected ? " is-selected" : ""}`}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: "all",
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              actions.selectEdge?.(props.id);
            }}
            onDoubleClick={(event) => {
              event.stopPropagation();
              actions.openEdgeCard?.(props.id);
            }}
          >
            {trimmedLabel}
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
