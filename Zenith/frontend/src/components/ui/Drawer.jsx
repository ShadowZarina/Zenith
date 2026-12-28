import { Drawer as BaseDrawer } from "@base-ui/react/drawer";
import { X } from "lucide-react";

function cx(...parts) {
  return parts.filter(Boolean).join(" ");
}

export function Drawer({ swipeDirection = "right", ...props }) {
  return <BaseDrawer.Root swipeDirection={swipeDirection} {...props} />;
}

export function DrawerTrigger(props) {
  return <BaseDrawer.Trigger {...props} />;
}

export function DrawerClose(props) {
  return <BaseDrawer.Close {...props} />;
}

export function DrawerPopup({
  side = "right",
  title,
  description,
  footer,
  headerActions,
  showClose = true,
  showHandle,
  closeLabel = "Close drawer",
  container,
  keepMounted,
  initialFocus,
  finalFocus,
  className = "",
  bodyClassName = "",
  children,
  ref,
  ...props
}) {
  const shouldShowHandle = showHandle ?? side === "bottom";
  const hasHeader = Boolean(title || description || headerActions || showClose);

  return (
    <BaseDrawer.Portal container={container} keepMounted={keepMounted}>
      <BaseDrawer.Backdrop className="ui-drawer-backdrop" />
      <BaseDrawer.Viewport className={cx("ui-drawer-viewport", `side-${side}`)}>
        <BaseDrawer.Popup
          ref={ref}
          initialFocus={initialFocus}
          finalFocus={finalFocus}
          className={cx("drawer", "ui-drawer-popup", `side-${side}`, className)}
          {...props}
        >
          {shouldShowHandle ? (
            <div className="sheet-handle-bar" aria-hidden="true">
              <span className="sheet-handle-pill" />
            </div>
          ) : null}
          {hasHeader ? (
            <div className="dialog-head">
              <div>
                {title ? <BaseDrawer.Title>{title}</BaseDrawer.Title> : null}
                {description ? (
                  <BaseDrawer.Description>{description}</BaseDrawer.Description>
                ) : null}
              </div>
              {(headerActions || showClose) ? (
                <div className="dialog-head-actions">
                  {headerActions}
                  {showClose ? (
                    <BaseDrawer.Close
                      className="btn btn-ghost btn-icon"
                      aria-label={closeLabel}
                    >
                      <X size={15} strokeWidth={1.5} aria-hidden="true" />
                    </BaseDrawer.Close>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          <BaseDrawer.Content className={cx("dialog-body", bodyClassName)}>
            {children}
          </BaseDrawer.Content>
          {footer ? <div className="dialog-foot">{footer}</div> : null}
        </BaseDrawer.Popup>
      </BaseDrawer.Viewport>
    </BaseDrawer.Portal>
  );
}
