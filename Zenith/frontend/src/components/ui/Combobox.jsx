import { useMemo, useRef, useState } from "react";
import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import { X } from "lucide-react";

function cx(...parts) {
  return parts.filter(Boolean).join(" ");
}

export function TagCombobox({
  id,
  value = [],
  onChange,
  suggestions = [],
  maxTags = 12,
  maxLength = 40,
  placeholder = "Add tag…",
  ariaLabel = "Tags",
  disabled = false,
  readOnly = false,
  container,
  className = "",
}) {
  const [inputValue, setInputValue] = useState("");
  const [error, setError] = useState("");
  const anchorRef = useRef(null);
  const highlightedRef = useRef(undefined);

  const availableSuggestions = useMemo(() => {
    const selected = new Set(value);
    const unique = new Set();
    for (const item of suggestions) {
      if (typeof item === "string" && item.length > 0 && !selected.has(item)) {
        unique.add(item);
      }
    }
    return Array.from(unique);
  }, [suggestions, value]);

  function validateTag(candidate) {
    if (value.length >= maxTags) {
      return `Maximum of ${maxTags} tags reached.`;
    }
    if (candidate.length > maxLength) {
      return `Tags must be at most ${maxLength} characters.`;
    }
    if (value.includes(candidate)) {
      return `"${candidate}" is already added.`;
    }
    return "";
  }

  function handleValueChange(nextValues) {
    const unique = Array.from(new Set(nextValues));
    if (unique.length <= value.length) {
      onChange?.(unique);
      setError("");
      return;
    }

    if (unique.length > maxTags) {
      setError(`Maximum of ${maxTags} tags reached.`);
      return;
    }

    const tooLong = unique.find((tag) => !value.includes(tag) && tag.length > maxLength);
    if (tooLong) {
      setError(`Tags must be at most ${maxLength} characters.`);
      return;
    }

    onChange?.(unique);
    setInputValue("");
    setError("");
  }

  function handleInputKeyDown(event) {
    if (disabled || readOnly) return;
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;

    // Let Base UI select an explicitly highlighted suggestion item.
    if (highlightedRef.current !== undefined) {
      setError("");
      return;
    }

    const candidate = inputValue.trim();
    if (!candidate) return;

    event.preventDefault();
    const validationError = validateTag(candidate);
    if (validationError) {
      setError(validationError);
      return;
    }

    onChange?.([...value, candidate]);
    setInputValue("");
    setError("");
  }

  const isLocked = disabled || readOnly;
  const errorId = id ? `${id}-error` : undefined;

  return (
    <div className={className}>
      <BaseCombobox.Root
        multiple
        items={availableSuggestions}
        value={value}
        inputValue={inputValue}
        onInputValueChange={(nextInput) => {
          setInputValue(nextInput);
          if (error) setError("");
        }}
        onValueChange={handleValueChange}
        onItemHighlighted={(itemValue) => {
          highlightedRef.current = itemValue;
        }}
        onOpenChange={(open) => {
          if (!open) highlightedRef.current = undefined;
        }}
        openOnInputClick={availableSuggestions.length > 0 && !isLocked}
        autoHighlight={false}
        disabled={disabled}
        readOnly={readOnly}
      >
        <BaseCombobox.Chips
          ref={anchorRef}
          className={cx("tag-editor", "ui-combobox-chips")}
          onClick={() => {
            if (isLocked) return;
            const input = anchorRef.current?.querySelector("input");
            input?.focus();
          }}
        >
          {value.map((tag) => (
            <BaseCombobox.Chip key={tag} className="tag-chip ui-combobox-chip">
              <span className="ui-combobox-chip-text">{tag}</span>
              {!isLocked ? (
                <BaseCombobox.ChipRemove aria-label={`Remove tag ${tag}`}>
                  <X size={11} strokeWidth={1.75} aria-hidden="true" />
                </BaseCombobox.ChipRemove>
              ) : null}
            </BaseCombobox.Chip>
          ))}
          <BaseCombobox.Input
            id={id}
            aria-label={ariaLabel}
            aria-invalid={error ? true : undefined}
            aria-describedby={error && errorId ? errorId : undefined}
            placeholder={
              isLocked
                ? value.length === 0
                  ? "No tags"
                  : ""
                : value.length >= maxTags
                  ? "Tag limit reached"
                  : placeholder
            }
            disabled={disabled}
            readOnly={readOnly}
            onKeyDown={handleInputKeyDown}
          />
        </BaseCombobox.Chips>

        {availableSuggestions.length > 0 && !isLocked ? (
          <BaseCombobox.Portal container={container}>
            <BaseCombobox.Positioner
              anchor={anchorRef}
              side="bottom"
              align="start"
              sideOffset={6}
              collisionPadding={8}
              className="ui-combobox-positioner"
            >
              <BaseCombobox.Popup className="ui-combobox-popup">
                <BaseCombobox.Empty className="ui-combobox-empty">
                  {inputValue.trim()
                    ? `Press Enter to add "${inputValue.trim()}"`
                    : ""}
                </BaseCombobox.Empty>
                <BaseCombobox.List className="ui-combobox-list">
                  {(tag) => (
                    <BaseCombobox.Item
                      key={tag}
                      value={tag}
                      className="ui-combobox-item"
                    >
                      {tag}
                    </BaseCombobox.Item>
                  )}
                </BaseCombobox.List>
              </BaseCombobox.Popup>
            </BaseCombobox.Positioner>
          </BaseCombobox.Portal>
        ) : null}
      </BaseCombobox.Root>

      {error ? (
        <p id={errorId} className="inline-err" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
