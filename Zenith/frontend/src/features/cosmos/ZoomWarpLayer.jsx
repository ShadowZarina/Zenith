import { useEffect, useRef, useState } from "react";

const WARP_DURATION_MS = 280;

/**
 * Origin-pinned space-travel zoom transition wrapper shared by outer cosmic levels.
 * Honors `prefers-reduced-motion` via global stylesheet rules.
 */
export function ZoomWarpLayer({ levelKey, direction = null, origin = null, children }) {
  const hasMounted = useRef(false);
  const [animClass, setAnimClass] = useState("");

  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true;
      return;
    }
    if (direction !== "in" && direction !== "out") {
      setAnimClass("");
      return;
    }

    const nextClass = direction === "in" ? "warp-enter-in" : "warp-enter-out";
    setAnimClass(nextClass);

    const timer = window.setTimeout(() => {
      setAnimClass((current) => (current === nextClass ? "" : current));
    }, WARP_DURATION_MS);

    return () => window.clearTimeout(timer);
  }, [levelKey, direction]);

  const xPct = typeof origin?.xPct === "number" ? `${origin.xPct.toFixed(1)}%` : "50%";
  const yPct = typeof origin?.yPct === "number" ? `${origin.yPct.toFixed(1)}%` : "50%";

  return (
    <div
      key={levelKey}
      className={`canvas-warp-layer${animClass ? ` ${animClass}` : ""}`}
      style={{ "--warp-ox": xPct, "--warp-oy": yPct }}
    >
      {children}
    </div>
  );
}
