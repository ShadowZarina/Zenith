import { Button as BaseButton } from "@base-ui/react/button";

function cx(...parts) {
  return parts.filter(Boolean).join(" ");
}

const VARIANT_CLASS = {
  default: "",
  primary: "btn-primary",
  ghost: "btn-ghost",
  danger: "btn-danger",
};

const SIZE_CLASS = {
  default: "",
  sm: "btn-sm",
  icon: "btn-icon",
};

export function Button({
  variant = "default",
  size = "default",
  active = false,
  type = "button",
  className = "",
  ref,
  ...props
}) {
  return (
    <BaseButton
      ref={ref}
      type={type}
      className={cx(
        "btn",
        VARIANT_CLASS[variant] ?? "",
        SIZE_CLASS[size] ?? "",
        active && "is-active",
        className,
      )}
      {...props}
    />
  );
}
