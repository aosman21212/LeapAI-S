LeapAI QA 1.2.0     |     MongoDB     |     English / العربية

Developers publish projects with test scenarios. Testers run them, record
results with evidence, and submit a report.

ينشر المطوّرون مشاريع تحتوي على سيناريوهات اختبار، ويسجّل المختبِرون النتائج
والأدلة ثم يرسلون التقرير.


PAGES

/developer   Create a project, or import scenarios from Excel (.xlsx) or CSV
/qa          Choose a project, test it, submit results and export the report
/dashboard   Passed, failed, blocked and untested counts for every project
/users       Manage accounts and roles (Superadmin only)


ROLES

User         Tests projects
Admin        Also publishes, edits, archives and deletes projects
Superadmin   Also manages accounts

Addresses in LEAP_QA_SUPERADMINS are always Superadmins. They still create an
account to set a password before signing in for the first time.
Deleting a project also deletes its evidence and cannot be undone.


COMPANY DEPLOYMENT

Start with deploy/IT-GUIDE.md and deploy/company.env.example.
Use Docker Compose or Node.js 22+. The API, web assets and database drivers are
prebuilt. Use a new, dedicated database.

Required settings:
  MONGODB_URI             Connection string for the company database
  LEAP_QA_MODE            company (Docker sets this for you)
  LEAP_QA_ORIGIN          The site's HTTPS address
  LEAP_QA_SUPERADMINS     Emails of the first Superadmins
  SMTP_URL, MAIL_FROM     Mail server and sender address

Optional settings:
  LEAP_QA_EMAIL_DOMAINS   Email domains that can sign up. If empty, only
                          Superadmins and people they add can sign in
  REDIS_URL               Keeps sessions and sign-in limits in Redis
  LEAP_QA_SESSION_MINUTES Minutes without activity before sign-out. Default 15
  LEAP_QA_NOTIFICATIONS   on by default. off stops project emails
  Google and GitHub sign-in: see the IT guide

للنشر داخل الشركة، اتبع دليل deploy/IT-GUIDE.md واضبط متغير MONGODB_URI
على الخادم للاتصال بقاعدة بيانات الشركة. استخدم قاعدة بيانات جديدة ومخصصة.


LOCAL TESTING WITH DOCKER

1. Copy .env.example to .env and replace you@example.com with your email.
   It starts a local MongoDB for testing. To use your own server, remove
   mongo from COMPOSE_PROFILES and change MONGODB_URI.
2. Run: docker compose up -d --build
3. Open http://localhost:8080/qa and choose Create an account.
   https://localhost:8443/qa also works, but the browser warns about
   the local certificate.
4. Optional: to read emails and codes at http://localhost:8025, set
   COMPOSE_PROFILES=mongo,mail and run step 2 again. Without a mail server,
   Forgot password does not work.

LEAP_QA_SIGNUP_CODE=off skips the emailed code at sign-up. It works only on
localhost. Forgot password always sends a code.

On a company server, leave out the local extras:
  docker compose -f compose.yaml up -d --build


DEVELOPMENT

npm ci --ignore-scripts    Install the tools
npm run typecheck          Check the types
npm run build              Rebuild the web and API bundles after editing src
npm test                   Run the tests
npm run test:journey       Test the developer and QA tester pages in Chrome
npm run checksums          Refresh SHA256SUMS.txt before committing

Many tests are skipped unless these point at disposable servers:
  TEST_MONGODB_URI         MongoDB, without a database name
  TEST_REDIS_URL           Redis
  MONGOD_BIN               Path to a mongod program

Never commit .env. It holds the private settings.
