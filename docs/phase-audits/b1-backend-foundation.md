# B1 backend audit and B2.1.1 credential review

**Verdict.** The B1 storage and graph helpers provide a sound foundation for the next slices. The main integration risk is treating a successful database write as proof that the caller was authorized and the graph was current. Those checks belong to the services that prepare the write.

This is a source review of the local checkout against the [B1 contracts](../plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md) and [B2 slice plan](../plans/backend/backend-persistence/phases/b2-universe-access/slices.md). The results below come from earlier approved runs. This review ran no tests or remote checks. The current [HTTP handler](../../Zenith/backend/http.js) exposes health only. The [frontend adapter](../../Zenith/frontend/src/api/index.js) still simulates product operations.

## What the evidence establishes

| Area | Finding | Evidence |
| --- | --- | --- |
| B1 storage | One version-2 universe contains its hierarchy, graphs, credentials and grants. A conditional replacement protects the whole document. | The [B1 report](../plans/backend/backend-persistence/phases/b1-backend-foundation/handoff.md#standalone-verification-results) records 52 passing local tests and two isolated DCISM MongoDB tests. The latter covered uniqueness, a write race, stale replacements, deletion and cleanup. |
| B1 graph rules | The validator checks the submitted snapshot against an authorized parent, checks endpoints and rejects duplicate links in either direction. | [Graph tests](../../Zenith/backend/graph/validate.test.js) cover valid snapshots, invalid parents, duplicate links, omitted stars, malformed fields and size limits. |
| B2.1.1 credentials | Owner, viewer and recovery secrets have distinct purposes. The stored record contains verifiers and versions. | The [B2.1.1 report](../plans/backend/backend-persistence/phases/b2-universe-access/slices.md#b211--generate-and-verify-universe-credentials) records nine passing credential tests within 61 passing backend tests. The current file includes later B2.4.1 validation changes pending verification. |

## Which save wins?

Imagine two devices open the same system. The laptop moves a star and the phone adds a link. Both start with **universe fence 7** and **system revision 3**. The two counters answer different questions.

- `writeFence` asks whether anything in this universe changed since the server read it. A join, logout or graph save can advance it.
- `expectedRevision` asks whether the particular graph the owner edited has changed. The browser sends this number with the draft. The planned B4 service checks it against the selected system.

The first conditional replacement MongoDB applies while the fence still matches wins. Device type, click time and response arrival order give no priority. The storage helper checks the universe ID, schema version, active state and fence, increments the fence and uses `upsert: false`. A lost race returns `null`. [Storage helper](../../Zenith/backend/db/universes.js) · [MongoDB single-document atomicity](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/)

| What committed first | What the second request must do |
| --- | --- |
| Laptop saved the same system | The fence advances to 8 and the system revision to 4. After reauthorization, the phone's expected revision 3 is stale. Return 409 `REVISION_CONFLICT` with revision 4 and preserve the phone's draft. |
| A viewer joined or another system changed | The fence advances to 8 while this system stays at revision 3. Reload, reauthorize and rebuild the change from the latest universe. A bounded retry can use the original expected revision 3. |
| The phone's session logged out or was revoked | Reload and deny the stale session before revealing graph details. A separate valid session can still operate. |
| The universe entered deletion | The active-state predicate fails. Deny further writes. Cleanup can remove the marked document without a stale save recreating it. |
| The save succeeded but the response was lost | Fetch the latest authorized snapshot and reconcile the outcome before retrying. A missing response alone cannot tell the client whether the save committed. |

These are the [B3/B4 coordination rules](../plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md#6-write-coordination-deletion-and-graph-saves-b3b4). The [isolated race test](../../Zenith/backend/testing/mongodb.integration.test.js) sent two identical revision changes and checked that exactly one committed. It established the storage behavior without identifying a winning device or exercising two distinct graph edits through HTTP.

## Findings and follow-up checks

### 1. High priority for B4 — preserve authorization and graph intent on retry

`commitUniverseMutation` accepts a server-built replacement. It checks identity and aggregate structure. The caller supplies the authorized snapshot, the validated graph and the next system revision. The storage helper has no caller identity or original graph revision to compare. A service that simply copies the latest fence onto an old draft could overwrite a newer edit or undo a logout.

**Acceptance check.** Race two different edits from the same revision. Assert that the stored graph equals the winning draft, the losing owner receives 409 and the original losing draft survives. Repeat with an unrelated system change, then with a logout between read and write. Verify the retry preserves the unrelated change and the logged-out session cannot write. [B4 save plan](../plans/backend/backend-persistence/phases/b4-graph-persistence/slices.md#b441--commit-a-revision-aware-save)

### 2. Medium priority for B5 — protect edits made during a save

The current `mark-saved` reducer can replace the graph with the returned snapshot and clears the dirty flag for that system. If the owner moves a second star while the first save is pending, an unconditional acknowledgement could erase the new edit. This is an integration risk in the future autosave path. [Session reducer](../../Zenith/frontend/src/app/session-state.js)

**Acceptance check.** Delay the first response, make a second edit, then release the first response. The client should advance the acknowledged revision and retain the newer draft as dirty. Only the acknowledgement for that draft should clear it. [B5 autosave plan](../plans/backend/backend-persistence/phases/b5-frontend-integration/slices.md#b551--autosave-edits-and-resolve-conflicts)

### 3. Medium priority for B2 — constrain the stored record

The [credential helper](../../Zenith/backend/access/credentials.js) returns `record` and `issuance` separately. Generated keys use purpose-specific SHA-256 verifiers. Password recovery uses salted Argon2id. The aggregate validator checks grant structure and deletion markers, but active records have no strict top-level field allowlist. An accidental spread of the entire issuance result could persist secrets.

**Acceptance check.** Build the new universe from explicit fields and inspect the document passed to `insertUniverse`. Assert that the owner key, viewer key, recovery code and password are absent. Verify the one-time response contains only the intended issuance values after a successful insert. The [credential tests](../../Zenith/backend/access/credentials.test.js) already check the helper's output. B2.1.2 needs the equivalent check at the database boundary. B3 owns consuming and replacing the recovery code.

### 4. Medium priority for B4 — measure the cost of replacing the universe

The [aggregate validator](../../Zenith/backend/db/universes.js) checks a 12 MiB budget with 128 KiB reserved for metadata and 11.875 MiB for hierarchy and graphs. The limits also include 16 galaxies, 64 systems and 64 grants with at most 63 viewers. The [index bootstrap](../../Zenith/backend/db/indexes.js) avoids a TTL index on embedded sessions because expiry could remove the entire universe. The application checks expiry and prunes stale grants during issuance.

**Acceptance check.** Use small and near-limit fixtures to measure save latency and retries when a viewer joins during editing. A single star move currently replaces the whole universe in MongoDB. Test that a capacity rejection preserves the draft and leaves room for access changes. The [capacity examples](../plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md#universe-capacity-and-autosave-costs) are estimates.

### 5. Graph validation — keep the boundary explicit

The [graph validator](../../Zenith/backend/graph/validate.js) checks IDs, parent IDs, finite positions, metadata, unique unordered endpoint pairs and the 1 MiB JSON budget. Deleting a star requires the client to omit its incident links in the same snapshot. The validator rejects dangling links. The aggregate validator checks that graph arrays exist, so the save service must call `validateGraphSave` with parent IDs derived from the authorized system before writing.

**Acceptance check.** Submit an otherwise valid graph with a foreign parent or a leftover link to a removed star. Confirm rejection before any write or notification. Then submit the complete corrected snapshot and verify one revision increment. [B4 validation plan](../plans/backend/backend-persistence/phases/b4-graph-persistence/slices.md#b431--validate-an-owners-graph-draft)

## Live viewing and simultaneous editing

The Google Docs analogy fits the experience of seeing another person's saved changes appear automatically. Zenith's [B6 plan](../plans/backend/backend-persistence/phases/b6-live-viewing/slices.md) gives the owner editing rights and viewers read-only access. The owner saves over HTTP. After acknowledgement, the server sends `system.updated` over a **WebSocket** with the universe ID, system ID and revision. The viewer fetches the latest authorized snapshot. Reconnecting uses the same fetch to catch up.

A WebSocket keeps an open connection between the browser and server. A webhook sends an HTTP request to a registered endpoint when an event occurs. Zenith's planned browser updates use WebSockets. [WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API) · [Webhook delivery](https://docs.github.com/en/webhooks/about-webhooks)

Simultaneous editing would require a separate product decision about how to combine competing actions. For example, if one editor removes a star while another adds a link to it, Zenith needs a rule for the link and a way to explain the outcome. The current plan preserves the losing draft for explicit resolution. [Product scope](../prd/README.md) · [Live viewing contract](../plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md#7-live-viewing-contract-b6)
