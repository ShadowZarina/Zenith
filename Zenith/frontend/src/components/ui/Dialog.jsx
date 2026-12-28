import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";

function cx(...parts) {
  return parts.filter(Boolean).join(" ");
}

export function Dialog(props) {
  return <BaseDialog.Root {...props} />;
}

export function DialogTrigger(props) {
  return <BaseDialog.Trigger {...props} />;
}

export function DialogClose(props) {
  return <BaseDialog.Close {...props} />;
}

export function DialogPopup({
  title,
  description,
  footer,
  headerActions,
  wide = false,
  command = false,
  showClose = true,
  closeLabel = "Close dialog",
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
  const hasHeader = Boolean(title || description || headerActions || (!command && showClose));

  return (
    <BaseDialog.Portal container={container} keepMounted={keepMounted}>
      <BaseDialog.Backdrop className="ui-dialog-backdrop" />
      <BaseDialog.Viewport className={cx("ui-dialog-viewport", command && "is-command")}>
        <BaseDialog.Popup
          ref={ref}
          initialFocus={initialFocus}
          finalFocus={finalFocus}
          className={cx(
            "dialog",
            "ui-dialog-popup",
            wide && "is-wide",
            command && "cmd-dialog is-command",
            className,
          )}
          {...props}
        >
          {command ? (
            <>
              {title ? (
                <BaseDialog.Title className="sr-only">{title}</BaseDialog.Title>
              ) : null}
              {description ? (
                <BaseDialog.Description className="sr-only">
                  {description}
                </BaseDialog.Description>
              ) : null}
              {children}
            </>
          ) : (
            <>
              {hasHeader ? (
                <div className="dialog-head">
                  <div>
                    {title ? <BaseDialog.Title>{title}</BaseDialog.Title> : null}
                    {description ? (
                      <BaseDialog.Description>{description}</BaseDialog.Description>
                    ) : null}
                  </div>
                  {(headerActions || showClose) ? (
                    <div className="dialog-head-actions">
                      {headerActions}
                      {showClose ? (
                        <BaseDialog.Close
                          className="btn btn-ghost btn-icon"
                          aria-label={closeLabel}
                        >
                          <X size={15} strokeWidth={1.5} aria-hidden="true" />
                        </BaseDialog.Close>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div className={cx("dialog-body", bodyClassName)}>{children}</div>
              {footer ? <div className="dialog-foot">{footer}</div> : null}
            </>
          )}
        </BaseDialog.Popup>
      </BaseDialog.Viewport>
    </BaseDialog.Portal>
  );
}
