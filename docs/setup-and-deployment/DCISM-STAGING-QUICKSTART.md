# Zenith staging quickstart

Normal daily setup requires two Windows terminals (the SSH API tunnel and local frontend). The staging backend runs independently on DCISM.

**Post-move check on December 24, 2026 (Philippine time)**

| Health check | Result |
| --- | --- |
| [Public staging](https://zenith-staging.dcism.org/api/health) | HTTP 200, ready |
| [SSH API tunnel on port 4300](http://127.0.0.1:4300/api/health) | HTTP 200, ready |
| [Frontend proxy on port 3000](http://127.0.0.1:3000/api/health) | HTTP 200, ready |

All three returned `{"data":{"status":"ready"}}` on the deployed B1 version. The temporary frontend also served `/` with HTTP 200 and was stopped afterward. These checks predate the [standalone MongoDB redesign](../plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md).

**Staging layout**

- Checkout: `~/zenith-staging.dcism.org/zenith` (branch `main`, containing `Zenith/frontend/` and `Zenith/backend/`).
- Private runtime configuration: `~/.config/zenith/staging.env`.
- Private process log and PID: `~/.config/zenith/staging-api.log` and `~/.config/zenith/staging-api.pid`.

Keep the staging domain on Custom Application Hosting, port 20366. Keep runtime credentials outside the web directory.

## 1. Check or start the backend

In Windows PowerShell:

```powershell
curl.exe -i https://zenith-staging.dcism.org/api/health
```

If it returns HTTP 200 and `{"data":{"status":"ready"}}`, skip the backend startup below.

If the backend is unavailable, connect to DCISM:

```powershell
ssh -p 22072 s24103175@ver.dcism.org
```

On DCISM, check that port 20366 is free before starting:

```bash
cd ~/zenith-staging.dcism.org/zenith
ss -ltn 'sport = :20366'
```

If no listener is listed, start the background backend:

```bash
mkdir -p ~/.config/zenith
chmod 700 ~/.config/zenith
umask 077
nohup ~/.bun/bin/bun --no-env-file --env-file="$HOME/.config/zenith/staging.env" Zenith/backend/server.js >> "$HOME/.config/zenith/staging-api.log" 2>&1 < /dev/null &
echo $! > "$HOME/.config/zenith/staging-api.pid"

curl -i http://127.0.0.1:20366/api/health
```

If the health check fails, inspect `tail -n 20 ~/.config/zenith/staging-api.log`. When ready, `exit` closes the remote shell. The detached backend survives the SSH logout; automatic restart after a crash or reboot is a separate service-management issue. If stopping an existing instance before a release, verify the PID in `~/.config/zenith/staging-api.pid` belongs to this checkout and `Zenith/backend/server.js`, then terminate only that process.

## 2. Open the API tunnel (Windows terminal 1)

```powershell
ssh -N -o ExitOnForwardFailure=yes -p 22072 -L 127.0.0.1:4300:127.0.0.1:20366 s24103175@ver.dcism.org
```

Enter your SSH password and keep this terminal open.

## 3. Start the local frontend (Windows terminal 2)

From your local Zenith repository root:

```powershell
curl.exe -i http://127.0.0.1:4300/api/health
bun --no-env-file scripts/workspace.js dev
```

With the frontend running, check its proxy from another PowerShell window or tab.

```powershell
curl.exe -i http://127.0.0.1:3000/api/health
```

Both local health requests should return HTTP 200 with the ready response. If port 4300 fails while public health works, reconnect the tunnel. If port 4300 works and port 3000 fails, check the local frontend process. Open [the local frontend](http://127.0.0.1:3000).

Stop the local frontend and tunnel with `Ctrl+C` when finished. Next time, start with step 1. The [separate MongoDB tunnel](DCISM-MONGODB-SETUP.md#2-connect-to-the-test-database-from-windows-completed) is only for approved isolated database tests.
