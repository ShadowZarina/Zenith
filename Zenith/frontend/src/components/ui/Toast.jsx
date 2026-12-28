import { Toast as BaseToast } from "@base-ui/react/toast";
import { X } from "lucide-react";

const DOT_CLASS = {
  ok: "sage",
  warn: "amber",
  error: "rose",
  err: "rose",
  default: "iris",
};

export const useToastManager = BaseToast.useToastManager;

export function ToastProvider({ timeout = 4200, limit = 4, toastManager, children }) {
  return (
    <BaseToast.Provider timeout={timeout} limit={limit} toastManager={toastManager}>
      {children}
    </BaseToast.Provider>
  );
}

export function ToastViewport({ container, showClose = false }) {
  const { toasts } = useToastManager();

  return (
    <BaseToast.Portal container={container}>
      <BaseToast.Viewport className="toast-region ui-toast-viewport">
        {toasts.map((toast) => {
          const dotTone = DOT_CLASS[toast.type] ?? DOT_CLASS.default;
          const hasAction = Boolean(toast.actionProps?.children);

          return (
            <BaseToast.Root
              key={toast.id}
              toast={toast}
              swipeDirection={["up", "right"]}
              className="toast ui-toast-root"
            >
              <BaseToast.Content className="ui-toast-content">
                <span className={`pill-dot ${dotTone}`} aria-hidden="true" />
                <div className="ui-toast-text">
                  {toast.title ? (
                    <BaseToast.Title className="ui-toast-title" />
                  ) : null}
                  {toast.description ? (
                    <BaseToast.Description className="ui-toast-description" />
                  ) : null}
                </div>
                {hasAction ? (
                  <BaseToast.Action className="ui-toast-action" />
                ) : null}
                {showClose ? (
                  <BaseToast.Close
                    className="ui-toast-close"
                    aria-label="Dismiss notification"
                  >
                    <X size={13} strokeWidth={1.5} aria-hidden="true" />
                  </BaseToast.Close>
                ) : null}
              </BaseToast.Content>
            </BaseToast.Root>
          );
        })}
      </BaseToast.Viewport>
    </BaseToast.Portal>
  );
}
