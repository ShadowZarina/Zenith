import { useCallback, useReducer } from "react";
import { CanvasPrototype } from "../features/canvas-prototype/CanvasPrototype.jsx";
import { EntryAccessPlaceholders, HierarchyManagementPlaceholder, OwnerAccessPlaceholder } from "./AccessPlaceholders.jsx";
import { demoHierarchy } from "./demo-fixtures.js";
import { createDemoSession, demoSessionReducer } from "./demo-graphs.js";
import { demoModeLabels, demoModes, getDemoPermissions } from "./demo-permissions.js";
import { EntryView, GalaxyView, UniverseView } from "./HierarchyViews.jsx";
import { getNavigationContext } from "./navigation.js";
import { SessionStatus, StarInspector } from "./StatusPlaceholders.jsx";

export function App() {
  const [{ navigation, mode, graphs }, dispatch] = useReducer(demoSessionReducer, undefined, createDemoSession);
  const { universe, galaxies, galaxy, systems, system } = getNavigationContext(demoHierarchy, navigation);
  const { canEdit, canManageAccess } = getDemoPermissions(mode);
  const go = (type, id) => dispatch({ type: "navigate", destination: { type, id } });
  const dispatchGraph = useCallback((graphAction) => {
    dispatch({ type: "graph", systemId: navigation.systemId, mode, graphAction });
  }, [navigation.systemId, mode]);

  return (
    <div className={`zenith-shell${system ? " is-system" : ""}`}>
      <header className="zenith-header">
        <h1>Zenith</h1>
        {universe && <button onClick={() => go("back")}>Back to {system ? galaxy.name : galaxy ? universe.name : "entry"}</button>}
        {universe && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Simulated role preview">
            <span>Demo mode</span>
            {demoModes.map((option) => (
              <button key={option} aria-pressed={mode === option} onClick={() => dispatch({ type: "set-mode", mode: option })}>
                {demoModeLabels[option]}
              </button>
            ))}
          </div>
        )}
      </header>
      <main className={system ? "zenith-system" : undefined}>
        {!universe && (
          <EntryView onEnter={() => go("enter")}>
            <EntryAccessPlaceholders />
          </EntryView>
        )}
        {universe && !galaxy && (
          <UniverseView universe={universe} galaxies={galaxies} onOpenGalaxy={(id) => go("open-galaxy", id)}>
            <HierarchyManagementPlaceholder level="universe" canEdit={canEdit} />
            <OwnerAccessPlaceholder canManageAccess={canManageAccess} />
          </UniverseView>
        )}
        {galaxy && !system && (
          <GalaxyView universe={universe} galaxy={galaxy} systems={systems} onOpenSystem={(id) => go("open-system", id)}>
            <HierarchyManagementPlaceholder level="galaxy" canEdit={canEdit} />
          </GalaxyView>
        )}
        {system && (
          <CanvasPrototype key={`${system.id}:${mode}`} system={system} navigationContext={{ universe, galaxy }}
            graph={graphs[system.id]} dispatchGraph={dispatchGraph} canEdit={canEdit}
            renderStarInspector={(star) => <StarInspector star={star} />} />
        )}
      </main>
      {universe && <SessionStatus mode={mode} />}
    </div>
  );
}
