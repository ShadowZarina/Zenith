import { Switch as BaseSwitch } from "@base-ui/react/switch";

function cx(...parts) {
  return parts.filter(Boolean).join(" ");
}

export function Switch({ className = "", ref, ...props }) {
  return (
    <BaseSwitch.Root ref={ref} className={cx("switch-btn", className)} {...props}>
      <BaseSwitch.Thumb className="switch-thumb" />
    </BaseSwitch.Root>
  );
}
