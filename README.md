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

Create a file named `.env` in the project folder. Replace `you@example.com` with your own email:

```ini
COMPOSE_PROFILES=mongo
LEAP_QA_ORIGIN=https://localhost:8443
MONGODB_URI=mongodb://mongo:27017/leapai_qa
REDIS_URL=redis://redis:6379
LEAP_QA_SUPERADMINS=you@example.com
LEAP_QA_SIGNUP_CODE=off
LEAP_QA_NOTIFICATIONS=off
SMTP_URL=smtp://mailpit:1025
MAIL_FROM=LeapAI QA <qa@example.com>
```

`COMPOSE_PROFILES=mongo` starts a local MongoDB with the app. It has no password, so use it only for local testing. To use your own MongoDB, remove `mongo` from that line and change `MONGODB_URI`.

Never commit `.env`. It holds private settings.

### 3. Start the app

```sh
docker compose up -d --build
```

The first start can take a few minutes. The app is ready when <http://127.0.0.1:8787/healthz> shows `{"status":"ok"}`.

### 4. Create your account

1. Open <https://localhost:8443/qa>. The browser warns about the local certificate the first time. Continue to the site.
2. Choose **Create an account** and use the email from `LEAP_QA_SUPERADMINS`. That account is the Superadmin.

## Emails (optional)

You can sign up, sign in and test projects without email. Only **Forgot password** codes and project notifications need it. Until you set it up, **Forgot password** codes do not arrive.

To read the emails in a test inbox on your computer, change these lines in `.env`:

```ini
COMPOSE_PROFILES=mongo,mail
LEAP_QA_NOTIFICATIONS=on
```

Then run `docker compose up -d` and open <http://localhost:8025>. The inbox stays empty until the app sends something.

To send real emails instead, leave out `mail` and set `SMTP_URL` and `MAIL_FROM` to your mail server and sender address. The app needs both lines to start, even when you don't use email.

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

## If something goes wrong

- **The page shows "HTTP ERROR 502":** the app is still starting or has stopped. Wait a minute and reload. If it stays, run `docker compose ps -a` and `docker compose logs qa`.
- **The log says "MongoDB startup failed":** the app can't reach the database. Check that `.env` has the `COMPOSE_PROFILES` and `MONGODB_URI` lines from step 2, then run `docker compose up -d --build`. On Linux, `host.docker.internal` can't reach a database that listens only on `127.0.0.1`.
- **You are not a Superadmin:** check the spelling of your email in `LEAP_QA_SUPERADMINS`, then run `docker compose up -d` again.
- **You forgot your password:** turn on the test inbox (see [Emails](#emails-optional)), choose **Forgot password** and read the code at <http://localhost:8025>.
- **A port is already in use:** the app uses 8443 and 8787, and the test inbox uses 8025. Stop the other program that uses the port.

## Change the code

You need [Node.js](https://nodejs.org/) 22 or newer.

```sh
npm ci --ignore-scripts
npm run typecheck
npm run build
npm test
```

Run `npm run build` after editing `src`, then `docker compose up -d --build` to see the change. Some tests are skipped unless `TEST_MONGODB_URI` and `TEST_REDIS_URL` point at disposable servers.

## Run it on a company server

Follow [deploy/IT-GUIDE.md](deploy/IT-GUIDE.md). Use real mail and database servers, remove `LEAP_QA_SIGNUP_CODE=off`, and leave out the local extras:

```sh
docker compose -f compose.yaml up -d --build
```
