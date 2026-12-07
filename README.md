# Slotify

Sports-court booking web platform for Greater Cairo, built as a university Software Engineering / Web Application Development project following the IEEE 830 SRS (`Slotify project SRS.pdf`).

> **Note:** Do not modify or remove `docs/diagrams/`, which contains the project's UML and DFD diagrams.

## Tech Stack

- **Backend:** Node.js, Express
- **Database:** PostgreSQL (`btree_gist` extension, SSL supported for Neon)
- **Frontend:** Plain HTML, CSS, and vanilla JavaScript (bilingual Arabic RTL / English LTR)
- **Testing:** Node.js built-in test runner (`node:test`) with `supertest`
- **Email:** Nodemailer over SMTP (prints to console in development when SMTP env vars are unset)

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
