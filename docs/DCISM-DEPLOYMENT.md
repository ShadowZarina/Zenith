# Zenith deployment on DCISM

## Source and environment layout

The repository contains a private Bun workspace with `Zenith/frontend/` and `Zenith/backend/`. Install dependencies from the repository root using the single root `bun.lock`. The frontend builds to `Zenith/frontend/dist/`. Publish only the contents of that directory to a public document root.

| Environment | Source branch | Private checkout | Public document root (confirm in panel) |
| --- | --- | --- | --- |
| Staging | `main` | `~/zenith-staging-release` | `~/zenith-staging.dcism.org` |
| Production | `production` | `~/zenith-production-release` | `~/zenith.dcism.org` |

These are independent source checkouts. Keep Git metadata, source, dependencies, backups and environment files outside the public roots. Each environment needs its own API process, assigned loopback port, private configuration, MongoDB database and restricted database user. Local frontend development may later use the staging API through an approved SSH tunnel and a local proxy. The current development server serves the frontend only.

The current backend implements health/readiness only. Product routes, WebSocket handling and frontend API integration belong to later phases. Confirm DCISM's Custom App supervisor, HTTPS reverse proxy, HTTP routing and eventual WebSocket upgrade support before enabling those features. The hosting topology and MongoDB transaction capability remain unverified.

## Prepare a release

1. Review the source and regenerate the workspace lockfile from the root using the intended Bun executable after approval. Review the resulting lockfile before using frozen installs. The preserved lockfile predates the workspace manifests.
2. Complete separately approved local verification. The approved B1 checks cover the previous layout only. See the [layout handoff](repository-layout-handoff.md) for the commands and remaining gates.
3. Promote the reviewed staging source revision to `production` only after staging acceptance. Record the full source SHA for each release. Build output is generated per checkout and stays ignored by Git.
4. Confirm the actual private checkout paths, public document roots and account-specific SSH details in DCISM. Use the [staging reset guide](DCISM-STAGING-RESET.md) for a fresh private checkout when the old layout is uncertain.

## Build and publish a frontend

These are operator instructions for a separately authorized deployment. Work in the appropriate private checkout. Confirm the branch, clean working tree, reviewed SHA and intended Bun version before installing or building. The baseline is Bun 1.4.5. If the host cannot build, use a clean local checkout of the same SHA and transfer its built files via SFTP.

For staging, after confirming `~/zenith-staging-release` is the intended private checkout

```bash
cd "$HOME/zenith-staging-release" || exit 1
git status --short --branch
git branch --show-current
git rev-parse HEAD
```

After confirming the checkout is clean and the branch is `main`, update with `git pull --ff-only origin main` and compare the resulting SHA with the approved release. For production use its separate checkout, branch `production` and `git pull --ff-only origin production`. Stop if the SHA or branch differs.

```bash
bun --version
bun install --frozen-lockfile
bun run build
test -f Zenith/frontend/dist/index.html || exit 1
```

Inspect the generated bundle and ensure it contains only public frontend assets. Confirm the document root in the panel. The following staging example backs up existing public files outside the web root and publishes the entry page last. Use the confirmed production root for a production release.

```bash
DOCROOT="$HOME/zenith-staging.dcism.org"
test -d "$DOCROOT" || exit 1
mkdir -p "$HOME/zenith-staging-backups" || exit 1
tar -czf "$HOME/zenith-staging-backups/$(date +%Y%m%d-%H%M%S).tar.gz" -C "$DOCROOT" . || exit 1
rsync -av --exclude='/index.html' Zenith/frontend/dist/ "$DOCROOT/" || exit 1
cp Zenith/frontend/dist/index.html "$DOCROOT/index.html.next" || exit 1
mv -f "$DOCROOT/index.html.next" "$DOCROOT/index.html" || exit 1
```

For SFTP, upload the contents of `Zenith/frontend/dist/` with relative paths intact and upload `index.html` last. Preserve host configuration and older hashed assets until they can safely be retired. Check HTTPS, startup and interactions through separately authorized acceptance. Record the source SHA, Bun version and backup location.

## Backend setup and recovery

Follow [MongoDB setup](DCISM-MONGODB-SETUP.md) for private configuration and topology questions. The supervisor must supply the corresponding environment variables to the backend process. From the checkout root, `bun run backend:indexes` initializes indexes and `bun run backend:start` starts the API. Both require the appropriate environment and explicit authorization before execution. Configure the hosting proxy to forward `/api` to the matching loopback port. Confirm readiness at `/api/health` after authorized startup. A successful ping does not establish transaction support.

To roll back frontend assets, restore the recorded backup or rebuild the previous approved SHA in a private checkout and publish the build output from that revision. Review backend and data compatibility before changing a running API revision. Restore the corresponding supervisor configuration through the approved hosting process. A source rollback does not reset MongoDB. Do not delete databases or users as part of a release rollback.
