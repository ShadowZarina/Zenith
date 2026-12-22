export function EntryAccessPlaceholders() {
  return (
    <section className="zenith-placeholder" aria-labelledby="access-title">
      <h3 id="access-title">Persistent universe access (placeholder)</h3>
      <p>These actions will be available when the access backend is connected.</p>
      <div className="zenith-actions">
        <button disabled>Create universe</button>
        <button disabled>Join universe</button>
        <button disabled>Recover access</button>
      </div>
    </section>
  );
}

export function OwnerAccessPlaceholder({ canManageAccess }) {
  if (!canManageAccess) return null;

  return (
    <section className="zenith-placeholder" aria-labelledby="owner-access-title">
      <h3 id="owner-access-title">Owner access management (placeholder)</h3>
      <p>Sharing, recovery and universe deletion require the future backend.</p>
      <div className="zenith-actions">
        <button disabled>Manage sharing</button>
        <button disabled>Manage recovery</button>
        <button disabled>Delete universe</button>
      </div>
    </section>
  );
}

export function HierarchyManagementPlaceholder({ level, canEdit }) {
  if (!canEdit) return null;
  const isUniverse = level === "universe";

  return (
    <section className="zenith-placeholder" aria-label={`${isUniverse ? "Galaxy" : "Star system"} management placeholder`}>
      <h3>{isUniverse ? "Galaxy" : "Star system"} management (placeholder)</h3>
      <div className="zenith-actions">
        <button disabled>{isUniverse ? "Create galaxy" : "Create star system"}</button>
      </div>
    </section>
  );
}
