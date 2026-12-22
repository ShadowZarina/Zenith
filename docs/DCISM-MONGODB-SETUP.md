# Zenith MongoDB setup on DCISM

**Current priority:** Connect the backend to MongoDB and verify that it can work with the DCISM service. Do the steps in order. Complete the first step before moving on. The earlier B1 local unit tests and static build passed. The revised workspace layout needs its own verification, and database integration requires separate approval.

## 1. Create just the test database first

In DCISM Admin, open **Databases**, select **New MongoDB database**, and enter `zenith_test_b1` after the automatic account prefix. Save the generated password privately before clicking **Create Database**. Leave it empty. Tell the implementation agent when the database exists, and keep the password out of chat.

| Environment | Name to enter after the automatic prefix | Purpose |
| --- | --- | --- |
| B1 test (now) | `zenith_test_b1` | Disposable records for integration tests, with an independent database user. Can be deleted through the panel once testing is complete and the test database is no longer needed. |
| Staging (keep if already created) | `zenith_staging` | Persistent shared hosted staging data. Used after the isolated test passes. |
| Production (later) | `zenith_production` | Separate production data and credentials. Create before production backend acceptance. |

The panel adds the account prefix. The reviewed source accepts `<account>_zenith_test_b1` for isolated tests and the corresponding staging and production names for deployment. Use the full displayed name. Test mode requires dedicated test variables and rejects deployment variables. Source regression cases await verification after the layout review.

Use the panel's Generate button to produce an independent strong test password. The panel displays the full database name and username, including the automatic prefix. Its password cannot be shown again after creation. The other supplied database details screenshot is a MySQL/MariaDB example. Its port `3306` belongs to MySQL.

Leave the databases empty initially. Zenith's index bootstrap and subsequent product endpoints will create the agreed collections. No manual collection, seed data, user-role documents or graph records are required.

## 2. Connect to the test database from Windows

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

Create `Zenith/backend/.env.b1-test` inside the local private repository, replacing placeholders locally. The root `.gitignore` excludes `.env.*` files. This file belongs to the backend, whereas the frontend uses ordinary relative API URLs. An equally valid option is a private file elsewhere under your Windows user directory if you prefer to preserve it independently of source checkouts.

```dotenv
ZENITH_ENV=test
ZENITH_RUN_DB_TESTS=1
ZENITH_TEST_MONGODB_DB=<account>_zenith_test_b1
ZENITH_TEST_MONGODB_URI=mongodb://<account>_zenith_test_b1:<encoded-test-password>@127.0.0.1:27018/<account>_zenith_test_b1
```

Leave `MONGODB_URI` and `MONGODB_DB` unset in the test process. `ZENITH_RUN_DB_TESTS=1` belongs only in this explicit integration environment. The source guard accepts the account-prefixed test convention and rejects deployment names. Do not share the environment file or paste its contents into chat.

For MongoDB Compass, use the test URI or enter the server, port, user, authentication database and password in its connection UI. A replica set may advertise internal member hostnames that are unreachable from a single local tunnel. If it does, ask the department for the approved connection method, or run the test on DCISM itself using the local server endpoint. Do not change the production connection into direct single-host mode to bypass discovery. [MongoDB connection options](https://www.mongodb.com/docs/manual/reference/connection-string-options/)

## 3. Check MongoDB ourselves before asking the department

Once access is set up and MongoDB integration is separately approved, the agent can check the server directly using the test credentials. Ask the department only if a check is denied or reveals a hosting limitation we cannot resolve ourselves.

1. Connect and ping the test database to establish connectivity and authentication.
2. Read the MongoDB version via `buildInfo` (if permitted) and topology via `hello`. Record only the version and whether the host reports a replica set or sharded cluster. [buildInfo](https://www.mongodb.com/docs/manual/reference/command/buildinfo/), [hello](https://www.mongodb.com/docs/manual/reference/command/hello/)
3. Run the reviewed B1 integration suite against the isolated database. It checks index privileges, uniqueness, fixture cleanup and transaction capability. At the repository root, the explicit environment-file command for the revised workspace is:

   ```powershell
   bun --no-env-file --env-file=Zenith/backend/.env.b1-test scripts/workspace.js test:backend:integration
   ```

   This awaits the layout/configuration verification and separate database approval. The test uses namespaced disposable records, so the staging database stays untouched.

B1's planned graph and access mutations require multi-document transactions. MongoDB supports them on replica sets and sharded clusters. Creating more database names in the DCISM panel simply creates separate databases on the provider's deployment. A replica set requires server-level configuration. If the service proves to be standalone, discuss the transaction-capable hosting or design options then. [MongoDB transaction requirements](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/)

If permissions or topology prevent these checks, the specific failure tells us what to ask the department. A successful ping alone is insufficient for the full persistence contract. Run fixtures exclusively against the isolated test database.

## 4. Start the staging backend after the isolated checks pass

This is a later checkpoint. The staging checkout must be private, outside the public web root. Use the backend folder itself for the staging configuration if desired. For example, from the DCISM SSH terminal, after `cd` into the confirmed staging checkout, create `Zenith/backend/.env.staging` with a private editor. The file is ignored by Git. Give it owner-only permissions with `chmod 600 Zenith/backend/.env.staging`.

An alternative is `$HOME/.config/zenith/staging.env`, where `$HOME` denotes the DCISM account's home directory. Keeping environment files separately from the checkout makes fresh clones and release changes easier. Either location works when explicitly loaded or supplied to the backend process. The frontend and public directories must be free of database credentials.

When the staging backend is ready to start, use these fields and the actual assigned API port and database details:

```dotenv
ZENITH_ENV=staging
ZENITH_HOST=127.0.0.1
ZENITH_PORT=4300
ZENITH_ALLOWED_ORIGINS=https://zenith-staging.dcism.org,http://127.0.0.1:3000
MONGODB_DB=<account>_zenith_staging
MONGODB_URI=mongodb://<account>_zenith_staging:<encoded-password>@localhost:27017/<account>_zenith_staging
```

`4300` is an example API port. The DCISM-hosted backend connects directly to MongoDB on server-local port `27017`, as the department guide shows. Confirm the supported connection security and use the actual panel settings. After staging deployment approval, initialize indexes and start the backend with the private environment. Check `GET /api/health` on the staging API.

## 5. Connect the local frontend to the staging API later

Once the backend is running on DCISM, forward a local API port to the assigned backend port using SSH, and configure the local HMR server to proxy `/api` to it. The hosted staging frontend will ultimately use the same API. This is independent of the MongoDB tunnel from step 2. Browser acceptance and WebSocket testing follow the working API and the later feature implementations. See the [deployment topology](DCISM-DEPLOYMENT.md#8-planned-backend-and-persistence-topology).

Related documents: [B1 contracts](phases/b1-backend-foundation/contracts.md), [B1 handoff](phases/b1-backend-foundation/handoff.md), [DCISM deployment topology](DCISM-DEPLOYMENT.md), [staging source reset](DCISM-STAGING-RESET.md).
