# Decision: Accountless editors and concurrent graph edits

**Date**: 2026-12-29  
**Status**: Active product direction for future collaboration  
**Scope**: Universe permissions, editor key rotation, concurrent edits and deletion undo  
**Source**: Home’s review of the [B6 collaboration handoff](../handoffs/2026-12-29-b6-review-and-collaboration.md)

## Decision

An owner can invite collaborators with one private, reusable editor key per universe. Editors use the room code and key to obtain a seven-day browser session. Rotating the key ends all sessions issued under its previous version, blocks further saves from those grants and closes their live connections. The owner shares the replacement key with the people they want to invite again. Owner and viewer access continue independently.

Owners and editors can create galaxies and star systems and edit stars and connections throughout the universe. Editors can delete a star or connection created by anyone **only when undo is available**. The owner alone manages and shares access keys, recovers ownership and deletes the universe. Viewers have read-only access.

| Concurrent edits | Agreed outcome |
| --- | --- |
| Rename and move the same star, or change its color and description | Keep both edits automatically. |
| Two different names for one star | Show both names to the second writer and let them choose. Keep unrelated edits. |
| Two drags of one star | Show who is dragging. Keep the first committed position and let the other person move it again. Treat both coordinates as one position. |
| Delete a star while someone edits it | Keep the deletion and remove incident links. Offer **Copy draft** for unsaved description text. Preserve unrelated edits. |

## Why

- A shared key keeps accountless invitations simple. Rotation trades individual removal for one re-invitation step.
- People can work on different properties of the same star. Resolving one conflict should preserve the rest of the graph.

## Applies To

- [Access and session contract](../plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md#4-accountless-access-b2), [role checks](../../Zenith/backend/contracts/model.js#L58), [graph writes](../../Zenith/backend/db/universes.js#L178) and hierarchy creation. Today only owners can write. Reserve an owner session slot when counting editors and viewers.
- [Draft state](../../Zenith/frontend/src/app/session-state.js#L57) and [conflict actions](../../Zenith/frontend/src/app/App.jsx#L2140). Today a dirty system conflicts as a unit and overwrite submits the entire local graph. [B5.5b](../plans/backend/backend-persistence/phases/b5-frontend-integration/implementation-spec.md) already defers the remote-deletion case.
- [Star removal](../../Zenith/frontend/src/app/session-state.js#L568) removes incident links. The current [delete handlers](../../Zenith/frontend/src/app/App.jsx#L2003) schedule a save without an undo action.
- Split the [current owner label](2026-12-29-editor-owner-label-and-dev-proxy-logs.md) into **Owner** and **Editor** when the role ships. The [viewer invite exception](2026-12-29-viewer-access-modes-and-invite-links.md) covers viewer links only.

## Do Not Do

- Do not grant editors administrative access, expose the editor key in a URL or let public viewing grant write access.
- Do not resolve a field conflict by overwriting the graph or resurrect a deleted star through autosave. A deliberate undo must preserve later unrelated edits.

## Revisit When

- Before implementation, agree on the undo window, how to restore links when an endpoint has disappeared, and the handling of simultaneous typing in one description.
- Before expanding live traffic, use the [B7 hosting checks](../plans/backend/backend-persistence/phases/b7-staging-acceptance/slices.md) to establish DCISM’s WebSocket behavior and measure two-editor saves. The current B6 contract covers committed revision notifications.
