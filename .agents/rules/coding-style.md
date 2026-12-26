---
trigger: always_on
---

# Coding Style & Technical Conventions

## TypeScript

- Respect `strict: true` in `tsconfig.json`. Avoid `any` where proper types can be defined or inferred.
- Infer request/domain types from Zod schemas using `z.infer<typeof schema>` in `model.ts` instead of duplicating interfaces manually.
- Use `import type` when importing types only.

## Backend: Elysia & Validation (Zod Only)

- Use **Zod** (`zod`) exclusively for all validation—environment config (`backend/src/config.ts`), route inputs (`body`, `query`, `params`), and WebSocket event payloads. Do not use Elysia TypeBox (`t`).
- Read environment variables exclusively from `config` in `backend/src/config.ts` rather than accessing `process.env` directly across modules.
- Protect authenticated routes with `requireAuthPlugin` (`backend/src/modules/auth/session.ts`) instead of repeating manual `if (!user)` checks. Never nest `.use(scopedPlugin)` inside another `{ as: 'scoped' }` Elysia plugin—share a plain helper function (e.g., `resolveSession`) instead to avoid Elysia plugin scoping bugs (`401`).
- Extend `AppError` (`backend/src/shared/errors.ts`) for domain errors (`AuthError`, `ProfileError`, `ContactError`, `ChatServiceError`) and rely on the global `.onError({ as: 'global' })` in `backend/src/app.ts` for `VALIDATION` (`422`), `AppError`, `NOT_FOUND` (`404`), and `500` responses—do not duplicate per-route `error()` handlers or boilerplate `try/catch` blocks.
- Return consistent JSON error payloads `{ error: string, fieldErrors?: Record<string, string[]> }` with appropriate HTTP status codes (`400`, `401`, `403`, `404`, `409`, `422`, `429`, `500`).
- Return user-facing validation and error messages in **Indonesian**.

## Database (SQLite & Drizzle ORM)

- Use **SQLite** via Bun's built-in `bun:sqlite` driver with Drizzle ORM (`drizzle-orm/sqlite-core` in `backend/src/infra/schema.ts`, `drizzle-orm/bun-sqlite` in `backend/src/infra/db.ts`).
- Keep SQLite pragmas enabled (`foreign_keys = ON`, `journal_mode = WAL`, `busy_timeout`) and use `db.transaction(...)` for multi-statement writes.
- Always import `db` and table definitions (`*Table`) from `backend/src/infra/db.ts`.
- Keep all Drizzle queries inside `service.ts` files, not inside route handlers.
- When modifying `backend/src/infra/schema.ts`, generate Drizzle migrations in `backend/drizzle/` (`cd backend && bun run db:generate`).

## Frontend (React 19, Vite 8, Tailwind CSS v4, DaisyUI v5)

- Use **React 19** (with **React Compiler** enabled in `vite.config.ts`) functional components with TypeScript, **TanStack Query** for server state, **Zustand** for client UI/session state, and **Dexie.js** for E2EE identity keys & local/global encrypted message search indexing.
- Keep `oxlint` at **0 warnings** so React Compiler never bails out silently: never call `setState` synchronously inside `useEffect` (`react(set-state-in-effect)`); reset modal or child state via conditional mounting (`{open && <Modal />}`) or a `key` prop instead.
- Subscribe to external singletons (`e2eeEngine`, `wsClient`) exclusively through the `useSyncExternalStore` hooks in `frontend/src/shared/hooks/useRealtimeStatus.ts` (`useWsStatus`, `useE2EEStatus`, `useE2EEKeyGeneration`), not manual `useState` + `useEffect`.
- Manage ephemeral UI timers (such as typing expiry) with targeted per-key `setTimeout` cleanup inside `uiStore.ts` rather than global background `setInterval` loops in `providers.tsx`.
- Parse HTTP error payloads via the shared `parseErrorPayload` helper in `frontend/src/lib/api.ts`.
- Style components with canonical **Tailwind CSS v4** classes and **DaisyUI v5** utilities.
- Never silently fall back to plaintext when E2EE encryption fails; always surface a clear Indonesian error/status message.
- Revoke any created `Blob` object URLs (`URL.revokeObjectURL`) when unmounting or replacing decrypted media.

## Logging

- Use the structured JSON logger in `backend/src/infra/logger.ts` instead of calling `console.log`, `console.warn`, or `console.error` directly across backend modules.
- Include structured context fields (`module`, `userId`, `roomId`, `error`) and gate `debug` logs by `config.NODE_ENV`.
- Never log secrets, plaintext passwords, `passwordHash`, session IDs, cookies, or tokens.
