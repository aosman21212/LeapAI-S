# LeapAI QA

A workspace for manual testing, in English and Arabic. Developers publish projects with test scenarios. Testers run them, record results with evidence, and submit a report.

## Run it on your computer

You need [Git](https://git-scm.com/) and Docker, with Docker running:

- **Windows or Mac:** [Docker Desktop](https://www.docker.com/products/docker-desktop/)
- **Linux:** [Docker Engine](https://docs.docker.com/engine/install/) with the Compose plugin. If Docker reports a permission error, put `sudo` before the `docker` commands.

### 1. Get the code

```sh
git clone https://github.com/aosman21212/LeapAI-S.git
cd LeapAI-S
```

### 2. Create the settings file

Copy the example file. This command also works in PowerShell:

```sh
cp .env.example .env
```

Open `.env` and replace `you@example.com` with your own email. The other values already work on your computer. The app takes all of its settings from this file.

`COMPOSE_PROFILES=mongo` starts a local MongoDB with the app. It has no password, so use it only for local testing. To use your own MongoDB, remove `mongo` from that line and change `MONGODB_URI`.

Never commit `.env`. It holds private settings.

### 3. Start the app

```sh
docker compose up -d --build
```

The first start can take a few minutes. The app is ready when <http://127.0.0.1:8787/healthz> shows `{"status":"ok"}`.

### 4. Create your account

1. Open <https://localhost:8443/qa>. The browser warns about the local certificate the first time. Continue to the site, or open <http://localhost:8080/qa> to avoid the warning.
2. Choose **Create an account** and use the email from `LEAP_QA_SUPERADMINS`. That account is the Superadmin.

## Emails (optional)

You can sign up, sign in and test projects without email. Only **Forgot password** codes, sign-in codes and project notifications need it. Until you set it up, **Forgot password** codes do not arrive.

To read the emails in a test inbox on your computer, change these lines in `.env`:

```ini
COMPOSE_PROFILES=mongo,mail
LEAP_QA_NOTIFICATIONS=on
```

Then run `docker compose up -d` and open <http://localhost:8025>. The inbox stays empty until the app sends something.

To send real emails instead, leave out `mail` and set `SMTP_URL` and `MAIL_FROM` to your mail server and sender address. The app needs both lines to start, even when you don't use email.

To ask for an emailed code after the password at every sign-in, also set `LEAP_QA_SIGNIN_CODE=on`. Set up email first: if the code cannot arrive, nobody can sign in with a password.

## Test with Claude (optional)

Claude can write scenarios from a project's GitHub code, and test the project by running a copy of it. Results are drafts: a tester confirms each one before submitting.

Before you turn it on, get your company's approval:

- The linked code and the scenarios are sent to Anthropic. The test address, login and access notes are not.
- It needs a paid Claude Console account. The default model requires 30-day data retention.

1. Create an API key in the [Claude Console](https://platform.claude.com/).
2. On GitHub, create a [fine-grained token](https://github.com/settings/personal-access-tokens) for only the repositories you want to test, with **Contents: Read-only**.
3. Put both in `.env` as `ANTHROPIC_API_KEY` and `CLAUDE_GITHUB_TOKEN`, then run `docker compose up -d --build`.
4. As a developer, add the GitHub repository in **Project details**. **Write scenarios with Claude** is beside the import link. **Check access** tells you, for free, whether the token can read the repository and branch.
5. As a tester, open the project and choose **Test with Claude**. After a fix, **Test again** repeats Claude's failed and blocked scenarios, or all of Claude's results. An old result stays until the new one arrives.

A run does not start if GitHub says the code cannot be read. When a run ends, the person who started it gets an email, unless they stopped it or turned off **Email notifications**.

`CLAUDE_TEST_LIMIT` (default 5) and `CLAUDE_MONTH_LIMIT` (default 50) are spending limits in dollars. A run can pass its limit slightly, because Claude finishes the step it is on. A run tests up to 50 scenarios and lasts two hours at most.

It works best for websites and APIs that start from their code. Scenarios that need a phone, a real account or an outside service are marked Blocked. Finished runs are deleted from the Claude account; runs that failed are kept there so you can see why.

## Everyday commands

| Task | Command |
| --- | --- |
| Start, or apply changes to `.env` or the code | `docker compose up -d --build` |
| Stop (your data is kept) | `docker compose down` |
| See the app's log | `docker compose logs -f qa` |
| Check that the app is healthy | Open <http://127.0.0.1:8787/healthz> |

## Pages and roles

| Page | Purpose | Who can open it |
| --- | --- | --- |
| `/dashboard` | Test results for every project | Everyone |
| `/developer` | Create projects, or import scenarios from Excel or CSV | Admin, Superadmin |
| `/qa` | Test a project, submit results and export the report | Everyone |
| `/users` | Manage accounts and roles | Superadmin |

New accounts start as **User**. A Superadmin can change the role on the `/users` page.

To let other people sign up, set `LEAP_QA_EMAIL_DOMAINS=example.com` in `.env`. Otherwise, a Superadmin adds them at `/users`.

People are signed out after 15 minutes without activity, with a warning one minute before. Change `LEAP_QA_SESSION_MINUTES` in `.env` to use another time. A new project that is not saved yet is lost at sign-out.

A submitted report shows the typed tester name and the account that submitted it. From a submitted test run you can start a new one, or retest only the failed and blocked scenarios. Reports can be printed, or downloaded as HTML or CSV for Excel.

Uploaded files that no project uses are deleted after about a week.

## If something goes wrong

- **The page says "LeapAI QA could not start":** it names the lines to fix in `.env`. Change them, then run `docker compose up -d --build`. The page reloads by itself.
- **The page says "LeapAI QA is starting or has stopped", or shows "HTTP ERROR 502":** wait a minute. If it stays, run `docker compose ps -a` and `docker compose logs --tail 30 qa` to see the reason.
- **The log says "MongoDB startup failed":** the app can't reach the database. Check that `.env` has the same `COMPOSE_PROFILES` and `MONGODB_URI` lines as `.env.example`, then run `docker compose up -d --build`. On Linux, `host.docker.internal` can't reach a database that listens only on `127.0.0.1`.
- **You are not a Superadmin:** check the spelling of your email in `LEAP_QA_SUPERADMINS`, then run `docker compose up -d` again.
- **You forgot your password:** turn on the test inbox (see [Emails](#emails-optional)), choose **Forgot password** and read the code at <http://localhost:8025>.
- **A port is already in use:** change `LEAP_QA_HTTPS_PORT` (8443), `LEAP_QA_HTTP_PORT` (8080), `LEAP_QA_PROXY_PORT` (8787) or `LEAP_QA_INBOX_PORT` (8025) in `.env`. If `LEAP_QA_ORIGIN` contains a port number, it must match `LEAP_QA_HTTPS_PORT`.

## Change the code

You need [Node.js](https://nodejs.org/) 22 or newer.

```sh
npm ci --ignore-scripts
npm run typecheck
npm run build
npm test
```

Run `npm run build` after editing `src`, then `docker compose up -d --build` to see the change. Some tests are skipped unless `TEST_MONGODB_URI` and `TEST_REDIS_URL` point at disposable servers. GitHub runs all of them on every push.

To test the whole workflow in a real browser, run `npm run test:journey`. A developer creates a project, a QA tester tests and submits it, and then retests what failed. It needs Docker and Chrome, uses a temporary database and never touches your projects. To watch it, set `SHOW_BROWSER=1` first (PowerShell: `$env:SHOW_BROWSER=1`).

Before committing, run `npm run checksums` to refresh `SHA256SUMS.txt`.

## Run it on a company server

Follow [deploy/IT-GUIDE.md](deploy/IT-GUIDE.md). Use real mail and database servers, remove `LEAP_QA_SIGNUP_CODE=off`, and leave out the local extras:

```sh
docker compose -f compose.yaml up -d --build
```
