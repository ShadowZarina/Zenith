const editableStarDescription = "Press Enter or Space to select this star. Use the arrow keys to move a selected star. Use the Connect or Link here button to make a connection. Press Escape to clear selection.";
const viewerStarDescription = "Press Enter or Space to inspect this star. Press Escape to clear selection.";

const editableLabels = {
  "node.a11yDescription.default": editableStarDescription,
  "node.a11yDescription.keyboardDisabled": editableStarDescription,
  "edge.a11yDescription.default": "Press Enter or Space to select and inspect this connection. Press Delete or Backspace to remove it, or Escape to clear selection.",
};

const viewerLabels = {
  "node.a11yDescription.default": viewerStarDescription,
  "node.a11yDescription.keyboardDisabled": viewerStarDescription,
  "edge.a11yDescription.default": "Press Enter or Space to inspect this connection. Press Escape to clear selection.",
};

export function getCanvasAriaLabels(canEdit) {
  return canEdit ? editableLabels : viewerLabels;
}

// Handle activation before React Flow's wrapper handler so the controlled
// selection and connection flow have exactly one source of keyboard actions.
export function handleStarKeyboardActivation(event, selectStar) {
  if (event.defaultPrevented || (event.key !== "Enter" && event.key !== " ")) return false;
  const starId = event.target.getAttribute?.("data-zenith-star-id");
  if (!starId) return false;

  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) selectStar(starId);
  return true;
}
