# B6 review and the next conversation about two-person editing

**29 December 2026 · For Home and the Zenith orchestrator**

Home, you clarified that the point of Zenith is for two people to work together. That changes how I’d judge the next milestone. I’d like us to see two people make different edits in the same star system, watch each other’s changes appear, and reopen the universe with both edits intact.

B6 gives us the connection and the recovery path for that experiment. Its approved scope is still an owner saving changes while a viewer watches. The workspace suite passed. The two-session demonstration is open. The proposals below are for discussion with you and the orchestrator. [B6 slices](../plans/backend/backend-persistence/phases/b6-live-viewing/slices.md) · [Current product scope](../prd/technical-features.md)

## What the review established

The earlier handoff recorded a frontend timeout and a separate backend live run. After human approval, I ran `bun --no-env-file scripts/workspace.js test` with Bun 1.4.5. The first attempt hit a Windows permission error reading React. The same command outside the sandbox exited with code 0.

| Suite | Passed | Failed | Files | Assertions |
| --- | ---: | ---: | ---: | ---: |
| Frontend | 183 | 0 | 24 | 1,300 |
| Backend | 178 | 0 | 28 | 1,900 |
| Total | 361 | 0 | 52 | 3,200 |

The backend count includes all 27 live tests across lifecycle, publishing, subscriptions and upgrades. Both the original timeout case and the new subscription timing case passed. The changes are in the working tree on `main`. The [review inventory](../plans/backend/backend-persistence/phases/b6-live-viewing/handoff.md#5-review-changes-awaiting-verification) lists the files. Its earlier results are historical.

## What went wrong and how we addressed it

| Finding | Change and consequence |
| --- | --- |
| The workspace runner omitted the backend live directory. A frontend test also waited for a GET that only the test itself could resolve. | Added `live` to the backend suite. The test now releases the first response before awaiting the callers that share it, then waits for the follow-up GET. |
| A save could land after the first GET but before the server registered the subscriber. An already-open socket made this particularly easy to miss. | Keep the immediate GET and refresh on every matching `subscribed` acknowledgement. An acknowledgement and a newer event during one GET share a follow-up. The cost is an extra snapshot read when opening a system. |
| A dropped notification or failed grant lookup could leave a viewer silently behind. | Treat Bun’s `send()` result of `0` as a dropped message and keep queued messages with result `-1`. Close affected sockets on failed delivery or publish-time lookup so reconnect can catch up. The proxy closes both ends on a failed relay. |
| A failed browser handshake can hide a rejected session. A failed refresh could leave a loaded graph looking current. | Check the current HTTP session after a disconnect. Confirmed access loss stops retries. Temporary failures retain backoff. The top bar shows **Live paused** and offers **Retry graph refresh** when a loaded graph fails to refresh. |
| An owner’s save notification can arrive before its HTTP response. A deletion can close the socket before the initiating tab receives the response. | Use the revision observed during conflict recovery to avoid a redundant read. Preserve the lost-write reconciliation action. Clear the initiating tab on `4404` even if the DELETE response is lost. Pass the role and room code directly to **Join again** with a blank key. |
| A reconnect could reach an unindexed database before the first HTTP request. The proxy also normalized a bare `?` away. | Share the product index check between HTTP and upgrades, validate both upgrade headers and reject query strings at the proxy. Record the limits, close codes and retry rules in the shared contract. |

[Shared live contract](../plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md#7-live-viewing-contract-b6) · [Bun send behavior](https://bun.com/docs/runtime/http/websockets#backpressure) · [Browser handshake failures](https://websockets.spec.whatwg.org/#feedback-from-the-protocol)

## Can our current server track edits?

Yes. Our single Bun process and MongoDB can support a first two-person experiment. The limitation is the **unit of a save**. Zenith already tracks local edit versions and a server revision per star system. The client sends the entire graph with `expectedRevision`. MongoDB checks the grant and revision in the same atomic write. A second save based on the previous revision gets a conflict even when it changes an unrelated star. [Client state](../../Zenith/frontend/src/app/session-state.js) · [Save validation](../../Zenith/backend/graph/prepare-save.js) · [Atomic write](../../Zenith/backend/db/universes.js#L178) · [MongoDB concurrency](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/)

Imagine both people open revision 12. Home renames Vega. A collaborator moves Orion. Home’s save commits revision 13. Today the move based on revision 12 conflicts. I’d like the move to apply to revision 13 and produce revision 14 with both changes. Both screens should converge without a page reload.

## What other editors teach us

- **Figma** describes changes by object ID and property. Independent properties can change together. For the same property, the server’s ordering determines the winner. That maps well to star names, colors and positions. I’d be more cautious about silently replacing someone’s description. [Figma’s multiplayer design](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/)
- **Canva** describes WebSockets and Redis for distributing design changes across servers. Its pointer project also illustrates how much more frequently presence can update. That’s a reason to keep a drag preview temporary and save the final position on release. Canva’s public infrastructure account leaves its exact edit-merging policy open. [Canva collaboration](https://www.canva.dev/blog/engineering/enabling-real-time-collaboration-with-rsocket/) · [Canva pointers](https://www.canva.dev/blog/engineering/realtime-mouse-pointers/)
- **Google Docs** historically described operational transformation, which adjusts text edits around concurrent changes. Its public API has a time-sensitive target revision window, usually several minutes after reading, potentially shorter for busy documents. That describes API writes. I found no published browser reload threshold. Zenith compares revision numbers for saves. [Google’s collaboration account](https://drive.googleblog.com/2010/09/whats-different-about-new-google-docs.html?m=0) · [Docs write controls](https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/batchUpdate#WriteControl)

## Where I’d take the conversation

**Who gets to edit?** Two owner sessions can already write, but both can manage access and delete the universe. For a trusted experiment, two owner sessions in a disposable universe would let us study collisions. For a real invitation, I’d favor a separately revocable editor grant with graph access and owner-only administration. [Current permissions](../../Zenith/backend/contracts/model.js#L58)

**What should merge?** I’d start with a rename and a completed move. Keep the last acknowledged graph and the pending local edits. On a conflict, compare the base, the local draft and the latest server graph by stable star ID and property. Apply independent changes to the latest graph and retry with its revision. Preserve the draft for a same-field collision. If a star was deleted, keep its text available to copy and avoid recreating it or its links. This builds on the deferred B5.5b work. [B5.5b](../plans/backend/backend-persistence/phases/b5-frontend-integration/implementation-spec.md)

That first experiment could use the existing HTTP save and WebSocket notifications. If conflicts or full-graph transfers become frequent, I’d consider sending explicit operations such as `renameStar` and `moveStar` with an operation ID for retry deduplication. The server could validate each change against the current graph and acknowledge its committed revision. We can decide separately whether users need a durable history of who changed what.

**What should feel live?** I’d keep WebSockets. Seeing another person move a star while they drag it is useful feedback. Seeing both edits survive a reload is the stronger test of collaboration. I’d prioritize that test, then discuss temporary drag previews and whether two people should be able to type in the same description concurrently.

## Evidence still worth collecting

With separate approval, B6.4.1 can establish the owner/viewer baseline. Record the revision sequence for a successful save, a conflict, a missed update during disconnect, reconnect and revocation. Watch the key focus on rejoin, the paused indicator, and deletion when the socket closes before the HTTP response. B7.1.2 and B7.2.2 cover the DCISM upgrade, cookie and origin forwarding, idle behavior and close codes. Browser, remote and MongoDB integration checks remain pending. [B6 demonstration](../plans/backend/backend-persistence/phases/b6-live-viewing/slices.md#b641--demonstrate-live-viewing-across-two-sessions) · [B7 staging checks](../plans/backend/backend-persistence/phases/b7-staging-acceptance/slices.md)

My question for Home and the orchestrator is whether the first collaborative session should let a guest independently edit the graph, or whether we want to start with two trusted owners and learn from their collisions first. That decision determines how much access work belongs in the first experiment.
