# Repository layout and DCISM handoff

## Review status

The workspace uses the requested nested `Zenith/` application directory, with documentation at the repository root. The restructuring and DCISM test-name correction are source-complete and await human review. Verification and workspace lockfile regeneration are pending.

The [B1 verification report](phases/b1-backend-foundation/handoff.md) records the earlier approved baseline of 30 backend tests, 19 frontend tests and a successful static build on Bun 1.4.5. Those results apply to the previous layout and source. They do not verify this refactor or the new guard cases.

## Files for review

| Location | Change |
| --- | --- |
| `Zenith/frontend/` | Contains the existing HTML, React source, tests, Tailwind configuration and build/dev scripts. The build writes `Zenith/frontend/dist/`. The manifest owns React, React Flow and frontend tooling. |
| `Zenith/backend/` | Contains the B1 API, contracts, validation, indexes and tests. The private manifest owns `mongodb@6.22.0`. The test-name guard, example configuration and regression cases are in `config.js`, `config.test.js` and `testing/fixture-safety.test.js`. |
| `package.json`, `bunfig.toml`, `scripts/workspace.js` | Added the private root workspace and command dispatcher. Bun's `run.bun` setting aliases the script's `node` command to the invoking Bun executable. Commands run the relevant frontend or backend entry points using that executable. Unit test paths exclude the integration suite. |
| `bun.lock` | Preserved the previously regenerated lockfile at the root. It describes the former single package and needs workspace regeneration. No dependency installation was performed. |
| `README.md`, `docs/DCISM-*.md` | Described root commands, independent source checkouts, frontend publication and private backend configuration. |
| `docs/phases/b1-backend-foundation/`, `docs/phases/p0-frontend-shell/handoff.md`, `docs/canvas-prototype/README.md` | Added layout guidance and updated current command references. Historical implementation and verification records remain available. |

Existing ignored dependency caches were preserved. Review their ownership before moving any stale caches aside for a clean install.

## Architecture decisions

The root workspace declares `Zenith/frontend` and `Zenith/backend`. Each package has its own dependency manifest, and both share one root lockfile. The root commands delegate to package-owned entry files. Each package moved as a unit, preserving its internal relative imports and named exports. Frontend/backend integration continues through the HTTP API.

### Repository layout decision

**Decision:** Adopt the nested `Zenith/` application directory requested by the repository owner, with `docs/` and the workspace tooling at the Git repository root.

The original repository was a single frontend prototype. The P0 shell and B1 API introduced distinct application responsibilities, dependency sets and execution entry points. Keeping the packages together inside `Zenith/` matches the owner's repository convention. The root workspace provides one dependency installation, lockfile and command interface for both applications.

| Original location | Current location | Reason |
| --- | --- | --- |
| `index.html` | `Zenith/frontend/index.html` | Keep the browser entry point with its frontend sources. |
| `src/` | `Zenith/frontend/src/` | Preserve the component and graph module directory hierarchy. |
| `scripts/build.js`, `scripts/dev.js` | `Zenith/frontend/scripts/` | Keep frontend tooling with the HTML entry point and Tailwind plugin. |
| `bunfig.toml` | `Zenith/frontend/bunfig.toml` | Scope the static server plugin to the frontend. The new root config controls workspace script execution. |
| `package.json` | Root workspace manifest and `Zenith/frontend/package.json` | Keep root command entry points and give the frontend its own dependency manifest. |
| B1 API foundation | `Zenith/backend/` | Keep server configuration, driver, contracts, validation and tests within the backend package. |
| `bun.lock` | Repository root | Preserve the pre-workspace dependency resolutions until the approved workspace lockfile regeneration. |
| `docs/` | Repository root | Keep product, phase, and deployment documentation accessible to both packages. |

The resulting import boundary keeps module-relative paths within each package and uses the root dispatcher for working-directory changes. Package paths in runbooks and release commands are relative to the repository root.

### Commit trail

| Commit | Scope |
| --- | --- |
| `3db3408` | Exact original frontend relocation. Git records all 18 original files as 100% renames, including the original package and bundler configuration. |
| `016365b` | Existing P0 shell and canvas changes recorded in the relocated frontend. |
| `02f2282` | B1 backend foundation and DCISM test-database isolation correction. |
| `7df722a` | Workspace manifests, root command routing and frontend build location. The lockfile is the preserved pre-workspace baseline. |

The relocation commit captures paths before subsequent source and configuration changes. The completed workspace is the review target for the next verification run.

### Generated frontend artifacts

At the refactor audit, `main` had no tracked or present application build directory. The existing `dist/` ignore rule applies to the nested build output as well. The production branch at `4252480` carries the historical static beta bundle under the old root `dist/` path. That bundle is a release artifact for its original revision.

The new output directory is `Zenith/frontend/dist/`. Build it from the approved source revision and publish its contents to the corresponding DCISM public document root. Future staging and production source checkouts use the same package layout, while their published assets, API configuration and databases remain environment-specific. The existing committed production bundle requires a separate release promotion decision.

The runtime baseline is Bun 1.4.5. A previously installed dependency exposed a Bun 1.4.3 shim. The root `bunfig.toml` enables Bun's package-script alias for `node`, and the dispatcher starts its children through `process.execPath`. The dispatcher checks the minimum version. If the alias does not work in the selected runtime, invoke the dispatcher directly with the intended Bun executable, for example `<absolute-bun-path> --no-env-file scripts/workspace.js test`. Resolve the executable path locally. Record the actual version during approved verification.

The test guard accepts `zenith_test_<suffix>` and `<account>_zenith_test_<suffix>`. Account and suffix syntax, length limits and deployment suffix rejection are specified in [the B1 contracts](phases/b1-backend-foundation/contracts.md). Test mode still requires explicit test-only credentials, rejects deployment variables and checks the URI's default database. Integration fixtures also require the explicit run switch and verify the selected database name. Names alone cannot establish database privileges or isolation.

## Commands after approval

From the repository root, after explicit dependency setup approval, use the intended Bun executable to run `bun install --no-env-file`. This must update the root lockfile for the workspace manifests and may change local dependency caches. Review the resulting dependency resolutions, including the pinned MongoDB driver, before relying on `bun install --frozen-lockfile`.

After the explicit **“Human review approved; run verification.”** instruction, and once dependency setup is approved and complete, the local verification commands are

```powershell
bun run test:frontend
bun run test:backend
bun run build
```

`bun run test` runs both unit suites in sequence. The expected build entry is `Zenith/frontend/dist/index.html` with its generated assets. These commands have not been run for this layout. API startup and index initialization require their own approved environment and target. `bun run test:backend:integration` requires separate database authorization and an explicitly isolated test environment. Browser/E2E and remote operations require separate authorization.

## DCISM release boundary

Use separate checkouts for staging and production, each with its own port, configuration and database. The staging Custom App uses `~/zenith-staging.dcism.org/zenith` on `main`. Follow [deployment](DCISM-DEPLOYMENT.md), [staging reset](DCISM-STAGING-RESET.md) and [MongoDB setup](DCISM-MONGODB-SETUP.md) after the corresponding authorization.

The [post-move staging checks](DCISM-STAGING-QUICKSTART.md) confirmed public HTTPS, the SSH API tunnel and local frontend proxy. The [B1 handoff](phases/b1-backend-foundation/handoff.md) records the original transaction failure and the successful single-document integration on DCISM MongoDB 8.0.38 standalone. The corrected local size test passed. Hosted frontend routing and browser acceptance remain pending.
