# B5.7 verification and orchestrator handoff

**Date** 2026-12-29  
**Workspace** `C:\Users\Peace\Documents\vscode\Personal Projects\Zenith`  
**Branch** `main` with uncommitted and untracked work  
**Next focus** Review the verified local changes, then arrange the separately approved browser checks and staging cutover.

## Current state

The three blockers from the [B5.7 review](2026-12-29-b5-7-review.md) have frontend fixes. The user approved local verification after reviewing the changes. The local suites and production build passed. Browser behavior, isolated MongoDB integration and the hosted deployment still need their own checks.

The earlier handoff describes the state before this pass. Use this handoff for current results and the [B5 implementation spec](../plans/backend/backend-persistence/phases/b5-frontend-integration/implementation-spec.md) for acceptance criteria. The worktree also contains earlier backend, proxy, build and styling changes. Preserve those changes when preparing the integration diff.

## Decisions and implementation

- **Protect drafts on invite.** Scrub the valid fragment immediately. Keep the current workspace and queued saves. Let an in-flight save finish. If edits remain, offer **Keep working** or **Discard drafts and join as Viewer**. A rejected join keeps the invite and drafts.
- **Confirm owner replacement.** Read the current session before a viewer exchange. Name the owner’s universe and explain how to regain access. Confirm before the POST. If the join succeeds but the hierarchy read fails, offer **Resume** for the new session.
- **Confirm public access.** For an existing universe, explain that anyone with the room code can read it, previously shared codes and public links work again, and current viewer sessions end. Require **Confirm public access**.
- **Keep Sandbox local.** Lab changes `simulatedRole` and local edit permissions. The workspace stays in `sandbox` mode and access management stays disabled.
- **Handle uncertain writes.** Creation, join, recovery, viewer changes and graph saves flag network failures, aborts, HTTP 5xx and invalid success receipts as uncertain. Creation retains its attempt ID across dialog close and reopen. Sharing hides stale keys and reads current owner metadata without reloading graphs. If the read fails, **Access unconfirmed** blocks further sharing changes until **Check viewer access** succeeds. A session read cannot recover lost one-time credentials.

## Files and artifacts

Paths below are relative to `Zenith/frontend/src/` unless stated otherwise.

- `app/App.jsx`, `app/session-state.js`, `features/workspace/LabDrawer.jsx` handle session changes, graph state and role previews.
- `features/access/ViewerJoinDialog.jsx` is new. Include it with `features/access/index.js`, `EntryScreen.jsx`, `JoinCard.jsx`, `CreateUniverseDialog.jsx` and `RecoverAccessDialog.jsx`.
- `api/http-client.js`, `api/types.js` and `features/workspace/SharingDrawer.jsx` handle write receipts and access reconciliation.
- Regression tests cover owner confirmation, stale session checks, local permissions, uncertain responses, public warning text and access metadata. See `app/live-wiring.test.js`, `app/session-state.test.js`, `api/http-client.test.js`, `features/access/RecoverAccessDialog.test.js` and `features/workspace/SharingDrawer.test.js`.
- Updated [B5 slices](../plans/backend/backend-persistence/phases/b5-frontend-integration/slices.md), [viewer access decision](../decisions/2026-12-29-viewer-access-modes-and-invite-links.md), [live adapter decision](../decisions/2026-12-29-live-seed-mock-separation.md) and [live UI decision](../decisions/2026-12-29-honest-live-mode-ui.md).

## Verification

| Local check | Result |
| --- | --- |
| `bun run test` with Bun 1.4.5 | **277 passed, 0 failed**. Frontend 126 tests across 17 files with 1,034 assertions. Backend 151 tests across 24 files with 1,719 assertions. |
| `bun run build` | Passed. The existing build script regenerated the ignored `Zenith/frontend/dist/` directory. |
| Active bundle | `dist/index.html` references `chunk-qyfw4y6g.js`, the only JavaScript chunk. The new draft, public access and sharing controls are present. Zero matches for `mock-store`, `createMockBackend`, `getGrantsSummary` or `getRawHierarchy`. |
| `git diff --check -- Zenith docs` | Passed for tracked changes. Include untracked files in the review. |

The sandbox initially denied access to installed React and React DOM files with `EPERM`. The approved retry with normal filesystem access passed both suites. The bundle contains the simulated Sandbox sample strings from `seed-data.js`. These are fixtures. The contract mock remains test-only.

## Remaining checks and risks

1. **Browser approval required.** Open keyed and public invites over an owner workspace during a 350 ms debounced edit and during an in-flight save. Check cancellation, successful save, explicit discard, owner replacement, a failed join and a successful join followed by a failed hierarchy read. Confirm that Lab role changes produce zero API mutations.
2. **Exercise uncertain responses.** Simulate a committed sharing change with a lost reply, then a failed metadata refresh. Confirm that no stale key appears, drafts survive, and a successful read restores the controls. Check creation attempt retention and recovery guidance.
3. **Separate MongoDB and staging approvals required.** Run `bun run test:backend:integration` only against the approved isolated test database. Inventory legacy staging records before cutover. If authorized, delete disposable old-format universes through the old API and confirm cleanup before deploying the new backend. The new aggregate validator rejects legacy room codes even during deletion. Pair the new frontend with the updated API.
4. **Open review items.** Check repeated public joins against the 63-viewer cap, failed logout and expired viewer caches, malformed invite fragments, and the timing difference between missing and keyed rooms. The [glossary](../references/domain-glossary.md) still describes the previous credential format. Keep B5.5b remote-deletion merging and Copy draft in their separate follow-up.

The local tests cover helpers, reducers and HTTP contracts. They do not drive the mounted invite dialog or prove browser cookie behavior. A pending debounce can still start while the confirmation is visible. Include that timing window in the browser check.

## First move for the orchestrator

Use `/review-code` on the current working tree, including untracked files. Carry the local results above into the B5.7 review and request the separate approvals before live testing. Any further code edits require fresh human review before verification.

Sensitive values were intentionally omitted.
