# LeapAI QA

A workspace for manual testing, in English and Arabic. Developers publish projects with test scenarios. Testers run them, record results with evidence, and submit a report.

## Run it on your computer

You need [Git](https://git-scm.com/) and [Docker Desktop](https://www.docker.com/products/docker-desktop/), with Docker running.

### 1. Get the code

```sh
git clone https://github.com/LeapAI-SA/LeapAI-QA.git
cd LeapAI-QA
```

### 2. Start MongoDB

The app needs a MongoDB server, which is not included. If you don't have one, start it with Docker:

```sh
docker run -d --name leapai-mongo --restart unless-stopped -p 127.0.0.1:27017:27017 -v leapai-mongo-data:/data/db mongo:8
```

This database has no password. Use it only for local testing.

### 3. Create the settings file

Create a file named `.env` in the project folder. Replace `you@example.com` with your own email:

```ini
LEAP_QA_ORIGIN=https://localhost:8443
MONGODB_URI=mongodb://host.docker.internal:27017/leapai_qa
REDIS_URL=redis://redis:6379
LEAP_QA_SUPERADMINS=you@example.com
LEAP_QA_SIGNUP_CODE=off
SMTP_URL=smtp://mailpit:1025
MAIL_FROM=LeapAI QA <qa@example.com>
```

Never commit `.env`. It holds private settings.

### 4. Start the app

```sh
docker compose up -d --build
```

### 5. Create your account

1. Open <https://localhost:8443/qa>. The browser warns about the local certificate the first time. Continue to the site.
2. Choose **Create an account** and use the email from `LEAP_QA_SUPERADMINS`. That account is the Superadmin.

Emails sent by the app, such as password reset codes, appear at <http://localhost:8025>. They stay on your computer.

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

- **The app keeps restarting:** run `docker compose logs qa`. The usual cause is that MongoDB is not running or `MONGODB_URI` is wrong.
- **You are not a Superadmin:** check the spelling of your email in `LEAP_QA_SUPERADMINS`, then run `docker compose up -d` again.
- **You forgot your password:** choose **Forgot password** and read the code at <http://localhost:8025>.
- **A port is already in use:** the app uses 8443, 8025 and 8787. Stop the other program that uses the port.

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
