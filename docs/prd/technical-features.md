# Zenith technical features

## Local development stack

| Tool | Use |
| --- | --- |
| React + JavaScript/JSX | Builds the app and canvas controls. |
| Bun | Installs packages, runs frontend hot reload, builds assets, and is the proposed backend API runtime. |
| Tailwind CSS | Styles screens quickly using project-owned colours and spacing rules. |
| `@base-ui/react` | Provides unstyled primitives wrapped in thin local components for menus, sheets, forms, and dialogs. |
| React Flow | Provides the canvas, draggable stars, direct connections, pan, and zoom. |
| Lucide React | Provides icons. |
| MongoDB | Planned durable storage for universes, graph data, and access records. |
| Redis (optional) | Future cache, temporary data, rate limiting or event distribution; evaluate when useful and available. |

The in-memory prototype can run independently. The first persistent version requires an API and MongoDB. Database hosting and the availability of a compatible Redis service still need confirmation.

## First features

### Galaxy and star-system browsing

- Create and rename a galaxy.
- Start each new galaxy with `General` as its first star system.
- Open one star system at a time.
- Add more systems later from the galaxy screen.

### Star editing

- Right-click empty canvas and choose **Add star**.
- Put the new star at the clicked position.
- Open the inspector so the user can give it a name.
- Add a description and many tags.
- Drag the star and save its position.

### Connections and constellations

- Select a source star, activate its Connect control, then choose the target star.
- Allow the link only when both stars are in the same system.
- Reject self-links and duplicate unordered pairs.
- Let the user add a short label to a link later if it helps.
- Show the connected shape as a constellation.

### Create, access and recover a universe

- Allow everyone to try the anonymous in-memory sandbox.
- Create a persistent universe with a room code and separate owner and viewer access keys.
- Let an owner or viewer access the universe from another device using their room code and access key.
- Offer a separate owner recovery password or a randomly generated, single-use recovery code (recommended). Make the generated recovery code available for safekeeping when the universe is created. Recovery rotates the owner credentials and replaces the used code.
- Enforce owner and viewer permissions on the backend, with owner-controlled key rotation and revocation. Reserve editor access for a later release.

### Automatic saving and cross-device access

- Persist galaxies, systems, stars, connections, tags and positions in MongoDB. Preserve universes until their owners delete them.
- Keep canvas edits responsive in React and save completed operations automatically through the API.
- Load the latest saved state when a universe opens. Display saving, saved, and failed-save states.
- Include a revision in each save. Reject stale writes atomically, retain unsaved work, and provide a conflict-resolution path before overwriting any saved changes.
- Keep persistence and access logic separate from canvas components.

### WebSocket-powered live viewing

- Open one saved universe as the owner on device A and as a viewer on device B.
- Connect, move or remove a star or connection on device A. Use WebSocket notifications to show the committed change on device B without a manual reload.
- Demonstrate reconnecting and recovering current graph state. Measure observed propagation latency in staging rather than promising an untested latency target.
- Keep viewer access read-only. Evaluate simultaneous editing and more advanced synchronization after this experiment.

## Later features

- Tag-based suggestions for related stars.
- Time fields and filters.
- Constellation names and styles.
- Import and export.
- Editor sharing and simultaneous multi-user editing.
- Advanced synchronization, conflict merging and offline editing.
- Optional Redis integration when a concrete need emerges.
- Full keyboard canvas navigation and screen-reader support.

## Build order

1. Set up React with JavaScript/JSX, Bun, Tailwind, and the basic app shell.
2. Build the star-system canvas with placeholder stars.
3. Add star creation, editing, dragging, direct connections, and galaxy/system browsing.
4. Add the MongoDB-backed API and accountless owner/viewer access, with recovery and revision-aware automatic saving.
5. Demonstrate cross-device access and, as a follow-up experiment, owner-to-viewer live updates in staging.
6. Replace placeholders with Xiaohua's approved visual system.

Prioritize the add → describe → move → connect → save loop. Evaluate tag automation, time tools, Redis and more advanced collaboration against actual product needs.
