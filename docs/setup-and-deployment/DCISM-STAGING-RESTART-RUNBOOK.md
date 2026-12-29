# DCISM staging update & restart runbook

Use this checklist whenever you push changes to `origin main` on GitHub and need the detached **DCISM staging backend** (`zenith-staging.dcism.org`, port `20366`) to pick them up.

> Keep runtime credentials, PID files, and logs in `~/.config/zenith/` outside the checkout. Never commit `.env` files or paste secret values into docs or terminal logs.

## Verified layout

| Item | Value |
| --- | --- |
| SSH host | `ssh -p 22072 s24103175@ver.dcism.org` |
| Checkout | `~/zenith-staging.dcism.org/zenith` (branch `main`) |
| Backend port | `20366` (forwarded locally to `127.0.0.1:4300`) |
| Env file | `~/.config/zenith/staging.env` |
| Log file | `~/.config/zenith/staging-api.log` |
| PID file | `~/.config/zenith/staging-api.pid` |
| Public health | `https://zenith-staging.dcism.org/api/health` |

For first-time setup see [DCISM-STAGING-QUICKSTART.md](DCISM-STAGING-QUICKSTART.md). For broader release rules see [DCISM-DEPLOYMENT.md](DCISM-DEPLOYMENT.md).

---

## Step 0 — Local pre-flight (Windows)

Before touching DCISM:

1. **Confirm your changes are actually committed and pushed.** DCISM only gets what is on `origin main` — uncommitted local edits will never appear after a pull.
   ```powershell
   git status --short --branch
   git log -n 5 --oneline
   ```
   If you are ahead or have uncommitted changes, commit and push first. Record the target commit SHA (for example `43afe54`).
2. **Check for breaking data or validator changes.** If the new backend tightens validation (such as changing room code or key formats), clean up or migrate incompatible staging records **while the old backend is still running** — a stricter validator can reject old records even during deletion.
3. **Note if dependencies or indexes changed:**
   - Did `bun.lock` change? Plan to run `bun install --frozen-lockfile` on DCISM.
   - Did `Zenith/backend/db/indexes.js` change? Plan to review and run the additive index bootstrap before restarting.

---

## Step 1 — Connect to DCISM and pull `main`

```bash
ssh -p 22072 s24103175@ver.dcism.org
cd ~/zenith-staging.dcism.org/zenith || exit 1
git status --short --branch
```

If the checkout is clean and on `main`:

```bash
git pull --ff-only origin main
git rev-parse --short HEAD
```

Confirm the printed SHA matches the commit you pushed.

If `bun.lock` changed in this release:

```bash
~/.bun/bin/bun install --frozen-lockfile
```

If `Zenith/backend/db/indexes.js` changed in this release (and you verified compatibility):

```bash
~/.bun/bin/bun --no-env-file --env-file="$HOME/.config/zenith/staging.env" scripts/workspace.js backend:indexes
```

*(Note: `Zenith/frontend/dist/` does not need to be rebuilt on DCISM while you are running the frontend locally over the SSH tunnel.)*

---

## Step 2 — Find and confirm the current backend PID

Use `-ww` so `ps` does not truncate the command line — never kill a PID without confirming it is `Zenith/backend/server.js`.

**Option A — Check the saved PID file (normal case):**
```bash
cat ~/.config/zenith/staging-api.pid
ps -ww -fp "$(cat ~/.config/zenith/staging-api.pid)"
```

**Option B — Check what is listening on port `20366`** *(best if the PID file is missing or stale)*:
```bash
ss -ltnp 'sport = :20366'
```
Look for `pid=<NUMBER>` at the end of the line, then inspect it:
```bash
ps -ww -fp <PID>
```

**Option C — Search directly by command:**
```bash
pgrep -af 'Zenith/backend/server.js'
```

---

## Step 3 — Stop the old process cleanly

Replace `<PID>` with the confirmed PID (or `"$(cat ~/.config/zenith/staging-api.pid)"` once verified):

```bash
kill <PID>
```

Wait until port `20366` shows **no listener**:

```bash
ss -ltn 'sport = :20366'
```

If the process has not exited after ~10 seconds (matching the backend's 10 s shutdown timeout), check `ps -ww -fp <PID>` and `tail -n 30 ~/.config/zenith/staging-api.log` before deciding whether to force-stop it with `kill -9 <PID>`.

---

## Step 4 — Start the updated backend

```bash
umask 077
nohup ~/.bun/bin/bun --no-env-file --env-file="$HOME/.config/zenith/staging.env" Zenith/backend/server.js >> "$HOME/.config/zenith/staging-api.log" 2>&1 < /dev/null &
echo $! > "$HOME/.config/zenith/staging-api.pid"
```

Verify the new process is running and healthy:

```bash
ps -ww -fp "$(cat ~/.config/zenith/staging-api.pid)"
curl -i http://127.0.0.1:20366/api/health
```

Expected response: HTTP `200` with `{"data":{"status":"ready"}}`.

If it fails, inspect recent startup logs:

```bash
tail -n 30 ~/.config/zenith/staging-api.log
```

Type `exit` to close SSH — the detached backend keeps running.

---

## Step 5 — Verify from Windows

1. **Public staging health:**
   ```powershell
   curl.exe -i https://zenith-staging.dcism.org/api/health
   ```
2. **SSH tunnel health** *(port `4300`; reconnect the tunnel if this fails)*:
   ```powershell
   curl.exe -i http://127.0.0.1:4300/api/health
   ```
   To reopen the tunnel if needed:
   ```powershell
   ssh -N -o ExitOnForwardFailure=yes -p 22072 -L 127.0.0.1:4300:127.0.0.1:20366 s24103175@ver.dcism.org
   ```
3. **Local frontend proxy health** *(port `3000`)*:
   ```powershell
   curl.exe -i http://127.0.0.1:3000/api/health
   ```
   Restart `bun --no-env-file scripts/workspace.js dev` only if frontend code or `scripts/api-proxy.js` changed and hot reload did not pick it up.

---

## Quick troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `400 "The request is invalid."` on create/join | Local frontend and DCISM backend are on different commits | Run Steps 0–4 so DCISM matches your local `main` SHA |
| `403 "This operation is not permitted."` in private window | `localhost:3000` vs `127.0.0.1:3000` `Origin` mismatch (or privacy extension stripping `Origin`) | Open the exact origin listed in `ZENITH_ALLOWED_ORIGINS` (normally `http://127.0.0.1:3000`) |
| `502 API_UNAVAILABLE` | SSH tunnel on `4300` dropped, or backend on `20366` stopped | Check `https://zenith-staging.dcism.org/api/health`, then reconnect the SSH tunnel |
| `503 DATABASE_UNAVAILABLE` | MongoDB unreachable or credentials invalid | Check `tail -n 30 ~/.config/zenith/staging-api.log` |
| Backend fails to bind port `20366` | Old process is still running | Check `ss -ltnp 'sport = :20366'`, stop the old PID, then retry Step 4 |
| `git pull --ff-only` refuses | Dirty files or wrong branch on DCISM | Check `git status --short --branch`; do not overwrite unexpected changes blindly |
| `ps` shows truncated `CMD` | Terminal width clipped the command | Re-run with `ps -ww -fp <PID>` |
| `staging-api.pid` missing or points to nothing | Process was started manually without updating the PID file | Use `ss -ltnp 'sport = :20366'` or `pgrep -af 'Zenith/backend/server.js'` |

---

## Rollback (if a release breaks staging)

1. Confirm whether any new MongoDB documents are incompatible with the previous backend version.
2. Note the current SHA (`git rev-parse --short HEAD`), then check out the previous approved SHA on DCISM (`git checkout <PREVIOUS_SHA>` — or revert cleanly on `main` and pull).
3. Repeat Steps 2–5 to stop the broken process, start the previous revision, and re-verify health.
4. Once fixed, return the checkout to `main` (`git checkout main && git pull --ff-only origin main`).
