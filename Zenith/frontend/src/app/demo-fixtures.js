export const demoHierarchy = {
  universe: { id: "demo-universe", name: "Demo universe" },
  galaxies: [
    { id: "school", universeId: "demo-universe", name: "School organizations" },
    { id: "personal", universeId: "demo-universe", name: "Personal networks" },
  ],
  systems: [
    { id: "school-general", galaxyId: "school", name: "General" },
    { id: "school-curricular", galaxyId: "school", name: "Curricular" },
    { id: "personal-general", galaxyId: "personal", name: "General" },
    { id: "personal-friends", galaxyId: "personal", name: "Friends" },
  ],
};

export const demoGraphSpecs = {
  "school-general": { prefix: "School", count: 6 },
  "school-curricular": { prefix: "Curricular", count: 4 },
  "personal-general": { prefix: "Personal", count: 5 },
  "personal-friends": { prefix: "Friends", count: 4 },
};
