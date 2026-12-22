export function entryNavigation() {
  return { screen: "entry", universeId: null, galaxyId: null, systemId: null };
}

export function getNavigationContext(hierarchy, navigation) {
  const universe = hierarchy.universe.id === navigation.universeId ? hierarchy.universe : null;
  const galaxies = universe ? hierarchy.galaxies.filter((galaxy) => galaxy.universeId === universe.id) : [];
  const galaxy = galaxies.find((record) => record.id === navigation.galaxyId) ?? null;
  const systems = galaxy ? hierarchy.systems.filter((system) => system.galaxyId === galaxy.id) : [];
  const system = systems.find((record) => record.id === navigation.systemId) ?? null;
  return { universe, galaxies, galaxy, systems, system };
}

// Resolve IDs through their parents so invalid destinations fall back to the nearest valid screen.
function resolveNavigation(hierarchy, selection) {
  const { universe, galaxy, system } = getNavigationContext(hierarchy, selection);
  return {
    screen: system ? "system" : galaxy ? "galaxy" : universe ? "universe" : "entry",
    universeId: universe?.id ?? null,
    galaxyId: galaxy?.id ?? null,
    systemId: system?.id ?? null,
  };
}

export function navigate(hierarchy, navigation, action) {
  const current = resolveNavigation(hierarchy, navigation);
  switch (action.type) {
    case "enter":
      return resolveNavigation(hierarchy, { universeId: hierarchy.universe.id });
    case "open-galaxy":
      return resolveNavigation(hierarchy, { universeId: current.universeId, galaxyId: action.id });
    case "open-system":
      return resolveNavigation(hierarchy, { ...current, systemId: action.id });
    case "back":
      if (current.systemId) return resolveNavigation(hierarchy, { ...current, systemId: null });
      if (current.galaxyId) return resolveNavigation(hierarchy, { ...current, galaxyId: null });
      return entryNavigation();
    default:
      return current;
  }
}
