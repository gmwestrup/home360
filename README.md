<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/logo-horizontal-dark.svg"><img alt="Home360" src="brand/logo-horizontal.svg" width="420"></picture></p>

# Home360

[![License MIT](https://img.shields.io/badge/license-MIT-yellow)](LICENSE)
![Version](https://img.shields.io/badge/version-1.1.0-34634f)
![Node](https://img.shields.io/badge/Node.js-24%2B-43853d)
[![CI](https://github.com/gmwestrup/home360/actions/workflows/ci.yml/badge.svg)](https://github.com/gmwestrup/home360/actions/workflows/ci.yml)

Home360 brings household assets, maintenance, warranties, spending, documents, contractors and projects together by property. Use the standalone Windows app or run a shared server with Docker Compose.

![Home360 workflow](assets/workflow.svg)

- **Inventory and insurance** — Record purchase details, serial numbers, receipts, photos and estimated replacement costs. Download an Excel workbook, a PDF with linked JPEG and PNG photos, or a ZIP with the workbook and supporting files.
- **Maintenance and coverage** — Schedule tasks by date, odometer or both. Completion logs preserve parts, cost and contractor and automatically reschedule repeating work. See warranty expirations, upcoming bills and vehicle registration reminders on the dashboard.
- **Expenses and improvements** — Track recurring bills, subscriptions, actual spending, monthly category budgets and project costs. Mark subscriptions for review.
- **Documents and scanning** — Upload local PDF, JPEG, PNG or WebP files up to 15 MB. Scan an English-language receipt or equipment label from a JPEG or PNG to suggest model, serial, total and an ISO-format purchase date. Check suggestions before saving.
- **Replacement planning** — Set a replacement year or estimate it from purchase year plus useful life. The five-year forecast rolls overdue estimates into the current year.
- **Household accounts** — The owner manages properties and member accounts. Every member can see and edit shared household records.

![Illustrative dashboard using sample household records](assets/dashboard-example.svg)

### Windows x64

Open `windows/Home360-Windows-x64.exe` from the full distribution or the Windows release ZIP. Create your owner account at first launch. No Docker, Python, or separate Node installation is required. See the [Windows guide](windows/README.md) for backups and build instructions.

### Docker Compose and Portainer

With Docker Engine and Compose installed, create a `.env` in the project folder based on [docker/.env.example](docker/.env.example). Set a unique database password. Open a terminal in the extracted project folder and run:

```console
docker compose up -d --build
docker compose logs home360
```

Open `http://localhost:8080`. Enter the first-run setup code printed in the container log, or the code you configured in `.env`. For Portainer, paste [docker/portainer-stack.yml](docker/portainer-stack.yml) into a new stack and set its environment values. The stack pulls the GitHub Container Registry image and uses PostgreSQL. See the [Docker guide](docker/README.md) for LAN configuration, HTTPS and backup commands.

### Move a v1 database

Make a consistent backup of the old SQLite database while the legacy app is stopped, then go to **Settings → Import Home360 v1** and select the backup. The importer adds records to the selected property and leaves the source database alone. It imports items, multiple warranties per item, maintenance schedules and completion history, recurring bills, and a valid saved accent color. Create a new owner and member accounts for the new app. The old Flask source and its tests are kept for legacy support and import verification.

### Scheduling and privacy

Maintenance alerts cover overdue work and the next seven days. Warranties cover expired records and those ending within 90 days. Active bills and registration renewals surface at 30 days. Time-based maintenance advances from the completion date. Earlier log entries do not move a later date backward. Marking a bill renewed advances it to the next future occurrence. Monthly estimates normalize weekly, monthly, quarterly and yearly costs in USD. Reminders are in-app and available at the authenticated `/api/due` endpoint. The web app can be installed from a supported browser when served over HTTPS or localhost.

SQLite (Windows) or the local PostgreSQL volume (Docker) holds the records and private attachments. OCR uses bundled English data and runs on the Home360 host. Treat backups and reports as sensitive household records. See [SECURITY.md](SECURITY.md).

### Development

```console
npm ci
npm run build
npm test
npm start
```

Open `http://localhost:8080`. Run `npm run dev` alongside the server for Vite development. Select **Explore sample home** on a fresh dashboard to add a clearly labeled example property. Use **Settings → Import Home360 v1** to migrate real records. External integrations, MFA/SSO, bank import, push notifications and cloud AI are outside this build. Recall references are entered manually.

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [Releasing](RELEASING.md) · [License](LICENSE)

