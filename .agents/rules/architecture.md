---
trigger: always_on
---

# Feature-Based Architecture

This project follows a **feature-based modular monolith architecture** centered around `src/modules/<feature>/`, `src/infra/`, and `src/shared/`.

## Dependency Direction

- `src/index.ts` → `src/app.ts` → `src/modules/*` → `src/shared/*` & `src/infra/*`
- `src/shared/` and `src/infra/` must **never** import from `src/modules/*`.
- `src/config.ts` may be imported by `src/index.ts`, `src/app.ts`, `src/infra/*`, `src/shared/*`, and `src/modules/*`.

## Feature Modules (`src/modules/<feature>/`)

- Group code by business capability/domain (`auth`, `profile`, `contacts`, `chat`) rather than by technical layer at the top level.
- Each feature module is self-contained and organized into:
  - `index.ts` — Elysia module (`new Elysia(...)`) defining HTTP routes, WebSocket handlers, and route-level hooks/middleware.
  - `model.ts` — Zod validation schemas (`z`) and inferred domain/request types (`z.infer<typeof ...>`).
  - `service.ts` — Feature business logic and Drizzle ORM queries.
  - `views.tsx` — Feature-specific JSX pages and HTMX partial components.
- Register every feature module in `src/app.ts` via `.use(<feature>Module)`. Do not define feature routes or business logic directly in `src/index.ts` or `src/app.ts`.

## Cross-Feature Communication & Boundaries

- Keep feature internals encapsulated. When another feature needs data or behavior (e.g., `chat` validating a user session via `auth`, checking blocks via `contacts`, or updating last seen via `profile`), import only from the target feature's `service.ts`, `model.ts`, or `session.ts`—never reach into another feature's `views.tsx` or `index.ts`.
- Avoid circular dependencies between modules in `src/modules/`. If two or more features share pure utilities or UI components, promote them to `src/shared/`; if they share technical I/O or infrastructure, place it in `src/infra/`.

## Infrastructure Layer (`src/infra/`)

- Reserve `src/infra/` for technical infrastructure and I/O adapters shared across features:
  - `db.ts` & `schema.ts` — SQLite (`bun:sqlite`) + Drizzle ORM client and schema definitions.
  - `seed.ts` — Development database seeding script.
  - `storage.ts` — S3-compatible object storage adapter (with in-memory store for `test`).
  - `logger.ts` — Structured application logger.
  - `rateLimit.ts` — Request & WebSocket rate limiter.

## Shared Layer (`src/shared/`)

- Reserve `src/shared/` strictly for pure cross-feature utilities and reusable UI components:
  - `views/layout.tsx` — App-wide `Layout`.
  - `components/*.tsx` — Reusable cross-feature UI components.
  - Pure utilities (e.g., `idGenerator.ts`).
- Do not place feature-specific business logic, feature-specific views, or feature-specific components inside `src/shared/` or `src/infra/`.
