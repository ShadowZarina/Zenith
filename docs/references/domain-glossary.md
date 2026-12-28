# Zenith domain glossary

Shared terms for Zenith docs, UI copy, and code. Use these consistently so product specs, frontend state, and backend contracts mean the same thing.

## Core terms

| Term | Meaning |
| --- | --- |
| **Universe** | The persistent top-level workspace stored as one document in MongoDB. Never call the workspace entity itself a "room". |
| **Room code** | A 12 uppercase hex locator formatted as `XXXX-XXXX-XXXX`. It only identifies which universe to open — it never grants access. |
| **Galaxy** | A top-level container inside a universe that groups related star systems. |
| **Star system** | A canvas workspace inside a galaxy. Every new galaxy starts with one default `General` system (`isDefault: true`). |
| **Star** | The domain item placed inside a star system (name, description, tags, position, optional color). Use **node** only for the React Flow UI wrapper object. |
| **Constellation** | A client-derived connected group of 2 or more stars linked by 1 or more connections inside the same star system. It is not a stored folder and does not have to form a closed polygon. |
| **Connection** | An undirected link between two distinct stars in the same star system (no self-links, no duplicate pairs, no cross-system links). Its optional text is called a **label**, not a "name". |
| **Star color** | Optional persisted enum: `"iris" \| "sky" \| "rose" \| "sage" \| "gold"`. When omitted, the UI defaults to `"iris"`. |
| **Reusable room key** | A long-lived owner or viewer secret entered with a room code to sign in from a device. Rotating or revoking a key ends its future use. |
| **7-day browser session** | An expiring `HttpOnly` cookie session created after verifying a room key (or universe creation/recovery). Stored server-side only as a hashed verifier, never as a raw token. |
| **Recovery code** | A generated 43-character base64url one-time secret for owner recovery. It is neither time-based nor emailed. |
| **Recovery password** | An optional owner-chosen recovery secret: 12–128 UTF-16 code units, stored untrimmed and hashed with Argon2id. |
| **Role** | Backend authorization level on a universe: `owner`, `viewer`, or future reserved `editor`. |
| **Workspace mode** | Frontend runtime mode: `owner`, `viewer`, or `sandbox`. |
| **Sandbox** | Offline browser mode backed by disposable seed data. Changes are not persisted to MongoDB. |
| **Contract mock** | The `mock-store.js` development adapter that mimics live API request/response contracts locally without hitting MongoDB. |
| **Write fence** | The monotonic `writeFence` aggregate concurrency guard on a universe document, used to prevent stale or conflicting whole-aggregate mutations (including growth saves and deletion). |
| **Revision** | The per-system graph save counter (`revision`) checked via `expectedRevision` on `PUT /api/systems/:id/graph`. |
| **UI library** | `@base-ui/react` primitives wrapped in thin local Zenith components (not `shadcn/ui`). |

## Retire / avoid

- **"Room" (for the entity):** Say **universe**. Reserve **room code** strictly for the `XXXX-XXXX-XXXX` locator and **reusable room key** for the sign-in secret.
- **"Node" (for domain items):** Say **star**. Keep **node** strictly for React Flow wrapper objects in UI code.
- **Connection "name":** Say **label** (optional text on a connection).
- **"OTP":** Say **recovery code**. Zenith's recovery code is a generated 43-character base64url one-time secret — it is neither time-based nor sent over email.
- **"Demo":** Say **sandbox** (offline disposable seed data) or **contract mock** (`mock-store.js` dev adapter), depending on which one you mean.
- **"shadcn/ui":** Zenith uses **`@base-ui/react`** with thin local wrappers.
- **Stored "constellation":** A constellation is derived on the client from 2+ linked stars in one system — never describe it as a saved folder or a guaranteed polygon.
