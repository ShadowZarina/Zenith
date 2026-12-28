# Zenith product brief

**Status:** Working draft

## The idea

Zenith is a personal visual planner. It helps a person place ideas on a visual canvas and draw the relationships between them, especially when mapping organizations, friend groups, and personal networks.

It is not an astronomy simulator. The space theme helps people understand the structure of their information.

## The product tree

```text
Universe → Galaxy → Star system → Star
```

A **constellation** is not a separate folder. It appears when connected stars make a shape inside a star system.

Example:

```text
Galaxy: School organizations
├── Star system: Curricular
│   └── Star: Tech council
└── Star system: Extracurricular
    └── Star: Tech user group
```

Both stars can use the `tech` tag. They cannot have a direct connection because they are in different star systems.

## Confirmed product choices

- This is a personal app first, intended for Home and Xiaohua, followed by invited testers and potentially public use.
- People can explore an anonymous sandbox or create a persistent universe. Persistent universes use access keys and support cross-device access without registration or Google Sign-In.
- Every user-created item is a star. There are no separate planet, moon, or note node types.
- A star can have many tags.
- Users select a source star, activate Connect, and choose a target star. Connections are unnamed and undirected by default. Each pair can have one connection, and self-links are prohibited.
- Connections cannot cross a star-system or galaxy boundary.
- Tags are stored from the start, but tag-based connection suggestions come later.
- Right-clicking empty canvas offers **Add star** at that exact spot. The toolbar offers the same action for keyboard users.
- A new galaxy starts with one `General` star system.
- Stars do not need a formal type in the first version. Clear tags are enough.

## Persistent universes and sharing

- A universe remains available until its owner deletes it.
- A universe code identifies the room. A separate secret access key determines the user's permissions.
- Owners can edit their universe, manage access and delete it. Viewers can explore it without changing its contents. Editor access is a future extension of the role model.
- Changes save automatically to MongoDB, and opening the same universe on another device loads the latest saved state.
- When a device attempts to save an outdated revision, Zenith preserves the unsaved changes, explains the conflict, and asks the owner to resolve it.

### Owner recovery

Upon creation, the owner can set a separate recovery password or choose a generated one-time recovery code (OTP).

> **Recommended: generate and securely save the one-time recovery code during universe creation.** The generated code is a stronger default than a user-chosen password. It must be sufficiently random, usable only once, and replaced after recovery. Replacing a recovery credential requires verifying the current recovery credential.

Recovery requires a previously established credential. If the owner loses the owner key, all authorized sessions, and the recovery credential, Zenith cannot verify ownership. No email or account-based recovery is currently planned.

## First usable version

The current in-memory canvas prototype establishes the graph interaction. The first persistent version adds accountless universe creation, owner and viewer access, MongoDB saving, cross-device loading, and conflicting-save protection alongside the core star-system editing features.

The agreed real-time proof of concept uses WebSockets so an authorized viewer can see saved owner changes while both have the universe open. This includes completing a move, creating a connection, or deleting a link. Simultaneous editing, automatic merging, and offline synchronization are future work.

## Not in the first version

- User accounts and third-party sign-in
- Editor sharing and simultaneous multi-user editing
- Offline synchronization and automatic merging of edits
- Redis as a required infrastructure dependency
- 3D space or physics
- Automatic links from tags
- Time views and animation
- Named or custom-styled constellations

## Responsibilities

| Area | Home | Xiaoha |
| --- | --- | --- |
| Product rules and app structure | Owns the data rules, screen flow, and build order | Checks that rules work with the design |
| Visual system | Turns the agreed visual rules into usable components | Owns the visual brief, assets, star states, colours, type, and motion choices |
| Shared decisions | Priorities, acceptance checks, and user feedback | Priorities, acceptance checks, and user feedback |

Read [architecture.md](architecture.md) for how the app is arranged, [technical-features.md](technical-features.md) for the build scope, and [design.md](design.md) for the visual rules. The [backend and persistence plan](../plans/backend/backend-persistence/backend-persistence-plan.md) is the proposed implementation handoff.
