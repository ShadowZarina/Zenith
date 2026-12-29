# B8 proposal for two-person editing

**Status** Proposed for Home and the orchestrator to review. The [collaboration decision](../../../../../decisions/2026-12-29-accountless-editors-and-concurrent-edits.md) sets the product rules. This proposal describes how to reach them from the [B7 staging baseline](../b7-staging-acceptance/slices.md).

## Live editing and persistence

Two people open revision 12 of the same star system. Home renames Vega and the other person moves it. Both edits start before either person sees the other’s change.

- **B7.3.2** uses two trusted owner sessions in a disposable universe. The first save commits revision 13. The second writer sees a conflict and retains the draft. A viewer sees only committed changes. Record the revision sequence, time to display, and how much work the second writer has to repeat.
- **B8** uses an owner and an invited editor. The second client compares the original graph, its draft and revision 13, then applies its independent change to the latest graph. Revision 14 contains the new name and position. Both open canvases must show both edits automatically. Reopening the system afterward is a separate check that the saved graph survives a fresh read.

The same experiment can serve both phases. I’d keep the first result as evidence of how the existing system handles a collision, then repeat it with collaboration enabled. The second run also has to prove that the editor cannot manage access or delete the universe.

## B7 and B8 capability comparison

| Capability | B7 baseline | B8 gap |
| --- | --- | --- |
| Live updates | WebSocket notifications, graph refresh and reconnect. B7 checks both DCISM routes. | Reuse these paths for both writers. Add temporary drag indicators and clear them on release, disconnect or expiry. |
| Access | Owner and viewer keys. Rotation ends affected viewer sessions. | Add one rotatable editor key per universe. Allow graph and hierarchy writes. Recheck the grant and credential version in the atomic write, including during rotation. Reserve a slot for an owner. Keep recovery, sharing and universe deletion with the owner. **Proposed Google-Docs-style shareable edit link (from 2026-12-30 B6.4.1 testing):** evaluate fragment-only `#/join/<CODE>/<editorKey>` invite links (scrubbed via `history.replaceState`, never in query strings/logs, never `ownerKey`, never public/keyless writes, independently rotatable/revocable so leaking the link only affects editors) and split the UI label from `"Editor (owner)"` to `Owner` / `Editor` / `Viewer`. *Note: this would supersede the `"do not ... expose the editor key in a URL"` line in `2026-12-29-accountless-editors-and-concurrent-edits.md` and needs explicit Home sign-off before B8 implementation.* |
| Concurrent edits | Reject stale graph saves and preserve drafts. The current dialog can overwrite the whole graph. | Merge independent changes by stable ID and property. Resolve competing values one field at a time and preserve unrelated edits through retries and lost acknowledgements. |
| Deletion | Remove a star and its links. Remote deletion handling is deferred to B5.5b. | Protect against accidental restoration during a merge, offer **Copy draft** for unsaved text and add undo before enabling editor deletion. |
| Shared navigation | Updates reach the selected star system. | Decide how collaborators discover newly created galaxies and systems. A hierarchy refresh should preserve the active canvas and its pending edits. |

The existing [save guard](../../../../../../Zenith/backend/db/universes.js#L178), [live publisher](../../../../../../Zenith/backend/live/publish.js) and [client draft rules](../../../../../../Zenith/frontend/src/app/session-state.js#L57) give us a starting point. The [current overwrite action](../../../../../../Zenith/frontend/src/app/App.jsx#L2157) and [deferred deletion case](../b5-frontend-integration/implementation-spec.md) deserve attention before inviting a second writer.

## Opposite drags on the same star

This scenario concerns a star inside a shared star system. Zenith currently stores galaxy and system card positions in each browser. Sharing those outer layouts would require a separate product decision. [Outer canvas](../../../../../../Zenith/frontend/src/features/cosmos/CosmosStage.jsx#L144)

**Today** the canvas follows the pointer locally and schedules an HTTP save on release. If another owner commits a newer graph while the local draft is dirty, Zenith preserves the draft and raises a conflict. [Drag handler](../../../../../../Zenith/frontend/src/features/canvas-prototype/CanvasPrototype.jsx#L263) · [Save on release](../../../../../../Zenith/frontend/src/app/App.jsx#L2029) · [Dirty draft handling](../../../../../../Zenith/frontend/src/app/App.jsx#L1477)

**Proposed B8 behavior** follows the agreed first-committed-position rule. Both people start from Vega at `(100, 80)` in revision 12.

1. Home drags left to `(40, 80)` and the editor drags right to `(160, 80)`. Each canvas follows its own pointer immediately. A temporary indicator shows the other person is dragging. Preview messages carry no authority to save.
2. The rightward move commits first as revision 13. A notification can arrive while Home is still dragging. Keep the star under Home’s pointer and retain the confirmed position separately until release.
3. On release, compare the starting position, the local target and the latest committed position. If the latest position is already known, drop the conflicting move locally. Otherwise, a stale save gets `409 REVISION_CONFLICT` and the client fetches the current graph. In either case, keep `(160, 80)` as one coordinate pair. A delayed notification alone cannot decide the outcome.
4. Move Vega back to the winning position on Home’s canvas with a brief explanation such as **Vega was moved by another editor. Drag again to reposition it.** Preserve unrelated changes. A new deliberate drag starts from the latest revision. A correction must never schedule another save by itself.

**Acceptance examples**

- Reverse the network delays and the order of release. Both screens converge on the first committed position without page refresh. A rejected move alone creates no extra revision.
- Deliver revision 13 before release, during the second save and after a lost response. Keep the pointer stable during the gesture, reconcile against the authorized snapshot and avoid replaying a stale move.
- Repeat with a remote rename and a local move. Both changes survive. If the star was deleted, clear its preview and respect the deletion. A late preview must never move or recreate a committed star.
- Check the two open canvases first. Reopen afterward to verify durability. Record the visible correction time separately from the time to display the winning save.

Figma’s published design uses server ordering and the last accepted value for a property. Its clients display local changes immediately and protect pending edits from flicker. B8 borrows the immediate feedback and uses Zenith’s first-commit policy for contested positions. Canva’s engineering account describes live design distribution and pointer traffic without specifying which drag wins. [Figma multiplayer](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/) · [Canva pointers](https://www.canva.dev/blog/engineering/realtime-mouse-pointers/)

## Proposed order

1. **B8.1 — Two writers, one safe merge.** Pair editor issuance, rotation and scoped writes with a three-way comparison for renames and moves. Keep the current HTTP revision check. Recheck the latest graph before retrying and stop automatic retries on a disputed field. Include editor creation of galaxies and systems. Prove that edits on different stars and different properties of one star survive together.
2. **B8.2 — Conflicts and undo.** Compare both values for competing names. Keep each position as a single value. Handle remote deletion and preserve unrelated drafts. Define the undo window and link restoration rules before enabling editor deletion. A client-side button alone cannot enforce this boundary because the current save route accepts a complete replacement graph.
3. **B8.3 — Presence and acceptance.** Add temporary drag indicators and verify the opposite-drag scenario on the approved staging candidate. Measure the delay from save to display and the number of conflicts requiring intervention. Confirm live convergence, reconnect and rotation. Reopen the graph afterward to check persistence.

## Scope decision

The smallest useful B7 addition is to run the Vega scenario during the existing owner collision check and collect the baseline. If collaboration must be part of the first public release, make that release depend on the B8 demonstration. This keeps the owner–viewer evidence available while the two-writer behavior changes.

The proposed first experiment uses the current Bun process, MongoDB and graph endpoints. A separate operation log or character-level text merging would need its own justification. Before implementation, settle the undo window, missing link endpoints, simultaneous edits to one description, and whether hierarchy updates must appear immediately. Browser, staging and database verification retain their separate approval gates.

## Additional backlog items noted during B6 testing (2026-12-30)

- **Personal vs. shared outer overview layout:** Galaxy and star system card positions currently live only in per-device `localStorage` (`zenith.cosmos-layout.v1:<universeId>`), so dragging a galaxy does not sync across tabs or viewers. Decide whether overview layout should remain personal or move to MongoDB (`position: { x, y }` on `galaxies[]` / `systems[]` with validation, save routes, and live broadcasts).
- **Renaming universes, galaxies, and star systems:** Today only `POST` create routes exist. Add `PATCH /api/universes/:id` (owner-only), `PATCH /api/galaxies/:id`, and `PATCH /api/systems/:id` reusing the existing `hierarchy.updated` broadcast so renames update live across connected tabs.
- **Persistent offline Sandbox mode (vs. live universes):** Persisting **Sandbox** graphs in `localStorage` (with a **Reset sandbox** option) is safe and avoids losing local explorations on refresh. Keep **live universes** online-first for now — caching private MongoDB graphs in `localStorage` risks leaving revoked data on shared computers after `4401` / `4404` and hits ~5 MB storage caps (below the 12 MiB universe limit). Revisit unshareable local-only scratchpad universes in [B9 / B10 proposal](../b9-local-offline-universes/proposal.md).
- **Galaxy & star system deletion (Russian-doll cascade):** Today only universe deletion (`DELETE /api/universes/:id`) exists. When adding `DELETE /api/galaxies/:id` and `DELETE /api/systems/:id`, remove a galaxy and its child systems atomically in one MongoDB write (so concurrent `POST` / `PUT` calls fail cleanly with `404`), update `merge-hierarchy` to prune removed IDs and step viewers/owners cleanly up to the parent galaxy or universe with a clear notice, offer **Copy draft** before stepping up when unsaved edits exist, and decide whether the `isDefault: true` system stays protected.
