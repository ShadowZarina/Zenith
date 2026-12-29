// @ts-check

const SAMPLE_ROOM_CODE = "K4M9PT";
// Static 22-character unpadded base64url demo samples.
const SAMPLE_OWNER_KEY = "owner_mock_key_0000001";
const SAMPLE_VIEWER_KEY = "viewr_mock_key_0000002";
const SAMPLE_RECOVERY_CODE = "recov_mock_cod_0000003";

/**
 * Creates a fresh seed universe record mirroring `docs/mocks/zenith-hybrid/index.html`
 * with canonical B1 star/connection shapes (including optional persisted `star.color`).
 */
export function createSeedUniverseRecord() {
  /** @type {import("./types.js").UniverseProjection} */
  const universe = {
    id: "uni-home-xiaohua",
    name: "Home & Xiaohua",
    roomCode: SAMPLE_ROOM_CODE,
    viewerAccess: "key",
  };

  /** @type {import("./types.js").GalaxyProjection[]} */
  const galaxies = [
    { id: "gal-school", name: "School organizations", universeId: universe.id },
    { id: "gal-friends", name: "Friends", universeId: universe.id },
    { id: "gal-projects", name: "Side projects", universeId: universe.id },
  ];

  /** @type {import("./types.js").SystemProjection[]} */
  const systems = [
    { id: "sys-curricular", name: "Curricular", universeId: universe.id, galaxyId: "gal-school", isDefault: false },
    { id: "sys-general", name: "General", universeId: universe.id, galaxyId: "gal-school", isDefault: true },
    { id: "sys-extra", name: "Extracurricular", universeId: universe.id, galaxyId: "gal-school", isDefault: false },
    { id: "sys-friends-gen", name: "General", universeId: universe.id, galaxyId: "gal-friends", isDefault: true },
    { id: "sys-proj-gen", name: "General", universeId: universe.id, galaxyId: "gal-projects", isDefault: true },
  ];

  /** @type {Record<string, number>} */
  const revisions = {
    "sys-curricular": 3,
    "sys-general": 0,
    "sys-extra": 1,
    "sys-friends-gen": 1,
    "sys-proj-gen": 2,
  };

  /** @type {Record<string, import("./types.js").SystemGraph>} */
  const graphs = {
    "sys-curricular": {
      stars: [
        {
          id: "st-tech-council",
          name: "Tech council",
          galaxyId: "gal-school",
          systemId: "sys-curricular",
          position: { x: 390, y: 230 },
          color: "iris",
          description: "Student umbrella board coordinating funding requests, room reservations, and cross-club engineering showcases.",
          tags: ["governance", "board"],
        },
        {
          id: "st-cs-society",
          name: "CS Society",
          galaxyId: "gal-school",
          systemId: "sys-curricular",
          position: { x: 565, y: 195 },
          color: "sky",
          description: "Weekly algorithm workshops, peer code reviews, and faculty lightning talks for computing majors.",
          tags: ["tech", "workshops"],
        },
        {
          id: "st-design-guild",
          name: "Design guild",
          galaxyId: "gal-school",
          systemId: "sys-curricular",
          position: { x: 268, y: 358 },
          color: "rose",
          description: "Systems typography, poster critiques, and product prototyping shared across campus showcases.",
          tags: ["design", "critique"],
        },
        {
          id: "st-debate-union",
          name: "Debate union",
          galaxyId: "gal-school",
          systemId: "sys-curricular",
          position: { x: 215, y: 170 },
          color: "gold",
          description: "Parliamentary rounds and policy research nights — currently operating independently from tech showcases.",
          tags: ["policy", "speaking"],
        },
        {
          id: "st-hackathon-crew",
          name: "Hackathon crew",
          galaxyId: "gal-school",
          systemId: "sys-curricular",
          position: { x: 685, y: 342 },
          color: "sage",
          description: "Organizers for the annual 36-hour campus build weekend, sponsor outreach, and judging rubrics.",
          tags: ["events", "builders"],
        },
        {
          id: "st-robotics-lab",
          name: "Robotics lab",
          galaxyId: "gal-school",
          systemId: "sys-curricular",
          position: { x: 530, y: 455 },
          color: "sky",
          description: "Open bench space maintaining rover kits, 3D printers, and safety sign-offs for student teams.",
          tags: ["hardware", "lab"],
        },
      ],
      connections: [
        { id: "lk-1", source: "st-tech-council", target: "st-cs-society", tags: ["events"] },
        { id: "lk-2", source: "st-cs-society", target: "st-hackathon-crew", tags: ["tech"] },
        { id: "lk-3", source: "st-design-guild", target: "st-tech-council", tags: ["design"] },
        { id: "lk-4", source: "st-robotics-lab", target: "st-hackathon-crew", tags: ["partner"] },
      ],
    },
    "sys-general": {
      stars: [],
      connections: [],
    },
    "sys-extra": {
      stars: [
        {
          id: "st-ex-choir",
          name: "Chamber choir",
          galaxyId: "gal-school",
          systemId: "sys-extra",
          position: { x: 360, y: 270 },
          color: "rose",
          description: "Evening rehearsal group.",
          tags: ["music"],
        },
        {
          id: "st-ex-film",
          name: "Film circle",
          galaxyId: "gal-school",
          systemId: "sys-extra",
          position: { x: 560, y: 290 },
          color: "iris",
          description: "Monthly 16mm screenings.",
          tags: ["cinema"],
        },
      ],
      connections: [
        { id: "lk-ex-1", source: "st-ex-choir", target: "st-ex-film", tags: ["collab"] },
      ],
    },
    "sys-friends-gen": {
      stars: [
        {
          id: "st-fr-dinner",
          name: "Sunday dinners",
          galaxyId: "gal-friends",
          systemId: "sys-friends-gen",
          position: { x: 430, y: 280 },
          color: "gold",
          description: "Rotating potluck menu notes.",
          tags: ["home"],
        },
      ],
      connections: [],
    },
    "sys-proj-gen": {
      stars: [
        {
          id: "st-pr-zenith",
          name: "Zenith notes",
          galaxyId: "gal-projects",
          systemId: "sys-proj-gen",
          position: { x: 390, y: 260 },
          color: "sky",
          description: "Accountless spatial thought mapper.",
          tags: ["app"],
        },
        {
          id: "st-pr-type",
          name: "Atelier tokens",
          galaxyId: "gal-projects",
          systemId: "sys-proj-gen",
          position: { x: 575, y: 295 },
          color: "sage",
          description: "Warm charcoal design system spec.",
          tags: ["design"],
        },
      ],
      connections: [
        { id: "lk-pr-1", source: "st-pr-zenith", target: "st-pr-type", tags: ["ui"] },
      ],
    },
  };

  /** @type {Record<string, import("./types.js").StarColor>} */
  const starColors = {
    "st-tech-council": "iris",
    "st-cs-society": "sky",
    "st-design-guild": "rose",
    "st-debate-union": "gold",
    "st-hackathon-crew": "sage",
    "st-robotics-lab": "sky",
    "st-ex-choir": "rose",
    "st-ex-film": "iris",
    "st-fr-dinner": "gold",
    "st-pr-zenith": "sky",
    "st-pr-type": "sage",
  };

  /** @type {import("./types.js").SessionGrantSummary[]} */
  const grants = [
    {
      id: "grant-owner-1",
      role: "owner",
      label: "Primary Owner",
      key: SAMPLE_OWNER_KEY,
      createdAt: "2026-11-04",
      lastUsed: "Just now",
      simulated: true,
    },
    {
      id: "grant-viewer-1",
      role: "viewer",
      label: "Officer Read-Only Link",
      key: SAMPLE_VIEWER_KEY,
      createdAt: "2026-11-18",
      lastUsed: "2h ago",
      simulated: true,
    },
  ];

  return {
    universe,
    galaxies,
    systems,
    revisions,
    graphs,
    starColors,
    grants,
    credentials: {
      ownerKey: SAMPLE_OWNER_KEY,
      viewerKey: SAMPLE_VIEWER_KEY,
      recovery: { kind: "code", value: SAMPLE_RECOVERY_CODE },
    },
    state: /** @type {"active" | "deleting"} */ ("active"),
    writeFence: 0,
    creationAttemptId: "00000000-0000-4000-8000-000000000001",
    createdAt: "2026-11-04",
  };
}
