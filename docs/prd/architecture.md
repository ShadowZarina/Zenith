# Zenith architecture

## Goal

Keep the first version small, clear, and easy to change later.

## Main rule

The app has one kind of canvas item: a **star**. Do not make different code classes for an organization, task, person, or note. A star has the same basic shape every time, with a name, description, tags, and optional extra details.

This keeps the app simple. A tag such as `organization`, `school`, or `tech` tells the user what the star means.

## Data shape

| Item | What it stores | Important rule |
| --- | --- | --- |
| Universe | Stable ID, room code, name, galaxy references and access policy | It is the top level and persists until the owner deletes it. |
| Galaxy | Name and its star systems | It cannot share direct connections with another galaxy. |
| Star system | Name, stars, connections and a revision number | It is a hard connection boundary. |
| Star | Name, description, tags, canvas position, and system ID | It belongs to one star system. |
| Connection | Two star IDs, optional label and descriptive tags | Both stars must be in the same star system, with one undirected edge per pair. |
| Access credential | Universe ID, role, securely stored credential verifier, and revocation or expiration state | A room code alone never authorizes access. |

A constellation is calculated from the connections. It does not need its own saved record in the first version.

## Connection rule

Before the app creates a connection, it checks:

```text
different stars AND same galaxy AND same star system
AND no existing connection for the unordered pair = allowed
```

This one simple rule protects the product hierarchy everywhere, even when new screens are added later.

## Main components

| Component | What it does |
| --- | --- |
| `UniverseBrowser` | Shows galaxies. |
| `GalaxyBrowser` | Shows the star systems inside one galaxy. |
| `StarSystemCanvas` | Shows one star system and handles pan, zoom, and selection. |
| `StarNode` | Draws one star and its connection handles. |
| `ConnectionEdge` | Draws one direct connection and its label. |
| `CanvasContextMenu` | Shows actions after right-clicking empty canvas. |
| `InspectorPanel` | Edits the selected star. |
| Graph store | Keeps the current data and provides clear actions, such as create, move, connect, and edit. |

## Why this is not a large OOP hierarchy

The app still has clear responsibilities: each component does one job, and the connection rule does one job. We simply avoid making many child classes for every kind of star. That would make a personal project harder to change without giving users a real benefit.

## Storage and synchronization

React keeps the active graph in memory for responsive interaction. The Bun API is responsible for access control, validating graph changes and persisting them in MongoDB. MongoDB is the durable source of truth. One bounded universe document contains credentials, session grants, galaxies and star systems with their graphs and revisions. An atomic replacement checks the universe write fence so access changes and graph saves share the same consistency boundary. The [B1 contracts](../plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md) define limits and retry behavior.

Save completed graph actions automatically (for example, the final position after dragging a star). Each save includes the revision the client loaded. MongoDB checks the expected revision and increments it in the same atomic write. If it has changed, reject the stale save, return a conflict, and preserve the client's draft for resolution. This applies even when the owner has the universe open on multiple devices.

### Accountless access

The server issues and validates scoped sessions from the room code and the appropriate access key. Owner and viewer permissions are enforced on every relevant API request. Editor permissions are reserved for later. Store only credential verifiers, protect secrets in transit, rate-limit access and recovery attempts, and support key rotation and revocation. Keep the owner recovery credential separate from the access keys. A generated one-time recovery code is recommended. It must be obtained before losing access, consumed on successful recovery and replaced. A user-chosen recovery password is also supported as a product decision, with secure password hashing.

### Redis (optional)

MongoDB and Redis serve complementary purposes. MongoDB persists the graph, access policy and other durable data. Redis may later cache frequently read data, hold expiring sessions or invitation records, support rate limiting, or distribute live events between backend instances.

Start with MongoDB alone. Keep temporary/session data operations behind a small interface if those operations need multiple implementations. Check every embedded grant against its expiry and credential version on use. Prune stale grants when issuing sessions to keep the universe bounded. Introduce a Redis implementation when justified or as an isolated learning experiment. Use the standard Redis protocol with server-only connection configuration when the provider supports it. DCISM Redis availability and compatibility remain to be confirmed.

### WebSocket-powered live viewing

The first persistent version can load the latest saved graph when a device opens it. The agreed proof of concept uses WebSockets so one authorized owner can edit while authorized viewers observe committed changes. The server pushes a system revision notification to connected viewers, which fetch the current graph from MongoDB through the API. Reconnecting clients also fetch the latest state. Clients must have permission to receive the universe updates.

Real-time transport and conflict detection address different problems. The initial experiment uses the same authoritative server and revision checks. Per-keystroke concurrent text editing, multi-writer automatic merging, offline synchronization, CRDTs such as Yjs, and cross-instance Redis Pub/Sub remain later decisions.

### Hosting

Local development uses Bun hot reload and a proxy through SSH to the DCISM staging API. The hosted staging frontend shares that staging backend and data. Production uses separate backend configuration and data. See [DCISM staging quickstart](../setup-and-deployment/DCISM-STAGING-QUICKSTART.md) for the staging process and SSH tunnel workflow.

## Open questions

- What should the first screen show: a universe view of galaxies, or a sidebar that always selects the current galaxy?
- Should the user add a new star system from the galaxy screen, or only use the starting `General` system at first?
- Should a constellation have a user-given name later, or remain only a visible shape?
