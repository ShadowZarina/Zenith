import { Menu as BaseMenu } from "@base-ui/react/menu";

function cx(...parts) {
  return parts.filter(Boolean).join(" ");
}

export function Menu(props) {
  return <BaseMenu.Root {...props} />;
}

export function MenuTrigger(props) {
  return <BaseMenu.Trigger {...props} />;
}

export function MenuContent({
  side = "bottom",
  align = "start",
  sideOffset = 6,
  alignOffset = 0,
  collisionPadding = 8,
  collisionAvoidance,
  anchor,
  positionMethod,
  container,
  keepMounted,
  className = "",
  children,
  ref,
  ...props
}) {
  return (
    <BaseMenu.Portal container={container} keepMounted={keepMounted}>
      <BaseMenu.Positioner
        className="ui-menu-positioner"
        side={side}
        align={align}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        collisionPadding={collisionPadding}
        collisionAvoidance={collisionAvoidance}
        anchor={anchor}
        positionMethod={positionMethod}
      >
        <BaseMenu.Popup
          ref={ref}
          className={cx("ctx-menu", "ui-menu-popup", className)}
          {...props}
        >
          {children}
        </BaseMenu.Popup>
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

export function MenuItem({ danger = false, className = "", ref, ...props }) {
  return (
    <BaseMenu.Item
      ref={ref}
      className={cx("ui-menu-item", danger && "is-danger", className)}
      {...props}
    />
  );
}

export function MenuSeparator({ className = "", ...props }) {
  return <BaseMenu.Separator className={cx("ctx-sep", className)} {...props} />;
}

export function MenuGroup(props) {
  return <BaseMenu.Group {...props} />;
}

export function MenuGroupLabel({ className = "", ...props }) {
  return (
    <BaseMenu.GroupLabel
      className={cx("cmd-group-label", "ui-menu-group-label", className)}
      {...props}
    />
  );
}
