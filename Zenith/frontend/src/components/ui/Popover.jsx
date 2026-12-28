import { Popover as BasePopover } from "@base-ui/react/popover";

function cx(...parts) {
  return parts.filter(Boolean).join(" ");
}

export function Popover(props) {
  return <BasePopover.Root {...props} />;
}

export function PopoverTrigger(props) {
  return <BasePopover.Trigger {...props} />;
}

export function PopoverTitle({ className = "", ...props }) {
  return <BasePopover.Title className={cx("popover-title", className)} {...props} />;
}

export function PopoverClose({ className = "", ...props }) {
  return <BasePopover.Close className={cx("ui-popover-close", className)} {...props} />;
}

export function PopoverContent({
  side = "bottom",
  align = "end",
  sideOffset = 6,
  alignOffset = 0,
  collisionPadding = 8,
  collisionAvoidance,
  anchor,
  positionMethod,
  sticky,
  container,
  keepMounted,
  initialFocus,
  finalFocus,
  className = "",
  children,
  ref,
  ...props
}) {
  return (
    <BasePopover.Portal container={container} keepMounted={keepMounted}>
      <BasePopover.Positioner
        className="ui-popover-positioner"
        side={side}
        align={align}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        collisionPadding={collisionPadding}
        collisionAvoidance={collisionAvoidance}
        anchor={anchor}
        positionMethod={positionMethod}
        sticky={sticky}
      >
        <BasePopover.Popup
          ref={ref}
          initialFocus={initialFocus}
          finalFocus={finalFocus}
          className={cx("popover", "ui-popover-popup", className)}
          {...props}
        >
          {children}
        </BasePopover.Popup>
      </BasePopover.Positioner>
    </BasePopover.Portal>
  );
}
