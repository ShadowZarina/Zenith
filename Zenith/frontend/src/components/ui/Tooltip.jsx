import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";

function cx(...parts) {
  return parts.filter(Boolean).join(" ");
}

export function TooltipProvider({ delay = 360, closeDelay = 80, timeout = 400, children }) {
  return (
    <BaseTooltip.Provider delay={delay} closeDelay={closeDelay} timeout={timeout}>
      {children}
    </BaseTooltip.Provider>
  );
}

export function Tooltip(props) {
  return <BaseTooltip.Root {...props} />;
}

export function TooltipTrigger(props) {
  return <BaseTooltip.Trigger {...props} />;
}

export function TooltipContent({
  side = "top",
  align = "center",
  sideOffset = 6,
  alignOffset = 0,
  collisionPadding = 8,
  anchor,
  container,
  className = "",
  children,
  ref,
  ...props
}) {
  return (
    <BaseTooltip.Portal container={container}>
      <BaseTooltip.Positioner
        side={side}
        align={align}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        collisionPadding={collisionPadding}
        anchor={anchor}
        className="ui-tooltip-positioner"
      >
        <BaseTooltip.Popup
          ref={ref}
          className={cx("ui-tooltip-popup", className)}
          {...props}
        >
          {children}
        </BaseTooltip.Popup>
      </BaseTooltip.Positioner>
    </BaseTooltip.Portal>
  );
}
