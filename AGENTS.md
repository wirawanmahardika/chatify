# Chatify Project Guidelines

Chatify is a real-time chat web application (WhatsApp Web style, email/username based without requiring a phone number) split into two directories:

- `backend/` — **Bun**, **Elysia**, **SQLite** (`bun:sqlite`), **Drizzle ORM**, **Zod** (REST JSON API + WebSocket JSON Hub)
- `frontend/` — **React 19**, **Vite 8**, **TypeScript**, **Tailwind CSS v4 + DaisyUI v5**, **TanStack Query**, **Zustand**, **Dexie.js** (IndexedDB untuk kunci E2EE & indeks pencarian pesan lokal)

## Tech Stack

- **Backend**: Bun, Elysia (`elysia`), SQLite (`bun:sqlite`) + Drizzle ORM (`drizzle-orm`, `drizzle-kit`), **Zod** exclusively (`zod` for env config in `backend/src/config.ts`, HTTP/WS validation, and domain schemas)
- **Frontend**: React 19 + React Compiler, Vite 8, React Router, TanStack Query, Zustand, Dexie.js, Tailwind CSS v4 + DaisyUI v5, Lucide icons, Web Crypto API (E2EE)

## Project Structure

- `backend/src/index.ts` — Server entrypoint
- `backend/src/app.ts` — Elysia app factory, security headers (strict CSP), cookies, and module registration
- `backend/src/config.ts` — Validated environment variables (`config` / `env`)
- `backend/src/modules/<feature>/` — Feature modules (`auth`, `profile`, `contacts`, `chat`):
  - `index.ts` — Elysia HTTP/WebSocket routes
  - `model.ts` — Zod schemas (`z`) and inferred TypeScript types (`z.infer<typeof ...>`)
  - `service.ts` — Business logic and Drizzle database queries
- `backend/src/infra/` — Infrastructure & technical I/O (`db.ts`, `schema.ts`, `seed.ts`, `storage.ts`, `logger.ts`, `rateLimit.ts`)
- `backend/src/shared/` — Pure cross-feature utilities (`idGenerator.ts`, `http.ts`)
- `backend/drizzle/` — Generated Drizzle SQL migrations and snapshots
- `frontend/src/` — React SPA organized into `app/`, `lib/` (`api.ts`, `ws.ts`, `db.ts`, `crypto/`), `features/` (`auth`, `chat`, `contacts`, `profile`), and `shared/`

## Development Commands

- Backend (`cd backend`):
  - `bun run dev` — Start Elysia API & WS server in watch mode
  - `bun run check` — Run Biome lint, TypeScript typecheck, and `bun test`
  - `bun run build` — Compile self-contained server binary
- Frontend (`cd frontend`):
  - `bun run dev` — Start Vite dev server (proxies `/api`, `/ws`, `/avatars`, `/uploads` to backend)
  - `bun run lint` — Run `oxlint`
  - `bun run build` — Run `tsc -b` and `vite build`

## Core Rules

1. **Follow the module pattern**: Backend features belong in `backend/src/modules/<feature>/` separated into `index.ts`, `model.ts`, and `service.ts`; frontend features belong in `frontend/src/features/<feature>/`.
2. **Keep routes thin**: Backend `index.ts` / `routes/*.ts` handle HTTP/WS routing, cookies, status codes, and Zod validation; delegate business logic and DB queries to `service.ts`.
3. **Database & Validation**: Use **SQLite** (`bun:sqlite`) with `drizzle-orm` (schema in `backend/src/infra/schema.ts`, migrated via `backend/drizzle/`) and **Zod** exclusively for all validation.
4. **Strict E2EE & Security**: Never silently downgrade encrypted messages to plaintext; enforce anti-IDOR membership checks, rate limits, and strict CSP without `unsafe-eval`.
5. **Language**: All user-facing UI text, validation messages, and error messages must be written in **Indonesian**.
