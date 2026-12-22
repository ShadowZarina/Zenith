# Resetting the DCISM staging checkout

This is an operator runbook for a separately authorized release. No remote reset, clone or deployment was performed during the layout refactor. The reviewed source must first be committed and available on remote `main`. Production has its own checkout and uses `production`.

## Target layout

```text
$HOME/
├── zenith-staging-release/     # private source checkout, main
├── zenith-production-release/  # private source checkout, production
├── .config/zenith/             # private environment files
├── zenith-staging.dcism.org/   # public staging frontend assets only
└── zenith.dcism.org/           # public production frontend assets only
```

Confirm actual paths and SSH settings in the DCISM panel. A historical staging checkout was reported inside the staging public root. Its relocation remains unconfirmed. Each environment has separate API configuration, process, port, database and database user.

## Inspect before changing anything

Connect using the account-specific panel details. The supplied department guide lists `ver.dcism.org` and port `22072`.

```bash
ssh -p 22072 <dcism-ssh-username>@ver.dcism.org
```

In the SSH shell inspect the known locations.

```bash
ls -ld "$HOME/zenith-staging-release" "$HOME/zenith-staging.dcism.org" "$HOME/zenith-staging.dcism.org/zenith-staging-release" "$HOME/zenith.dcism.org"
```

For an existing private staging checkout, inspect its physical path, remote, branch, status and revision.

```bash
cd "$HOME/zenith-staging-release" || exit 1
pwd -P
git rev-parse --show-toplevel
git remote get-url origin
git branch --show-current
git status --short --branch
git log -1 --oneline
```

Confirm the remote is the intended Zenith repository, branch is `main`, and the checkout is outside both public roots. Keep private credentials outside the checkout and public roots. If a source checkout is inside a public root, arrange its removal from web access through the hosting operator before publishing. Preserve any local work and configuration privately.

## Preferred recovery for the layout change

After the reviewed revision is available on `main`, clone into a new unused private path. Use the approved existing deploy credentials for a private repository.

```bash
RELEASE="$HOME/zenith-staging-next"
test ! -e "$RELEASE" || exit 1
git clone --branch main --single-branch https://github.com/ShadowZarina/Zenith.git "$RELEASE" || exit 1
cd "$RELEASE" || exit 1
git status --short --branch
git rev-parse HEAD
```

Compare the SHA with the approved release. Keep the old private checkout until the new one is accepted. Update the staging supervisor's working directory and configuration only through the authorized hosting process. Production remains untouched.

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

The workspace lockfile must be regenerated and reviewed locally before the new revision is promoted. Once the approved lockfile is committed, install from the checkout root with `bun install --frozen-lockfile` and build with `bun run build`. Publish only the contents of `Zenith/frontend/dist/` to the confirmed staging document root using the [deployment guide](DCISM-DEPLOYMENT.md).

Configure the staging API with its own private environment and approved supervisor. Initialize indexes and start the API only with separate authorization. A Git reset or fresh clone does not reset MongoDB. Use the [MongoDB setup guide](DCISM-MONGODB-SETUP.md) for isolation and topology requirements. Browser, database and remote acceptance each remain separately authorized.
