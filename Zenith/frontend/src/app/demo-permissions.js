export const demoModeLabels = {
  sandbox: "Sandbox",
  owner: "Simulated owner",
  viewer: "Simulated viewer",
};

export const demoModes = Object.keys(demoModeLabels);

export function getDemoPermissions(mode) {
  return {
    canEdit: mode === "sandbox" || mode === "owner",
    canManageAccess: mode === "owner",
  };
}
