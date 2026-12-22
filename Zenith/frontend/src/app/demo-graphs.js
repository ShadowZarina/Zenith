import { graphReducer } from "../features/canvas-prototype/graph/graph.js";
import { createSeedGraph } from "../features/canvas-prototype/graph/fixtures.js";
import { demoGraphSpecs, demoHierarchy } from "./demo-fixtures.js";
import { demoModes, getDemoPermissions } from "./demo-permissions.js";
import { entryNavigation, navigate } from "./navigation.js";

export function createDemoGraphs() {
  return Object.fromEntries(demoHierarchy.systems.map((system) => {
    const { prefix, count } = demoGraphSpecs[system.id];
    const seed = createSeedGraph();
    return [system.id, {
      stars: seed.stars.slice(0, count).map((star, index) => ({
        ...star,
        id: `${system.id}-${star.id}`,
        name: `${prefix} ${String.fromCharCode(65 + index)}`,
        galaxyId: system.galaxyId,
        systemId: system.id,
      })),
      connections: [],
    }];
  }));
}

export function reduceSystemGraph(graphs, systemId, action) {
  if (!Object.hasOwn(graphs, systemId)) return graphs;
  const current = graphs[systemId];
  const updated = graphReducer(current, action);
  return updated === current ? graphs : { ...graphs, [systemId]: updated };
}

export function createDemoSession() {
  return { navigation: entryNavigation(), mode: "sandbox", graphs: createDemoGraphs() };
}

export function demoSessionReducer(state, action) {
  switch (action.type) {
    case "navigate": {
      const navigation = navigate(demoHierarchy, state.navigation, action.destination);
      if (state.navigation.screen === "entry" && navigation.screen === "universe") {
        return { ...createDemoSession(), navigation };
      }
      return { ...state, navigation };
    }
    case "set-mode":
      if (state.navigation.screen === "entry" || !demoModes.includes(action.mode) || action.mode === state.mode) return state;
      return { ...state, mode: action.mode };
    case "graph": {
      if (state.navigation.screen !== "system" || action.systemId !== state.navigation.systemId) return state;
      if (action.mode !== state.mode || !getDemoPermissions(state.mode).canEdit) return state;
      const graphs = reduceSystemGraph(state.graphs, action.systemId, action.graphAction);
      return graphs === state.graphs ? state : { ...state, graphs };
    }
    default:
      return state;
  }
}
