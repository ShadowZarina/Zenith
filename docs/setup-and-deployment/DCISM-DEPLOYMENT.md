# Zenith deployment on DCISM

## Source and environment layout

The [staging quickstart](DCISM-STAGING-QUICKSTART.md) covers the running Custom App. Keep configuration, PID files and logs in `~/.config/zenith` outside both checkouts.

| Environment | Branch | Checkout | Hosting |
| --- | --- | --- | --- |
| Staging | `main` | `~/zenith-staging.dcism.org/zenith` | Custom Application Hosting, port 20366 |
| Production | `production` | `~/zenith.dcism.org/zenith` | Planned, confirm the hosting mode and port first |

The domain directories contain source checkouts. Require Custom Application Hosting before using this layout. Do not expose either checkout through a static document root. Use independent application processes, environment files, databases and users. The local frontend proxies `/api` through the SSH tunnel on port 4300.

The deployed staging API serves health only. The operator started it with `nohup` and the [post-move checks](DCISM-STAGING-QUICKSTART.md) confirmed public HTTPS and local forwarding. The [standalone MongoDB changes](../plans/backend/backend-persistence/phases/b1-backend-foundation/handoff.md) passed local and isolated integration tests. Deployment requires separate approval. Crash/reboot supervision, hosted frontend delivery and WebSocket routing remain future work.

## Prepare a release

1. Review the intended commit and its root `bun.lock`. Complete the approved checks in the [B1 verification commands](../plans/backend/backend-persistence/phases/b1-backend-foundation/handoff.md#verification-commands). Confirm the staging Custom App and its port in DCISM.
2. Confirm a clean checkout, branch and revision. Use the [staging reset guide](DCISM-STAGING-RESET.md) only if recovery is needed.
3. Promote the reviewed staging revision to `production` only after staging acceptance. Record the release SHA, Bun version and rollback revision for each environment.

## Build the frontend for a reviewed release

For a separately authorized staging release, inspect the checkout on DCISM.

```bash
cd "$HOME/zenith-staging.dcism.org/zenith" || exit 1
git status --short --branch
git branch --show-current
git rev-parse HEAD
~/.bun/bin/bun --version
```

After confirming the clean `main` checkout, update with `git pull --ff-only origin main`. Compare the resulting SHA with the approved release before installing or building. Use the respective checkout and `production` branch for a separately approved production release.

```bash
~/.bun/bin/bun install --frozen-lockfile
~/.bun/bin/bun --no-env-file scripts/workspace.js build
test -f Zenith/frontend/dist/index.html || exit 1
```

The build creates `Zenith/frontend/dist/` inside the checkout. The Custom App forwards HTTP requests to the running process. Copying files to the domain directory alone cannot publish the frontend. A future hosted release needs an approved route for these assets alongside the API. Keep static serving confined to the generated frontend directory.

## Backend setup and recovery

Use the [staging quickstart](DCISM-STAGING-QUICKSTART.md) for the detached process and [MongoDB setup](DCISM-MONGODB-SETUP.md) for private configuration. Review the target's records and indexes before separately authorizing the revised bootstrap. Recheck public and tunneled health after a release.

For rollback, review data compatibility, restore the previous approved SHA and matching configuration, and rebuild its assets. A source rollback leaves MongoDB data intact.
