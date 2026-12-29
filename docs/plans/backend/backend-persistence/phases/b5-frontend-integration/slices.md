# B5 / P5 — Frontend integration

> **Status:** Proposed slices for review. File ownership is provisional. AFK means an agent can write the assigned changes independently. HITL requires human decisions or supervised checks.

## Phase outcome

An owner creates a persistent universe, edits its graph and opens it again on another device. A viewer can explore the saved result. The sandbox remains available independently.

The frontend team owns this phase. Schedule B7.1.1 and B7.2.1 before the first hosted user test. B7.2.1 needs the B5 implementation slices only. Use the [frontend plan](../../../../frontend/frontend-integration-plan.md), [design handoff](../../../../frontend/design-system-and-handoff.md) and [B1 contracts](../b1-backend-foundation/contracts.md). Paths are relative to `Zenith/frontend/src/`. Preserve the `createZenithApi` boundary in `api/index.js`. The current adapter uses live health and mock product operations. Develop against fixtures where useful and require the real endpoint for acceptance. Keep the mock lab and persistent sessions separate. The integrator owns `app/App.jsx` and shared adapter wiring. Coordinate the two sharing drawer assignments in order.

## Slice map

| Slice | Outcome | Depends on | Type |
| --- | --- | --- | --- |
| B5.1.1 | Create a universe and save the keys | P0 and B2.4.2 | AFK |
| B5.1.2 | Join, resume and leave a room | B5.1.1 and B2.4.2 | AFK |
| B5.2.1 | Recover access and manage sharing | B5.1.2 and B3.4.1 | AFK |
| B5.3.1 | Browse and create persistent hierarchy | B5.1.2 and B4.5.1 | AFK |
| B5.4.1 | Edit a graph or explore it read-only | B5.3.1 | AFK |
| B5.5.1 | Autosave edits and resolve conflicts | B5.4.1 and B4.4.1 | AFK |
| B5.2.2 | Confirm and complete universe deletion | B5.2.1, B5.5.1 and B3.3.2 | AFK |
| B5.6.1 | Demonstrate the persistent workflow | All B5 implementation slices and B7.2.1 for hosted testing | HITL |

## B5.1.1 — Create a universe and save the keys

**Dependencies and ownership** — P0 and B2.4.2. Own the creation adapter, `features/access/CreateUniverseDialog.jsx`, `CustodyModal.jsx` and tests.

Send the creation attempt ID, name, recovery choice and viewer mode through the same-origin client. Use the B1 request header and browser cookie handling. Show issued credentials once. Only viewer invites may carry a viewer key in the URL fragment. Keep secrets out of logs, query strings and persistent browser storage.

**Acceptance criteria**

- [ ] A successful creation opens the owner workspace and shows the correct recovery instructions.
- [ ] The password choice never echoes the password. Dismissing custody clears the issued values from the UI.
- [ ] A lost response or 5xx shows an uncertain outcome. Closing and reopening the dialog retains the attempt ID. Checking the current session sends no second create request.

**Verification after approval** — Exercise both recovery modes, a duplicate attempt and a dropped response using a controlled request adapter. Inspect the request and state after dismissal.

## B5.1.2 — Join, resume and leave a room

**Dependencies and ownership** — B5.1.1 and B2.4.2. Own the session adapter, `features/access/JoinCard.jsx`, `EntryScreen.jsx` and session tests.

Exchange the room code and selected key for a session. Restore identity with `GET /api/sessions/current` and use server permissions. Clear private data when the session ends. Keep sandbox navigation independent.

**Acceptance criteria**

- [ ] Owners use their own key. Viewers use the viewer key for keyed universes and leave it blank for public universes. Invalid combinations show a neutral error.
- [ ] Opening an invite immediately scrubs the fragment. Keep drafts and queued saves until they finish or the user explicitly discards drafts. Require confirmation before replacing an owner session. A failed join preserves the invite.
- [ ] A successful join followed by a failed hierarchy read offers Resume for the new session.
- [ ] Every Lab role preview stays local. Exercise edits, role changes and navigation with zero API mutations.
- [ ] Reload restores a current session. Logout or expiry removes access and private cached state.
- [ ] A failed live request shows an error and preserves the option to enter the sandbox.

**Verification after approval** — Use separate simulated cookie contexts. Exercise invalid credentials, expiry, logout and reload without storing tokens in client state.

## B5.2.1 — Recover access and manage sharing

**Dependencies and ownership** — B5.1.2 and B3.4.1. Own the recovery and sharing adapters, `features/access/RecoverAccessDialog.jsx`, `features/workspace/SharingDrawer.jsx` and tests.

Wire recovery and viewer key rotation or revocation to their B3 routes. Show replacement credentials once. Use the authorized role for management controls and remove invalidated access on the next authorization failure.

**Acceptance criteria**

- [ ] Recovery restores owner access and prompts the user to retain replacement credentials.
- [ ] Viewer rotation, public access and revocation report the server outcome. A viewer cannot access management controls.
- [ ] Making an existing universe public requires confirmation. An uncertain change clears stale keys and checks current owner metadata without replacing the workspace. If that read fails, require a successful check before another sharing change.
- [ ] A rejected operation leaves the current access state accurate and avoids exposing secrets.

**Verification after approval** — Simulate successful recovery, replay, revoked access, a rejected change and a committed change with a lost acknowledgement. Confirm that previous secrets are absent after dismissal and that dirty graphs survive metadata refresh.

## B5.3.1 — Browse and create persistent hierarchy

**Dependencies and ownership** — B5.1.2 and B4.5.1. Own hierarchy adapters, `app/navigation.js`, `features/cosmos/`, `features/workspace/CreateEntityDialog.jsx` and tests.

Load the authorized universe and its systems. Navigate to a created galaxy’s General system or a chosen additional system. Fetch the selected snapshot and associate responses with the original navigation request.

**Acceptance criteria**

- [ ] New galaxies open their single General system. Both roles can browse authorized systems.
- [ ] An older response cannot replace a newer selection. Missing or unrelated resources show a safe error.
- [ ] Only owners can create entities. A capacity error leaves the current selection usable.

**Verification after approval** — Exercise empty and populated hierarchies, rapid system switches, a delayed response and viewer access.

## B5.4.1 — Edit a graph or explore it read-only

**Dependencies and ownership** — B5.3.1. Own `features/canvas-prototype/`, the graph actions in `app/session-state.js` and corresponding tests.

Connect the selected snapshot to the existing canvas. Let owners add, inspect, move and remove stars and edit connections. Retain per-system drafts and use the same canvas for viewers.

**Acceptance criteria**

- [ ] Star removal also removes incident links. Invalid links and unsupported metadata stay out of the canonical graph.
- [ ] Viewing, selection and navigation work without write controls or edit shortcuts for viewers.
- [ ] A completed owner edit marks only its system dirty. Sandbox edits stay local.

**Verification after approval** — Exercise graph reducer and permission tests, including keyboard actions, system switching and a viewer attempting an edit.

## B5.5.1 — Autosave edits and resolve conflicts

**Dependencies and ownership** — B5.4.1 and B4.4.1. Own the graph save adapter, per-system save coordination, `features/workspace/ConflictDialog.jsx` and tests. Coordinate draft state and editor closure with the frontend integrator. Use the shared notification component for deletion notices.

Send completed edits with the last acknowledged revision. Allow one save at a time per system. Keep the last acknowledged graph as the base for comparison and retain newer edits while a save is pending. Display saving, saved, failed and conflict states.

### Reload after a conflict

On 409 `REVISION_CONFLICT`, pause autosave for the affected system and fetch its latest authorized snapshot in the background. Use the same refresh after an uncertain save outcome. Keep the local draft available while the request runs. Compare the base, the latest local draft and the refreshed graph by stable IDs. A star present in the base and absent from the refreshed graph was deleted. A star added only in the local draft remains a local addition.

If the refresh fails, keep the draft and pause autosave for that system. Show **Reload latest version** to retry the fetch without reloading the page. Resume saving only after a successful refresh and resolution of any remaining conflicts. Apply the same checks when the owner chooses to reload manually.

### A saved deletion takes precedence

When the refreshed graph confirms that another device deleted the star being edited, close its editor, clear its selection and remove the star and its incident links from the canvas and queued saves. Preserve unrelated unsaved edits. Exclude the deleted star and its links from every conflict resolution path, including **Overwrite**. A late save response must never restore them.

Show a compact notification with the star's name when the edit was unsaved.

> **“Orion” was deleted on another device.** Your changes weren’t saved.  
> **Copy draft** · **Dismiss**

Offer **Copy draft** only when there is unsaved description text. Copy that text to the clipboard on request and confirm success. If copying fails, keep the text available for manual selection. **Dismiss** closes the notice. When the editor had no unsaved changes, show only the deletion message and **Dismiss**.

**Acceptance criteria**

- [ ] Only an acknowledged save clears its matching draft. A later edit survives an earlier response.
- [ ] A revision conflict refreshes only the affected system. A failed refresh preserves the draft and keeps autosave paused until **Reload latest version** succeeds and outstanding conflicts are resolved.
- [ ] A confirmed deletion closes the editor and removes the star and its links. Neither a retry nor **Overwrite** restores them. Unrelated edits and newly added stars survive.
- [ ] The notification identifies the deleted star. **Copy draft** copies only unsaved description text and offers manual selection on failure. **Dismiss** closes the notice without saving.
- [ ] Network and capacity errors preserve unsaved work. Viewers and sandbox sessions send no persistent saves.

**Verification after approval** — Use delayed and out-of-order responses, a lost acknowledgement and a rejected oversized save. Start editing Orion’s description on one device, change another star and delete Orion on a second device. Trigger a stale save, fail the first refresh, then retry with **Reload latest version**. Check the notification, clipboard success and failure, dismissal and the next outgoing graph. Repeat with a local-only addition, a pending link to Orion and a late acknowledgement. Confirm the deletion survives **Overwrite** and the unrelated changes remain available. Browser and two-device checks require separate approval.

## B5.2.2 — Confirm and complete universe deletion

**Dependencies and ownership** — B5.2.1, B5.5.1 and B3.3.2. Own the deletion adapter and confirmation flow in `features/workspace/SharingDrawer.jsx`.

Explain the effect on all systems and warn about unsaved changes. Require explicit owner confirmation. On 202, cancel queued saves, clear the session and return to entry. Treat deletion as accepted while the worker finishes cleanup.

**Acceptance criteria**

- [ ] Cancel leaves the room and drafts intact. A viewer cannot trigger deletion.
- [ ] An accepted deletion prevents queued writes and late responses from reopening the workspace.
- [ ] A failed request shows the error and allows the owner to reconcile the current state.

**Verification after approval** — Simulate cancellation, rejection and a delayed save response after deletion. Use disposable fixtures only.

## B5.6.1 — Demonstrate the persistent workflow

**Dependencies and ownership** — All B5 implementation slices and B7.2.1 for hosted testing. The frontend integrator owns the adapter composition, regression checks and the invited-user handoff.

Demonstrate creation, key custody, editing, reopening on a second device and viewer access. Collect feedback on navigation, sharing and confidence in saved changes before adding live viewing.

**Acceptance criteria**

- [ ] The real adapter passes the complete journey with independent sessions and a shared staging universe.
- [ ] A viewer sees saved changes after reloading. Conflicting owner edits preserve the stale draft.
- [ ] The sandbox remains usable and the test record distinguishes real responses from simulated states.

**Verification after approval** — Run `bun --no-env-file scripts/workspace.js test:frontend` and `bun --no-env-file scripts/workspace.js build` after approval. Obtain separate browser and staging authorization before the two-device demonstration. Invite consenting testers using synthetic data after B3/B4 security checks.

## Exit and handoff

Record the first invited-user feedback and unresolved issues. Give B6 the authorized snapshot loader, session lifecycle and revision state. The live viewer remains a separate P6-F.1 assignment.

Record changed files, interfaces, review findings, executed checks and outstanding risks in the phase handoff. The integrator owns shared entry points and the test runner. Follow the [slice template](../../../../../prd/roadmap/slice-template.md) for assignments. Stop after writing code and tests for human review. General execution requires **“Human review approved; run verification.”** Browser/E2E, database integration, remote operations and deployment require separate explicit approvals.
