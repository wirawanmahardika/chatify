---
trigger: always_on
---

# Feature-Based Architecture

This project uses a **two-directory full-stack layout** (`backend/` and `frontend/`) with feature-based modular organization inside each app.

## Backend (`backend/`)

### Dependency Direction
- `src/index.ts` → `src/app.ts` → `src/modules/*` → `src/shared/*` & `src/infra/*`
- `src/shared/` and `src/infra/` must **never** import from `src/modules/*`.
- `src/config.ts` may be imported by `src/index.ts`, `src/app.ts`, `src/infra/*`, `src/shared/*`, and `src/modules/*`.

### Feature Modules (`backend/src/modules/<feature>/`)
- Group code by domain (`auth`, `profile`, `contacts`, `chat`) rather than technical layer at the top level.
- Each module contains:
  - `index.ts` — Elysia routes returning JSON/binary responses (only split into `routes/*.ts` when a module spans multiple sub-domains like `chat`; avoid thin single-file wrappers).
  - `model.ts` — Zod validation schemas (`z`) and inferred domain/request types (`z.infer<typeof ...>`).
  - `service.ts` (or `services/*.ts`) — Business logic and Drizzle ORM queries.
- Register every feature module in `backend/src/app.ts` via `.use(<feature>Module)`.

### Cross-Feature Communication & Boundaries
- Import only from another feature's `service.ts`, `model.ts`, `presence.ts`, or `session.ts`—never import another feature's route files.
- Keep active WebSocket socket & online state unified in `backend/src/modules/chat/presence.ts` (`states`, `onlineUsers`, `registerSocket`, `unregisterSocket`)—never duplicate online user tracking in route handlers.
- Keep `backend/src/infra/` for technical I/O (`db.ts`, `schema.ts`, `storage.ts`, `logger.ts`, `rateLimit.ts`, `socketBus.ts`, `seed.ts`) and `backend/src/shared/` for pure cross-feature utilities (`errors.ts`, `idGenerator.ts`, `http.ts`).

## Frontend (`frontend/`)

- `src/app/` — App router, providers, auth guard, and shell.
- `src/lib/` — Infrastructure clients (`api.ts`, `ws.ts`, `db.ts`, `crypto/`).
- `src/features/<feature>/` — Domain UI, hooks, and feature state (`auth`, `chat`, `contacts`, `profile`).
- `src/shared/` — Reusable cross-feature UI components (`components/`), hooks (`hooks/useRealtimeStatus.ts`), UI store (`stores/uiStore.ts`), and pure helpers (`utils/`).
