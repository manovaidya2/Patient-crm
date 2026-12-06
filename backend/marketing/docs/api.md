# Manovaidya Business OS — Marketing module API

Base URL: `http://localhost:5019/marketing/api` (served by the main backend).
Authenticated routes need `Authorization: Bearer <token>`. Page access (n/v/e/a) is checked on the server (`config/roles.js`).

## Setup

```bash
cd backend/marketing
# Set MONGO_URI, JWT_SECRET, and SEED_PASSWORD in ../.env
npm run seed                # reference data + one login per role: <role>@manovaidya.local
npm run seed -- --sample    # also 30 days of sample numbers, a plan, pieces, keywords, one ad
npm run dev              # starts the main backend with Marketing on the same port
cd ../../frontend/marketing && npm run dev
```

On a local demo database, set `SEED_PASSWORD` (at least 8 characters), run `npm run seed`, and set `SHOW_DEMO_CREDENTIALS=true` in `backend/.env`. Restart the backend and open the Vite dev server on localhost. The login page shows one demo email per role and the shared password configured for seeding. Seeding keeps existing users' passwords.

## First Visit demo

Run `npm run seed:demo` from `backend/marketing` to load the fictional First Visit campaign into the configured Marketing database. The seed uses the current India date and the existing Marketing owner and editor for assignments. It fills missing records and preserves existing rows with matching keys. Daily tracking figures are synthetic aggregates.

1. Open **Owner Dashboard** and **Tracking & Lead Quality**. Compare the 30-day channel trend, review the event spike, and find the two latest unconfirmed days.
2. Open **Ad Engine**. Compare the live-test metrics for the checklist hook with the question-hook variant waiting for approval. The budget proposal links back to the live test.
3. Open **Content Plan**, **Writer's Desk**, and **Content Production**. Follow the next month's first-visit topics through script, review, production, scheduling, and the posted carousel. **Approvals & Compliance** shows the items waiting on the signed-in role. **Organic Growth Engine** shows the posted carousel's results.
4. Open **SEO Command**, **Ideas & Libraries**, **Platform Playbook**, **Platforms Hub**, **Trust & Testimonials**, and **Partners & Events** for the supporting keyword, creative, checklist, consent, and workshop examples.
5. Open **My Day**, **Task Verification**, **Scorecards**, and **Reports & Insights**. The owner has a review task, and the editor has a proof link for verification and an end-of-day report. **Activity Log** records the demo import. **Roles & Access**, **Settings**, and **Tech & Connectors** show the Marketing environment's own configuration and job history.

For API tests, start with `GET /leads/dashboard`, `GET /ads`, `GET /content/queue?all=true`, `GET /work/approvals`, and `GET /tasks/verify`. Use the bearer token returned by the Marketing sign-in endpoint.

## Routes

| Area | Routes |
| --- | --- |
| Auth | `POST /auth/login`, `GET /auth/me` (user, access, nav, landing desk), `POST /auth/password` |
| Admin | `/admin/users`, `/admin/access[/:role]`, `/admin/settings`, `/admin/audit`, `/admin/tech`, `/admin/jobs/:job/run`, `/admin/tracking` |
| Task engine | `GET /tasks/myday`, `POST/DELETE /tasks/check/:templateId`, `/tasks/templates`, `/tasks/assigned`, `/tasks/eod`, `/tasks/verify[/:id]`, `POST /tasks/alerts/:id/ack`, `GET /alerts` |
| Leads | `GET /leads/dashboard`, `/leads/daily` (GET, `PUT /:date`, `POST /csv`, `/:date/:channel/correct`, `/:date/confirm`), `GET /leads/quality`, `/leads/campaigns` |
| Ads | `/ads`, `/ads/:id`, `/:id/stage`, `/:id/approve`, `/:id/metrics`, `/metrics/csv`, `/:id/day3`, `/:id/decision`, `/:id/budget-proposal`, `GET /ads/plan-check` |
| Content pipeline | `/content/plan/:month` (+ `/slots`, `/approve`), `/content/items[/:id]`, `/:id/complete`, `/:id/approve`, `/:id/sendback`, `/:id/results`, `/content/queue`, `/content/by-role`, `/content/calendar` |
| Studio | `/studio`, `/studio/:id`, `/:id/step`, `/:id/submit`, `/:id/review`, `/:id/ai` |
| SEO | `/seo/keywords`, `POST /seo/gsc/import`, `GET /seo/opportunities`, `POST /seo/onpage`, `/seo/items/:kind[/:id]`, `POST /seo/article/ai` |
| Work | `/work/reference`, `/work/claims/scan`, `/work/claims/rules`, `/work/playbook`, `/work/library/:kind`, `/work/testimonials` (+ `/:id/consent`), `/work/partners`, `/work/events`, `/work/experiments`, `/work/platform-weeks`, `/work/organic/targets`, `/work/proposals[/:id/decide]`, `/work/approvals`, `/work/scorecards/(me|team|manual)`, `/work/desk`, `/work/ai/topics/:month`, `/work/ai/adcopy/:id` |

Business rules live in `services/`: `taskEngine.js` (R.1), `pipelineService.js` (§7.5), `adVerdict.js` (§8.1), `seoRules.js` (§8.2), `organicRules.js` (§8.3, §8.5), `studioQuality.js` (§7.3, §8.4), `claimScanner.js` (§8.7), `kpiService.js` (R.4, §9), `jobService.js` (§5, §10), `claudeService.js` (§7.4).
