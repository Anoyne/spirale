# Spirale

An AI-powered QA testing platform that uses Gemini 2.5 Flash to generate Playwright browser test steps from plain-English instructions, then executes them live with SSE streaming.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string
- Required env: `GEMINI_API_KEY` — Google Gemini API key for step generation

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- Frontend: React 19 + Vite + Wouter + TanStack Query + Tailwind CSS v4 + shadcn/ui
- API: Express 5
- DB: PostgreSQL + Drizzle ORM (`lib/db`)
- AI: `@google/generative-ai` with `gemini-2.5-flash` model
- Browser automation: Playwright (Chromium headless)
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec at `lib/api-spec/openapi.yaml`)
- PDF reports: pdfkit (externalized from esbuild bundle)
- SSE: native Express `res.write()` with in-memory subscriber map

## Where things live

- `lib/api-spec/openapi.yaml` — API contract (source of truth)
- `lib/api-client-react/` — generated React Query hooks
- `lib/api-zod/` — generated Zod schemas
- `lib/db/src/schema/` — DB tables: `runs.ts`, `steps.ts`, `screenshots.ts`
- `artifacts/api-server/src/lib/gemini.ts` — Gemini step generation
- `artifacts/api-server/src/lib/runner.ts` — Playwright test executor
- `artifacts/api-server/src/lib/sse.ts` — SSE subscriber manager
- `artifacts/api-server/src/lib/pdf.ts` — PDF report generation (pdfkit)
- `artifacts/api-server/src/routes/runs.ts` — runs CRUD + SSE + PDF endpoints
- `artifacts/api-server/uploads/screenshots/<runId>/` — saved JPEG screenshots
- `artifacts/spirale/src/pages/` — all frontend pages

## Architecture decisions

- **SSE over WebSockets**: Live run progress uses plain SSE (`/api/runs/:id/stream`) — no extra infrastructure, works through HTTP/2 proxies.
- **Async runner**: `executeRun()` fires and forgets on `POST /runs`, returns immediately with run ID so the UI can redirect to the live stream.
- **pdfkit externalized**: pdfkit → fontkit → @swc/helpers chain can't be esbuild-bundled cleanly; added `pdfkit` and `fontkit` to the externals list in `build.mjs`.
- **Screenshots as files**: JPEGs saved to `uploads/screenshots/<runId>/` and served statically at `/api/screenshots/`; only the path stored in DB.
- **Step-stop-on-failure**: First failing step marks all subsequent steps as `skipped` and ends the run. Keeps runs predictable.

## Product

- **Home** (`/`) — Lithos-style cinematic hero with cursor spotlight reveal effect and neon text glow
- **Dashboard** (`/dashboard`) — Stats overview (total/passed/failed/success rate) + recent runs list
- **New Test** (`/new`) — Natural language form: URL + instructions → AI generates and executes steps
- **Run Detail** (`/runs/:id`) — Live SSE-streamed step progress, screenshot strip, Allure-style report tab, PDF download

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

- Run `npx playwright install chromium` inside `artifacts/api-server/` once after fresh clone
- `pdfkit` and `fontkit` must stay in the `external` list in `build.mjs`
- `@google/*` is also externalized by `build.mjs` — `@google/generative-ai` loads from `node_modules` at runtime
- After any schema change: `pnpm --filter @workspace/db run push`
- After any OpenAPI spec change: `pnpm --filter @workspace/api-spec run codegen`

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
