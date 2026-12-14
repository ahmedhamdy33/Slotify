# Slotify

Sports-court booking web platform for Greater Cairo, built as a university Software Engineering / Web Application Development project following the IEEE 830 SRS (`Slotify project SRS.pdf`).

> **Note:** Do not modify or remove `docs/diagrams/`, which contains the project's UML and DFD diagrams.

## Tech Stack

- **Backend:** Node.js, Express
- **Database:** PostgreSQL (`btree_gist` extension, SSL supported for Neon)
- **Frontend:** Plain HTML, CSS, and vanilla JavaScript (bilingual Arabic RTL / English LTR)
- **Testing:** Node.js built-in test runner (`node:test`) with `supertest`
- **Email:** Brevo HTTPS API (`BREVO_API_KEY`) or Nodemailer over SMTP (prints to console in development when neither is configured)

## Live Demo

- **Deployed URL:** `https://<your-render-service>.onrender.com` *(placeholder — replace with your Render service URL after deployment)*

## Project Structure

```text
Slotify/
├── db/              # Database schema, migrations, and seed scripts
├── docs/
│   └── diagrams/    # SRS design diagrams (read-only)
├── public/          # Static frontend pages, stylesheets, and client scripts
├── server/          # Express application, database pool, routes, and services
├── tests/           # Automated test suites (node:test + supertest)
├── .env.example     # Environment variable template
├── PROGRESS.md      # Phase-by-phase build log and verification status
└── package.json
```

## Getting Started

### Prerequisites

- Node.js (v20+ recommended)
- PostgreSQL database (local or hosted such as Neon with `sslmode=require`)

### Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Create your local environment file from the example template:
   ```bash
   cp .env.example .env
   ```
   (On Windows PowerShell: `Copy-Item .env.example .env`)

3. Set `DATABASE_URL` and `SESSION_SECRET` in `.env`.

4. Apply the database schema and seed demo data:
   ```bash
   npm run migrate
   npm run seed
   ```

5. Start the server and run tests:
   ```bash
   npm start
   npm test
   ```

### Demo Accounts (Seeded in Phase 1)

All seeded demo accounts use the password: `Password123`

| Role | Mobile | Email |
| :--- | :--- | :--- |
| Super Admin (`SUPER_ADMIN`) | `01000000001` | `superadmin@slotify.eg` |
| Support Admin (`SUPPORT_ADMIN`) | `01000000002` | `support@slotify.eg` |
| Moderator (`MODERATOR`) | `01000000003` | `moderator@slotify.eg` |
| Court Owner (`OWNER`) | `01000000004` | `owner@slotify.eg` |
| Player (`PLAYER`) | `01000000005` | `player@slotify.eg` |

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm start` | Start the Express server (`server/index.js`) |
| `npm run dev` | Start the server in watch mode (`node --watch`) |
| `npm test` | Run all tests with `node --test` |
| `npm run migrate` | Apply `db/schema.sql` to PostgreSQL |
| `npm run seed` | Reset and seed demo data (idempotent) |

### Health Check

Once the server is running, visit:
- Home page: `http://localhost:3000/`
- Health endpoint: `http://localhost:3000/api/health`

## Security

- **Helmet & Content Security Policy (CSP):** `helmet` sets standard HTTP security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options`, HSTS in HTTPS environments) and enforces a CSP allowing `'self'` scripts/styles, Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`), Chart.js (`cdn.jsdelivr.net`), and images from `'self'`, `data:`, and `https:` with no inline scripts or styles.
- **Auth Rate Limiting:** `express-rate-limit` limits `POST /api/auth/login`, `POST /api/auth/verify-otp`, and `POST /api/auth/resend-otp` to 10 requests per 15 minutes per IP (respecting `trust proxy = 1` behind Render), returning HTTP `429` (`RATE_LIMIT_EXCEEDED`).
- **Sessions & Passwords:** Passwords and 6-digit OTPs are hashed with `bcrypt`; sessions use signed `httpOnly`, `sameSite=lax` cookies (`secure` in production).
- **Error Handling:** Unknown web routes serve a bilingual `404` page (`public/404.html`), and unexpected server errors return friendly bilingual error responses without exposing stack traces.

## Deployment

Slotify runs as a single Node.js web service plus a PostgreSQL database. These steps target **Render** (free web service) with a free hosted PostgreSQL database (for example Neon, or Render's free PostgreSQL).

How the app behaves in production:
- `npm start` does **not** need a `.env` file; all configuration comes from the host's environment variables.
- The server listens on `process.env.PORT` (Render sets it) and binds to `0.0.0.0`.
- With `NODE_ENV=production` the app trusts the first proxy hop (`trust proxy = 1`) and issues `httpOnly`, `sameSite=lax`, **`secure`** session cookies, so it must be served over HTTPS (Render provides this).
- In production the server refuses to start if `DATABASE_URL` or `SESSION_SECRET` is missing.

### Required environment variables

| Variable | Required | Description |
| :--- | :--- | :--- |
| `NODE_ENV` | Yes | Set to `production` (enables secure cookies and strict config checks). |
| `DATABASE_URL` | Yes | PostgreSQL connection string (e.g. `postgresql://user:pass@host/db?sslmode=require`). SSL is enabled automatically in production. |
| `SESSION_SECRET` | Yes | Long random string (16+ chars) used to sign session cookies. |
| `PORT` | Set by Render | Port to listen on. Do not set it manually on Render. |
| `TZ` | Optional | Defaults to `Africa/Cairo`. |
| `BREVO_API_KEY` | Recommended on Render | Brevo transactional email API key (HTTPS). Required on hosts like Render free tier that block outbound SMTP ports. |
| `MAIL_FROM_EMAIL` | Optional | Verified sender email for Brevo / fallback (default `noreply@slotify.eg`). |
| `MAIL_FROM_NAME` | Optional | Sender display name (default `Slotify`). |
| `SMTP_HOST` | Optional* | Local SMTP server host (used only if `BREVO_API_KEY` is unset). *If both are unset, emails print to the console. |
| `SMTP_PORT` | Optional | SMTP port (default `587`; `465` uses TLS). |
| `SMTP_USER` | Optional | SMTP username. |
| `SMTP_PASS` | Optional | SMTP password. |
| `SMTP_FROM` | Optional | Sender override for SMTP, e.g. `Slotify <noreply@slotify.eg>`. |

Generate a secret with: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

### Render steps

1. **Create the database.** Create a free PostgreSQL database (Neon or Render PostgreSQL) and copy its connection string.
2. **Push the code** to GitHub (`ahmedhamdy33/Slotify`).
3. In Render choose **New → Web Service** and connect the repository.
4. Configure the service:
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
   - **Health Check Path:** `/api/health`
5. Under **Environment**, add `NODE_ENV=production`, `DATABASE_URL`, and `SESSION_SECRET`. Because Render free web services block outbound SMTP ports, also add `BREVO_API_KEY`, `MAIL_FROM_EMAIL`, and `MAIL_FROM_NAME` for email delivery via Brevo's HTTPS API.
6. Click **Create Web Service** and wait for the first deploy to go live.
7. **Create the schema and demo data once.** Open the service **Shell** tab in Render (or run locally with `DATABASE_URL` pointing at the production database) and run:
   ```bash
   npm run migrate
   npm run seed
   ```
   > **Warning:** `npm run seed` truncates all tables before inserting demo data. Run it only on a new or demo database, never on a database holding real data.
8. Open the Render URL and log in with a demo account (see *Demo Accounts* above).

Notes: free Render services sleep after inactivity, so the first request after idle time can take about 30 seconds. Re-running `npm run migrate` is safe (`CREATE ... IF NOT EXISTS`).


## Future Work

The following features and SRS items were deferred from the current release and remain planned for future iterations:

- **Player & Booking Enhancements:**
  - Promo coupons created by admins and applied at booking (`FR-55`)
  - Favorite courts list (`FR-52`)
  - Shareable booking summary link without contact details (`FR-53`)
  - Find players / open matches on confirmed bookings (`FR-56`)
  - Dark mode theme toggle persisted in `localStorage` (`FR-54`)
  - Review and rating submission by players after `COMPLETED` bookings (`FR-50`, `FR-51`)
- **Notifications & Reminders:**
  - In-site notifications center
  - Scheduled 2-hour booking reminder emails (`FR-49` reminder job, currently skipped; confirmation, cancellation, and court-approval/rejection emails are active)
- **Admin Dashboard Extensions** *(database tables, columns, and admin sub-roles remain in place)*:
  - Managing admin accounts (create, edit, deactivate admins, reassign `admin_type`, `FR-40`)
  - Removing inappropriate reviews (`FR-42`)
  - Activating or deactivating user accounts (`FR-43`)
  - Admin complaint management screens (`OPEN` → `IN_PROGRESS` → `RESOLVED`, `FR-48`)
  - Commission rate editing UI (`FR-45`, currently defaulting to `10%` in `platform_settings`)
- **Out-of-Scope / External Integrations:**
  - Real online payment gateway integration (currently simulated)
  - Automated online refunds
  - Self-service password recovery
