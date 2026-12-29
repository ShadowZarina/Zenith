# Resetting the DCISM staging checkout

Use this runbook for a separately authorized release. The reviewed revision must be available on remote `main`. Production has its own checkout and branch.

## Target layout

```text
$HOME/
├── .config/zenith/                    # private environment, logs and PID
├── zenith-staging.dcism.org/zenith/   # staging checkout, main
└── zenith.dcism.org/zenith/           # planned production checkout
```

Confirm Custom Application Hosting before using the staging path. The domain directory contains the repository and must stay outside static serving. Keep each environment's API, port, database and credentials separate.

## Inspect before changing anything

Connect using the account-specific panel details. The supplied department guide lists `ver.dcism.org` and port `22072`.

```bash
ssh -p 22072 <dcism-ssh-username>@ver.dcism.org
```

In the SSH shell inspect the staging checkout.

```bash
cd "$HOME/zenith-staging.dcism.org/zenith" || exit 1
pwd -P
git rev-parse --show-toplevel
git remote get-url origin
git branch --show-current
git status --short --branch
git log -1 --oneline
```

Confirm the remote is the intended Zenith repository, the branch is `main`, and the physical path is the staging checkout. Preserve local work and private configuration outside the checkout.

## Fresh checkout for recovery

After the reviewed revision is available on `main`, clone into a new unused private path. Use the approved existing deploy credentials for a private repository.

```bash
RELEASE="$HOME/zenith-staging-next"
test ! -e "$RELEASE" || exit 1
git clone --branch main --single-branch https://github.com/ShadowZarina/Zenith.git "$RELEASE" || exit 1
cd "$RELEASE" || exit 1
git status --short --branch
git rev-parse HEAD
```

Compare the SHA with the approved release. Keep the existing checkout until the new one is accepted. The temporary checkout is for review. For an authorized switch, stop the verified staging process, retain the existing checkout as a private backup and place the reviewed checkout at the canonical staging path. Use the [quickstart](DCISM-STAGING-QUICKSTART.md) to restart.

## Alternative for a dedicated clean staging checkout

If the existing private checkout is confirmed disposable and clean, fetch and review the target revision first. A hard reset discards tracked changes and may remove untracked paths that obstruct tracked files. Preserve local work and secrets outside the checkout before considering it.

```bash
test "$(git branch --show-current)" = main || exit 1
test -z "$(git status --porcelain)" || exit 1
git fetch origin main || exit 1
git log -1 --oneline origin/main
git rev-parse origin/main
```

After independently confirming the target SHA and the clean private path, an operator may create a backup branch and reset the staging checkout.

```bash
git branch "backup/staging-$(date +%Y%m%d-%H%M%S)" HEAD || exit 1
git reset --hard origin/main || exit 1
git status --short --branch
```

Preview untracked leftovers with `git clean -nd` if needed. Review any removal individually. Avoid blanket cleanup of ignored files, environment files, backups and public roots.

## Continue after source review and approval

Use the approved root lockfile (`bun install --frozen-lockfile`) and build (`bun --no-env-file scripts/workspace.js build`) inside the staging checkout. The running staging Custom App uses port 20366. Keep the checkout and build inside the selected application layout.

Use the [quickstart](DCISM-STAGING-QUICKSTART.md) for the staging process and health checks. A Git reset or fresh clone leaves MongoDB intact. Follow [MongoDB setup](DCISM-MONGODB-SETUP.md) for the separately authorized database checks.
