# B2 / P2 — Universe creation and private access slices

> **Status:** B2.1.1 is written and awaiting human review and local verification. The [B1 contracts](../b1-backend-foundation/contracts.md#4-accountless-access-b2) govern backend access. P5 owns frontend create/join integration.

> Source paths beginning with `backend/` are relative to the repository's `Zenith/` application directory.

Sources: [backend plan](../../backend-persistence/backend-persistence-plan.md), [PRD](../../prd/README.md), [B1 slices](../b1-backend-foundation/slices.md), and [frontend integration plan](../../frontend/frontend-integration-plan.md).

## Phase outcome

Create a durable universe, grant owner or viewer access through independent keys and room codes, exchange valid keys for revocable sessions, and read only the authorized universe. The first version supports private owner editing and view-only sharing.

## Shared decisions from B1

- A public room code locates a universe. The owner/viewer key is a separate, cryptographically generated credential. Recovery uses a user-chosen recovery password or a generated high-entropy one-time recovery code (recommended). Those recovery credentials are issued/configured at creation, while actual recovery is B3.
- Persist credential verifiers and role-specific version counters in the universe access record. Never persist plaintext keys or passwords. Use a suitable password-hashing algorithm such as Argon2id for user-selected passwords and a secure digest/verifier for high-entropy random keys.
- Use seven-day sessions scoped to one universe and role, with protected same-origin cookies. Check credential versions, expiry and universe lifecycle before granting access. Follow B1's origin, request-header and cookie rules. B2 finalizes rate limits and trusted proxy settings before exposing the routes.
- A created room returns its new credentials once. The client must communicate safe custody. Session and credential endpoints must prohibit caching. No real accounts, Google Sign-In, editor access or Redis dependency.

## Slice map

| Slice | Outcome | Dependencies | Type |
| --- | --- | --- | --- |
| B2.1.1 | Generate and verify accountless credentials | B1 contracts | AFK |
| B2.4.1 | Protect unauthenticated entry points | B1 HTTP/config, B2.1.1 contract | AFK |
| B2.2.1 | Issue, check and revoke scoped sessions | B1 MongoDB/contracts, B2.1.1 | AFK |
| B2.1.2 | Create a durable universe and owner session | B2.1.1, B2.2.1, B2.4.1 | AFK |
| B2.2.2 | Join an existing universe and log out | B2.1.1, B2.2.1, B2.4.1; fixtures from B2.1.2 | AFK |
| B2.3.1 | Read authorized universe metadata and role | B2.2.1, B2.1.2 | AFK |
| B2.4.2 | Integrated isolation/security regression and handoff | Prior B2 slices | HITL verification |

Credential protection, throttling and session implementation can begin as separate isolated tasks after the interface is agreed. The create and join endpoints may then be independently authored against those contracts. The integration owner mounts routes and owns shared middleware/entry files. All externally reachable create/join routes must have the abuse protections enabled at integration.

## B2.1.1 — Generate and verify universe credentials

**Behavior:** A room can be assigned independent owner/viewer access keys and a separate recovery credential, without storing plaintext secrets.

**Implementation:** [Credential helpers](../../../Zenith/backend/access/credentials.js), [unit tests](../../../Zenith/backend/access/credentials.test.js) and the [backend suite entry](../../../scripts/workspace.js).

**Scope:** Generate cryptographically secure secrets, normalize the agreed room code, implement verifiers with appropriate constant-time comparisons or established password hashing, separate roles and recovery purpose, and define credential version metadata. Use the platform crypto/password APIs after compatibility review.

**Acceptance criteria:**

- [ ] Generated owner/viewer keys are independently random and do not grant each other's roles.
- [ ] The recovery password or one-time code is independently verified and cannot be used as an ordinary session key.
- [ ] Only credential verifiers and versions are prepared for storage; plaintext secrets are returned solely where issuance requires it.

### B2.1.1 handoff for review

- B2.1.2 calls `await issueCredentials(recovery)` with `{ kind: "code" }` or `{ kind: "password", password }`. Invalid or mixed configurations raise `INVALID_REQUEST` for `recovery`. The result contains `record` and `issuance`. Use `record.roomCode` and `record.credentials` in the universe document. Return `issuance` as the response's `credentials` only after the insert succeeds. Password mode returns `recovery: { kind: "password" }`.
- `generateRoomCode()` normalizes six random bytes to 12 uppercase hex characters. B2.1.2 can regenerate just the room code on a confirmed collision and retain the existing credential material for that attempt.
- B2.2.2 normalizes the submitted room code with `normalizeRoomCode` and loads the active universe. Call `verifyAccessKey(universe.credentials, role, key)` with the requested role. On success, use `universe.credentials[role].version` from that same snapshot. Repeat the check on a fresh snapshot after a fence miss.
- B3 calls `await verifyRecoveryCredential(universe.credentials, recovery)` with `{ kind: "code", code }` or `{ kind: "password", password }`. Both verifiers return booleans and require a positive safe-integer version. B3 consumes a code by atomically replacing the recovery credential with the owner key and session. Verification alone leaves the code usable.

Each role key and generated recovery code uses a separate 32-byte draw encoded as 43 unpadded base64url characters. Each stored version starts at 1. The verifier is the lowercase SHA-256 hex digest of the UTF-8 string `<purpose>:<secret>`, where the purpose is `owner`, `viewer` or `recovery`. This binds the digest to its intended use even if stored fields are swapped. The implementation checks the digest format before comparing two 32-byte buffers with `timingSafeEqual`. [Bun random bytes](https://bun.com/reference/node/crypto/randomBytes) · [Bun SHA-256](https://bun.com/reference/node/crypto/createHash) · [Bun secure comparison](https://bun.com/reference/node/crypto/timingSafeEqual) · [Buffer encodings](https://nodejs.org/api/buffer.html#buffers-and-character-encodings)

Recovery passwords use 12–128 well-formed UTF-16 code units, preserving spaces and case. Rejecting unpaired surrogates avoids silently replacing them during encoding. Async `Bun.password.hash` generates a fresh salt and stores an Argon2id PHC string. The selected OWASP baseline uses 19,456 KiB, two passes and one lane. Bun exposes memory and time costs and documents one lane in its PHC output. The helper checks that profile on issuance and before `Bun.password.verify` to bound work. A future cost change must continue accepting previously issued profiles. B2.4.1 owns attempt limits before hashing. [Bun 1.4.5 API](https://github.com/oven-sh/bun/blob/bun-v1.4.5/packages/bun-types/bun.d.ts#L3659-L3755) · [Bun password hashing](https://bun.com/docs/runtime/hashing#bun-password) · [OWASP Argon2id guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#argon2id)

**Verification pending.** The API review used documentation. Local Bun 1.4.5 still needs to confirm the PHC profile, password round trips, encoding, role isolation and storage safety. Keep the acceptance boxes open until verification. After **“Human review approved; run verification.”**, use the repository root.

```powershell
bun --no-env-file test Zenith/backend/access/credentials.test.js
bun --no-env-file scripts/workspace.js test:backend
```

## B2.4.1 — Protect public access and recovery endpoints

**Behavior:** Public room operations reject malformed or excessive attempts safely, including before the recovery route is added.

**Proposed ownership:** `backend/access/rate-limit.js`, `backend/access/request-security.js`, corresponding tests. Integrator owns shared route registration.

**Scope:** Apply request-size limits, input validation, reasonable bounded throttling for key/password attempts and creation, trusted-origin/CSRF policies for browser credential/session operations as appropriate, and non-sensitive errors. Use a bounded single-process limiter initially or an approved MongoDB-backed implementation. Keep a narrow interface for future Redis only if required. Decide proxy trust rules from the actual hosting configuration.

**Acceptance criteria:**

- [ ] Malformed and excessive attempts are rejected with agreed safe errors, including `429` when throttled.
- [ ] Invalid credential responses avoid unnecessary disclosure of room existence, role or verifier details.
- [ ] Session mutation endpoints have explicit origin/CSRF protection, and logs contain no room secrets or session tokens.

**Verification after approval:** Targeted request-security and limiter tests, including reset/expiry, blocked attempts and invalid origins. Confirm routes use the protections in B2.4.2.

## B2.2.1 — Issue and validate scoped sessions

**Behavior:** A valid access exchange receives a temporary session whose universe, role and credential version are verified on subsequent requests.

**Proposed ownership:** `backend/access/session-repository.js`, `backend/access/session-service.js`, `backend/access/authorization.js`, corresponding tests.

**Scope:** Generate opaque session tokens, store only verifiers, set expiry, check current universe lifecycle and role-specific credential version, and provide one authorization guard for downstream endpoints. Use the [B1 universe boundary](../b1-backend-foundation/contracts.md#4-accountless-access-b2) for embedded grants. Prune stale grants before issuance, enforce the overall and viewer caps, and reauthorize after a fence miss. Integrate protected cookie creation/clearing with the B1 response and B2 request-security contracts. Expose a stable revocation interface to B3/B6. Refresh/local use does not require sharing cookie databases across origins. Local and hosted staging may establish independent sessions against the same backend.

**Acceptance criteria:**

- [ ] Owner and viewer sessions resolve only to their associated universe and role.
- [ ] Invalid, expired, revoked or stale-version grants are denied immediately, including before pruning.
- [ ] Logout/revocation clears access, and private session contents are absent from ordinary API responses.
- [ ] The same guard can later enforce owner-only writes and authorized WebSocket upgrades.

**Verification after approval:** Session and authorization unit tests plus isolated MongoDB expiry/session persistence checks. Exercise two distinct session fixtures with different universe and role scopes.

## B2.1.2 — Create a persistent universe

**Behavior:** A visitor can request a named universe and receive its room code, owner/viewer keys and recommended recovery code or configured recovery-password mode, along with an owner session.

**Proposed ownership:** `backend/universes/repository.js`, `backend/universes/create.js`, `backend/universes/create.test.js`. Integrator owns route mounting.

**Scope:** Implement `POST /api/universes`; validate input, generate and persist the new universe and credentials, ensure unique room codes with bounded retry, issue owner session and return only the required one-time secrets. Define what happens if creation/session issuance is interrupted or the network response is lost. Do not silently create extra universes through blind client retries. Use `insertUniverse` to commit the durable record and initial owner grant together with empty galaxy and system arrays.

**Acceptance criteria:**

- [ ] New rooms have stable unique IDs, room codes and independent access/recovery credentials.
- [ ] Creation returns a valid owner session and one-time credential issuance response; a normal read never exposes those secrets or verifiers.
- [ ] Invalid input, collisions and partial failure leave a predictable recoverable state or clean failure.

**Verification after approval:** Create-unit tests and an isolated test database integration case covering creation, unique room codes and owner access. Verify failed creation behavior without live data.

## B2.2.2 — Join a universe and log out

**Behavior:** A new device can submit a room code and owner/viewer key and open the matching universe with the correct permissions.

**Proposed ownership:** `backend/access/join.js`, `backend/access/logout.js`, `backend/access/join.test.js`, `backend/access/logout.test.js`.

**Scope:** Implement `POST /api/sessions` and current-session logout, using the shared credential, throttle and session services. Resolve the requested role using the agreed join contract and enforce uniform failure behavior. Support separate device sessions with the same valid access key.

**Acceptance criteria:**

- [ ] Valid owner and viewer keys establish different scoped sessions, including a new device joining an existing universe.
- [ ] Missing/wrong room codes, keys, roles and expired/revoked credentials fail without returning private data.
- [ ] Logging out one session removes its access without invalidating unrelated sessions or deleting a universe.

**Verification after approval:** Targeted join/logout tests plus approved HTTP integration checks with two separate cookie/session contexts.

## B2.3.1 — Read authorized universe data

**Behavior:** A valid owner or viewer can fetch the permitted universe and role context for later frontend navigation.

**Proposed ownership:** `backend/universes/read.js`, `backend/universes/read.test.js`; shared universe repository accessed through its established contract.

**Scope:** Implement `GET /api/universes/:id` and the agreed active-session lookup if needed by the frontend. Project only public authorized fields. Deny cross-universe IDs, missing sessions and invalid lifecycle state; reserve graph/system expansion for B4.

**Acceptance criteria:**

- [ ] Owners and viewers can read their own universe data and discover their role.
- [ ] Unauthenticated or cross-universe reads fail, with no private data leakage.
- [ ] Responses exclude credential verifiers, tokens and internal metadata; frontend consumers receive the agreed stable ID and hierarchy representation.

**Verification after approval:** API contract tests using one owner, one viewer and another universe, with expected authorization statuses.

## B2.4.2 — Integrate, independently review and hand off

**Proposed ownership:** designated integrator for `backend/server.js`/route composition, tests covering the combined HTTP flow, and `docs/phases/b2-universe-access/handoff.md`.

**Acceptance criteria:**

- [ ] Create → owner join on another session → viewer join → authorized read → logout is documented and testable.
- [ ] Independent review covers credentials, abuse protection, scoped permissions, cookies/CSRF, secrets and database isolation.
- [ ] After approval, relevant unit and authorized integration tests pass or specific environment blockers are documented.
- [ ] B3/B4/B6 agents receive the actual permission guard, session/repository exports and contract examples; P5 receives the agreed HTTP payloads.

**Verification after approval:** `bun --no-env-file test Zenith/backend/access Zenith/backend/universes` from the repository root and the HTTP integration suite covering the above flows with isolated data.

## Execution boundary

The contract, exact file allocations and configuration choices remain proposed until the orchestrator reviews them against B1. All implementation agents write tests and stop for human review before running any tests, build, dev server, setup or runtime verification. Browser and remote checks require separate authorization.
