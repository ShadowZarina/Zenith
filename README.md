# Zenith

Zenith is a visual planning app for organizing people, ideas and projects into interactive canvases and mapping the relationships between them.

## Core concepts

```text
Universe
└── Galaxy
    └── Star system
        ├── Stars
        └── Connections
```

- A **universe** is a workspace that persists until its owner deletes it.
- A **galaxy** groups related star systems and starts with a `General` system.
- A **star system** is a canvas containing stars and connections.
- A **star** can represent a person, organization, task or idea. Names, descriptions and tags give it meaning.
- A **connection** links two distinct stars in the same system. Each pair can have one undirected connection.
- A **constellation** is the visible shape formed by connected stars. It is derived from the graph.

## Features

- Create and navigate universes, galaxies and star systems.
- Add, move, describe and tag stars. Connect related stars and edit connection details.
- Pan and zoom the canvas to explore relationships.
- Use the sandbox for temporary, in-memory exploration.
- Create a persistent universe, share read-only access and reopen it on another device.
- Save completed edits automatically with revision checks to protect newer saved work.

## Technology stack

| Technology | How Zenith uses it | Why it fits |
| --- | --- | --- |
| React and JavaScript/JSX | Screens, navigation, forms and interactive state | Reusable components and one language across the app |
| React Flow | Canvas nodes, edges, dragging, pan and zoom | Provides graph interaction primitives so the app can focus on its own relationship rules |
| Tailwind CSS | Styling and responsive layouts | Keeps styling consistent with the project's design rules |
| Base UI | Accessible dialogs, menus, tooltips and other controls | Provides interaction behavior while leaving visual styling under project control |
| Lucide React | Interface icons | Consistent icons for actions and navigation |
| Bun | Backend runtime, package management, development, builds and tests | Runs the JavaScript workspace and its tooling together |
| MongoDB | Stores universes, graphs, credential verifiers and session grants | Embedded documents allow coordinated changes through atomic writes |
| WebSockets | Planned notifications for authorized live viewers | Lets the server notify viewers when saved data changes |

The backend uses one bounded document per universe. Atomic writes check a write fence, and graph saves also check the system revision. This works with the standalone MongoDB deployment used during verification. Larger documents and concurrent writes can increase write cost and contention.

Redis is optional for future caching or distributed messaging. Starting with MongoDB avoids another service until there is a concrete need. The first version uses one star model with tags instead of separate classes for people, tasks and other item types.

## System architecture

```text
React frontend
      │
      │ HTTPS API (HTTP in local development)
      ▼
Bun backend
      │
      │ Secure database connection in hosted environments
      ▼
MongoDB
```

The frontend keeps the active graph in memory for responsive interaction. The backend verifies access, validates changes and saves them. MongoDB is the source of truth for persisted data.

Hosted browser traffic should use HTTPS, with WSS for live viewing when enabled. A hosting reverse proxy can terminate TLS before forwarding requests to Bun. Hosted proxy configuration and acceptance require separate verification.

## Access and persistence

Zenith uses accountless access. A room code identifies a universe, and a separate secret key establishes the Owner or Viewer role.

- **Owners** can edit, manage viewer access and delete their universe.
- **Viewers** can explore saved graphs without modifying them.
- **Recovery credentials** allow owners to regain access. Generated recovery codes are single-use and should be saved securely.
- **Sessions** authorize a browser for one universe and role for up to seven days. Expiry does not delete the universe.
- **Key rotation and revocation** invalidate the affected access. Generated secrets are disclosed once.

Saves include the revision the client loaded. The backend rejects stale writes so the frontend can preserve the local draft and offer a resolution. Live viewing is intended to notify authorized viewers after a save commits. Simultaneous multi-writer editing and offline synchronization are outside the initial scope.

## Local development

Use Bun 1.4.5 or newer. From the repository root, install dependencies and start the frontend.

```sh
bun install --frozen-lockfile
bun run dev
```

The development frontend runs at `http://127.0.0.1:3000`. Backend-backed operation requires explicit server environment configuration and a MongoDB database. See the [staging quickstart](docs/setup-and-deployment/DCISM-STAGING-QUICKSTART.md) and [deployment guide](docs/setup-and-deployment/DCISM-DEPLOYMENT.md) for setup and proxy details.

## Project documentation

- [Product brief](docs/prd/README.md)
- [Architecture](docs/prd/architecture.md)
- [Technical features](docs/prd/technical-features.md)
- [Design guide](docs/prd/design.md)
- [Implementation roadmap](docs/prd/roadmap/roadmap.md)
- [Backend and persistence plan](docs/plans/backend/backend-persistence/backend-persistence-plan.md)
- [Frontend integration plan](docs/plans/frontend/frontend-integration-plan.md)

The project uses a human review gate before verification. Browser, database integration and remote checks require separate authorization. See [AGENTS.md](AGENTS.md) for the workflow.
