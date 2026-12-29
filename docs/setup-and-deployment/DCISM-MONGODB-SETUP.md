# Zenith MongoDB setup on DCISM

Use the [staging quickstart](DCISM-STAGING-QUICKSTART.md) for daily startup. The post-move checks on December 24, 2026 (Philippine time) confirmed HTTP 200 and ready status on public staging, the SSH tunnel and the local frontend proxy.

**Database status** — The original transaction test returned error 20 (`IllegalOperation`) on standalone MongoDB 8.0.38. The revised [single-document model](../plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md#6-write-coordination-deletion-and-graph-saves-b3b4) passed both isolated integration tests on December 26, 2026 (Philippine time). The [B1 report](../plans/backend/backend-persistence/phases/b1-backend-foundation/handoff.md#standalone-verification-results) records the concurrency, index and cleanup checks.

## 1. Create just the test database first (completed)

In DCISM Admin, open **Databases**, select **New MongoDB database**, and enter `zenith_test_b1` after the automatic account prefix. Save the generated password privately before clicking **Create Database**. Leave it empty. Tell the implementation agent when the database exists, and keep the password out of chat.

| Environment | Name to enter after the automatic prefix | Purpose |
| --- | --- | --- |
| B1 test (now) | `zenith_test_b1` | Disposable records for integration tests, with an independent database user. Can be deleted through the panel once testing is complete and the test database is no longer needed. |
| Staging (keep if already created) | `zenith_staging` | Persistent shared hosted staging data. Used after the isolated test passes. |
| Production (later) | `zenith_production` | Separate production data and credentials. Create before production backend acceptance. |

The panel adds the account prefix. The reviewed source accepts `<account>_zenith_test_b1` for isolated tests and the corresponding staging and production names for deployment. Use the full displayed name. Test mode requires dedicated test variables and rejects deployment variables.

Use the panel's Generate button to produce an independent strong test password. The panel displays the full database name and username, including the automatic prefix. Its password cannot be shown again after creation. The other supplied database details screenshot is a MySQL/MariaDB example. Its port `3306` belongs to MySQL.

Leave the databases empty initially. Zenith's index bootstrap and subsequent product endpoints will create the agreed collections. No manual collection, seed data, user-role documents or graph records are required.

## 2. Connect to the test database from Windows (completed)

The supplied department guide indicates these values for a MongoDB service on DCISM:

| Setting | Guide value |
| --- | --- |
| Server-side MongoDB address | `localhost:27017` |
| Username and database | Same account-prefixed value displayed in MongoDB settings |
| Connection format | `mongodb://<user>:<encoded-password>@localhost:27017/<database>` |
| SSH public host | `ver.dcism.org` |
| SSH port | `22072` |
| Off-campus development connection | SSH local port forwarding |

Use the actual MongoDB settings where they differ from the guide. Keep the full account-prefixed database name in both the URI path and Zenith's explicit DB name. If the password contains URI-reserved characters, percent-encode the username/password component before assembling a URI. For the guide format, the path also defaults to the authentication database. Set `authSource` explicitly only if the provider specifies a different authentication database. [MongoDB URI format](https://www.mongodb.com/docs/manual/reference/connection-string-formats/)

The local workstation needs the SSH route to the server for the isolated integration checks. The API tunnel used for frontend development is a later step.

Use your actual DCISM SSH account username, independently confirmed from the SSH panel. An example PowerShell command is below. Local port `27018` deliberately avoids the conventional local MongoDB port `27017`.

```powershell
ssh -N -o ExitOnForwardFailure=yes -p 22072 -L 127.0.0.1:27018:localhost:27017 <dcism-ssh-username>@ver.dcism.org
```

Replace the placeholder before running the command. Keep this terminal open while connected. The first connection may ask you to verify the server host key; compare it with the department's SSH details. The workstation connection string then uses `127.0.0.1:27018` while the underlying DB is on server port `27017`.

Create `Zenith/backend/.env.b1-test` inside the local private repository, replacing placeholders locally. The root `.gitignore` excludes `.env.*` files. This file belongs to the backend, whereas the frontend uses ordinary relative API URLs. An equally valid option is a private file elsewhere under your Windows user directory if you prefer to preserve it independently of source checkouts. The working local file was obtained via an interactive SCP transfer and the URI password encoding was corrected locally after authentication succeeded. Keep that file private and reuse it for authorized test checks while the tunnel is running.

```dotenv
ZENITH_ENV=test
ZENITH_RUN_DB_TESTS=1
ZENITH_TEST_MONGODB_DB=<account>_zenith_test_b1
ZENITH_TEST_MONGODB_URI=mongodb://<account>_zenith_test_b1:<encoded-test-password>@127.0.0.1:27018/<account>_zenith_test_b1
```

Leave `MONGODB_URI` and `MONGODB_DB` unset in the test process. `ZENITH_RUN_DB_TESTS=1` belongs only in this explicit integration environment. The source guard accepts the account-prefixed test convention and rejects deployment names. Do not share the environment file or paste its contents into chat.

For MongoDB Compass, use the test URI or enter the server, port, user, authentication database and password in its connection UI. A replica set may advertise internal member hostnames that are unreachable from a single local tunnel. If it does, ask the department for the approved connection method, or run the test on DCISM itself using the local server endpoint. Do not change the production connection into direct single-host mode to bypass discovery. [MongoDB connection options](https://www.mongodb.com/docs/manual/reference/connection-string-options/)

## 3. Verify the revised storage model in the test database

The earlier `hello` and `buildInfo` checks confirmed standalone MongoDB 8.0.38. Adding databases changes the available namespaces on this server. The new model uses [single-document atomicity](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/) for coordinated writes.

For a separately approved rerun on the isolated database, use these steps. Close the port 27018 tunnel with `Ctrl+C` when the tests and cleanup check finish. Local unit tests run without a tunnel.

1. Open the MongoDB tunnel from step 2. Confirm the local test file points to the account-prefixed `zenith_test_b1` database via port 27018.
2. At the local repository root, run the isolated suite.

   ```powershell
   bun --no-env-file --env-file=Zenith/backend/.env.b1-test scripts/workspace.js test:backend:integration
   ```

3. Expect two passing tests covering the new index, duplicate rejection, isolated fixture cleanup, competing saves, logout and deletion. Exactly one racing save should commit. A stale replacement should fail after logout and after deletion. Confirm that each fixture is removed by its exact ID and marker.

The test adds indexes only in the isolated database. The existing staging indexes predate the redesign. Review the target's existing data and index definitions before separately authorizing any staging changes.

## 4. Start the staging backend for B1 health and connectivity

The staging checkout is `~/zenith-staging.dcism.org/zenith`. Store the backend environment in `~/.config/zenith/staging.env` with permissions `600`. This keeps secrets outside the domain directory and preserves the configuration across checkout changes. Use the [staging quickstart](DCISM-STAGING-QUICKSTART.md) for startup, PID and log paths.

The operator's staging configuration uses these fields.

```dotenv
ZENITH_ENV=staging
ZENITH_HOST=127.0.0.1
ZENITH_PORT=20366
ZENITH_ALLOWED_ORIGINS=https://zenith-staging.dcism.org,http://127.0.0.1:3000
MONGODB_DB=<account>_zenith_staging
MONGODB_URI=mongodb://<account>_zenith_staging:<encoded-password>@localhost:27017/<account>_zenith_staging
```

The panel assigned the Custom App port `20366`. The hosted API connects to MongoDB on server-local port `27017`. The API process survived SSH logout. A crash or reboot still requires checking health and restarting it.

## 5. Connect the local frontend to the staging API

Once the detached staging backend is healthy, open a Windows PowerShell terminal and forward the unchanged local API port `4300` to the assigned remote staging port `20366`:

```powershell
ssh -N -o ExitOnForwardFailure=yes -p 22072 -L 127.0.0.1:4300:127.0.0.1:20366 <dcism-ssh-username>@ver.dcism.org
```

Keep this tunnel terminal running too. In another Windows terminal, check the staging API directly through the tunnel:

```powershell
curl.exe -i http://127.0.0.1:4300/api/health
```

Expected HTTP 200 and `{"data":{"status":"ready"}}`. The API tunnel and test MongoDB tunnel are independent; the staging API connects to its database from DCISM directly. The local frontend requires only the API tunnel.

The dev server forwards `/api` requests to `http://127.0.0.1:4300`. The earlier approved verification used the committed frontend plus the proxy in a temporary workspace. All 22 frontend tests and the static build passed. After the checkout move, the frontend root and proxied health requests again returned HTTP 200. The [quickstart](DCISM-STAGING-QUICKSTART.md) records those results.

After review and explicit approval, start the dev server from the local repository root:

```powershell
bun --no-env-file scripts/workspace.js dev
```

Verify the same-origin proxy with an HTTP request (browser acceptance is separate):

```powershell
curl.exe -i http://127.0.0.1:3000/api/health
```

Both local health checks should return HTTP 200 with the same JSON. If the local direct health request resets, first run `curl -i http://127.0.0.1:20366/api/health` in a separate DCISM SSH terminal to determine whether the staging API is still accepting connections. If it is unavailable, restart the staging backend using the private staging configuration. If it returns 200 on DCISM, investigate the SSH forwarding channel. The Custom App HTTPS health route has been independently verified. The API currently serves the health route; serving the hosted frontend on the Custom App domain and WebSocket proxying require their corresponding implementation and acceptance checkpoints.

Related documents: [B1 contracts](../plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md), [B1 handoff](../plans/backend/backend-persistence/phases/b1-backend-foundation/handoff.md), [staging quickstart](DCISM-STAGING-QUICKSTART.md), [staging source reset](DCISM-STAGING-RESET.md).
