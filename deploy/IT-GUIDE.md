# LeapAI QA 1.2.0 · Company MongoDB deployment

Deploy the Node.js application and API together at the root of an internal HTTPS site. The server connects to your existing company MongoDB cluster. Use a new, dedicated database for an empty workspace. The application never imports laptop data on startup. Company mode hides the local sample.

## 1. Configure the company database

1. Choose a database name such as `leapai_qa`. Give a dedicated application database user the `readWrite` role on this database. This allows the API to create its index, read and write projects, and save evidence.
2. Allow the API server to reach the cluster through the company's approved network route. For Atlas, follow [Connect to an Atlas Cluster](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/) and [Configure Database Users](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/). Use a database user's credentials. An Atlas console login is separate.
3. Obtain the [driver connection string](https://www.mongodb.com/docs/manual/reference/connection-string/) from your MongoDB administrator. Keep the required authentication source, TLS and replica set options. Percent-encode special characters in the username and password. Set the database name in the URI path. If the path is empty the app uses `leapai_qa`.
4. Inject the URI into the **server's** secret settings. Never put it in the browser bundle, source control, tickets, build logs or the ZIP. The included driver supports standard and SRV connection strings with password authentication. Environments requiring additional authentication plugins need a separate driver build.

| Server setting | Value |
| --- | --- |
| `MONGODB_URI` | Secret containing the company connection string |
| `LEAP_QA_MODE` | `company` |
| `LEAP_QA_STORAGE` | `mongodb` |
| `LEAP_QA_ORIGIN` | Exact HTTPS origin, for example `https://qa.example.test` |
| `REDIS_URL` | Optional secret, for example `rediss://USER:PASSWORD@redis.example.test:6379`. Keeps sessions, emailed codes and sign-in limits in Redis. Leave empty to keep them in MongoDB. Use a single instance, not Redis Cluster. Once set, the app needs Redis to start and to serve signed-in people. Changing it signs everyone out |
| `LEAP_QA_SUPERADMINS` | Email addresses of the first superadmins, separated by commas |
| `LEAP_QA_EMAIL_DOMAINS` | Company email domains that can sign up. Exact match, no subdomains |
| `LEAP_QA_SIGNUP_CODE` | Optional. Keep `on` (default). `off` skips the emailed code at sign-up, so anyone who can reach the site can claim an unregistered allowed address, including a superadmin's. The app starts with `off` only on a `localhost` origin |
| `LEAP_QA_SIGNIN_CODE` | `off` by default. `on` asks for an emailed 6-digit code after the password at every sign-in. Email must work, or nobody can sign in with a password. Google and GitHub sign-in are not affected |
| `LEAP_QA_SESSION_MINUTES` | Optional. Minutes without activity before a person is signed out, from 5 to 720. Default `15` |
| `LEAP_QA_NOTIFICATIONS` | `on` by default. Emails every User when a new project is published, and its publisher when results are submitted. Also emails the person who started a Claude run when it ends. Each person can turn their own emails off. `off` disables them for everyone |
| `SMTP_URL` | Secret mail server address, for example `smtps://USER:PASSWORD@smtp.example.test` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Use these instead of `SMTP_URL` if you prefer separate lines. Leave `SMTP_URL` empty. `SMTP_SECURE` is `false` for port 587 and `true` for port 465. Put the password in single quotes |
| `MAIL_FROM` | Sender of the sign-in emails |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional Google sign-in. Callback: origin plus `/api/auth/google/callback` |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Optional GitHub sign-in. Callback: origin plus `/api/auth/github/callback` |
| `ANTHROPIC_API_KEY`, `CLAUDE_GITHUB_TOKEN` | Optional testing with Claude. Both are secrets, and the feature is off until both are set. The GitHub token needs only Contents: Read-only for chosen repositories: every developer in LeapAI QA can use it to have those repositories read. Linked code is sent to Anthropic. The server needs outbound HTTPS to `api.anthropic.com` and `api.github.com` |
| `CLAUDE_TEST_LIMIT`, `CLAUDE_MONTH_LIMIT` | Spending limits in dollars for one run (default 5) and one calendar month in UTC (default 50) |
| `CLAUDE_MODEL` | Optional Claude model ID. The default is `claude-opus-5-6`, which requires 30-day data retention |
| `LEAP_QA_AUTH` | `on` by default in company mode. `off` removes sign-in and all role checks |
| `LEAP_QA_PROXY_PORT` | Optional Compose loopback port, default `8787` |
| `LEAP_QA_PORT` | Optional managed Node.js listen port, default `8787` |

The template is [company.env.example](company.env.example). Replace all examples on the server. A typical Atlas URI has the following form.

```text
mongodb+srv://USER:PASSWORD@cluster.example.test/leapai_qa?authSource=admin&retryWrites=true&w=majority
```

The API uses `projects` for projects, test scenarios, revisions, results and submissions. The `evidence` collection stores binary attachments. The API checks revisions on updates and locks submissions. The application stops during startup if MongoDB is unavailable or authentication fails. There is no automatic file fallback.

## 2. Deploy the API and web pages

### Docker Compose

From the extracted directory, use Docker Compose v2. Set the environment through a secret manager or copy the template to a private `.env` file and edit it on the server. Restrict file access to the deployment account. Compose reads this file automatically. Use quiet validation to avoid printing the rendered secrets.

```sh
docker compose -f compose.yaml config --quiet
docker compose -f compose.yaml build qa
docker compose -f compose.yaml up -d qa
docker compose -f compose.yaml ps
curl -fsS http://127.0.0.1:8787/healthz
```

This starts only the API and web interface. MongoDB runs on your company's infrastructure. The database hostname must be reachable from inside the container. The app publishes its HTTP port only to the host loopback address. Point your HTTPS gateway at that port. Set `NODE_IMAGE` to an approved Node 24 image with a `node` user if required.

### Managed Node.js service

Use Node.js 22 or newer, preferably Node 24. Keep the extracted files together. The web bundle, API and MongoDB driver are prebuilt. No npm installation is required for startup. Set the server variables above using the service manager, then start the process.

```sh
node server.mjs
```

For a protected environment file instead, use `node --env-file=/etc/leapai-qa.env server.mjs`. Running `node server.mjs` alone does not read a local `.env` file. The [systemd example](leapai-qa.service) uses a dedicated account, files under `/opt/leapai-qa` and settings in `/etc/leapai-qa.env`. With a local reverse proxy, keep the managed service bound to `127.0.0.1`.

## 3. Restrict access and verify

- People sign in with an email and password. Sign-up and password reset also need a 6-digit code sent by email. Ten wrong passwords pause sign-in for that address for up to 15 minutes. Google and GitHub sign-in need no password or code and accept only addresses verified by the provider. The server needs outbound HTTPS to use them. A code lasts 10 minutes and allows five attempts. Each address can request one code a minute and five an hour. A session ends after 15 minutes without activity (`LEAP_QA_SESSION_MINUTES`), when the browser closes, or 12 hours after sign-in.
- From the account menu, people can change their password, which signs out their other devices, or sign out of all devices. Wrong current passwords count toward the same sign-in limit.
- Admins and Superadmins can archive a project, which makes it read-only and hides it from Users, or delete it permanently with its evidence. Deletion cannot be undone, so keep database backups.
- Choosing Developer at sign-up only sends a request. A Superadmin approves it at `/users`.
- A User tests projects. An Admin also publishes and edits them. A Superadmin also manages accounts at `/users`. The API enforces these roles. Role changes and disabled accounts take effect immediately.
- Keep the site on the internal network or behind the company gateway as well. Every signed-in person can view test account details, and the tester name on a submission is typed, not verified. The server also records the signed-in account (`submittedBy`), and everyone who can open the results sees that email. With `LEAP_QA_AUTH=off` there is no account to record. Use temporary test accounts and non-sensitive evidence.
- [nginx.conf.example](nginx.conf.example) denies access until IT configures the permitted network or authentication policy. Terminate TLS, preserve the original Host and Origin, allow at least 11 MB request bodies and disable API caching. Keep the upstream private. A 403 can indicate an origin mismatch.
- With the same environment as the app, run `node deploy/check.mjs` on the host. `GET /healthz` checks MongoDB connectivity, and Redis when it is configured. Confirm the QA page shows an empty list on a fresh database. Test creating and submitting a project in staging. Verify that a restart preserves results and that the app does not expose the database URI in the browser.
- Developer uses `/developer`. Testers use `/qa`. Everyone can open `/dashboard`. The existing API routes are `GET /api/projects`, `GET /api/projects?id=…`, `POST /api/projects`, `POST /api/projects/archive`, `POST /api/projects/delete`, `POST /api/files` and `GET /api/files?id=…`. Browser writes must match the configured origin and include `X-Leap-QA: 1`.
- Configure database backups, retention, monitoring, encryption and access controls under company policy. Evidence is limited to 10 MiB per file and six files per scenario. Once a day and at startup, the app deletes evidence that no project uses and that is more than 7 days old. Files stored before this feature, or restored from a backup, get a new 7-day period first.

## Optional operational backup

A new deployment needs no backup or restore. For later maintenance, prefer company-managed MongoDB backups. The portable backup utility also supports MongoDB. Stop all API writers first. Use the same server environment and an access-controlled directory. A portable backup contains private project data. It does not include user accounts. Restore accepts a verified backup and requires an empty, dedicated target database. After an interrupted restore, inspect the target before retrying.

```sh
node tools/backup.mjs create /private/backups/release-01
node tools/backup.mjs verify /private/backups/release-01
# Only after switching MONGODB_URI to an empty recovery database
node tools/backup.mjs restore /private/backups/release-01
```

For Compose, stop the service and use a one-off container with a writable private mount. Substitute an existing host directory writable by the image's node user.

```sh
docker compose -f compose.yaml stop qa
docker compose -f compose.yaml run --rm --no-deps -v /srv/leapai-backups:/backup qa node tools/backup.mjs create /backup/release-01
docker compose -f compose.yaml start qa
```

## Source checks

With registry access, `npm ci --ignore-scripts`, `npm run typecheck`, `npm run build` and `npm test` rebuild and test the package. Set `TEST_MONGODB_URI` to a disposable MongoDB server to run the sign-in tests. Set `MONGOD_BIN` to a local MongoDB server executable to run the isolated MongoDB integration tests. They start a temporary database and ignore any company URI.
