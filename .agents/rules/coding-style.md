---
trigger: always_on
---

# Coding Style & Technical Conventions

## TypeScript

- Respect `strict: true` in `tsconfig.json`. Avoid `any` where proper types can be defined or inferred.
- Infer request/domain types from Zod schemas using `z.infer<typeof schema>` in `model.ts` instead of duplicating interfaces manually.
- Use `import type` when importing types only.

## Elysia & Validation (Zod Only)

- Use **Zod** (`zod`) exclusively for all validation—environment config (`src/config.ts`), route inputs (`body`, `query`, `params`), and domain schemas in `model.ts`. Do not use Elysia TypeBox (`t`).
- Read environment variables exclusively from `config` in `src/config.ts` rather than accessing `process.env` directly across modules.
- For HTMX-triggered redirects on form/action endpoints, set `set.headers['HX-Redirect'] = '...'`; for standard navigation redirects, use Elysia's `redirect(...)`.
- Return user-facing validation and error messages in **Indonesian**.

## Database (SQLite & Drizzle ORM)

- Use **SQLite** via Bun's built-in `bun:sqlite` driver with Drizzle ORM (`drizzle-orm/sqlite-core` tables in `src/shared/schema.ts`, `drizzle-orm/bun-sqlite` client in `src/shared/db.ts`); do not introduce PostgreSQL or other database servers.
- Keep SQLite pragmas enabled (`foreign_keys = ON`, `journal_mode = WAL`, `busy_timeout`) and use `db.transaction(...)` for multi-statement writes.
- Always import `db` and table definitions (`*Table`) from `src/shared/db.ts`.
- Keep all Drizzle queries inside `service.ts` files, not inside route handlers (`index.ts`) or JSX views (`views.tsx`).
- Pair `drizzle-orm` with **Zod** validations (e.g., `drizzle-zod` or Zod schemas aligned with database tables) whenever possible.
- When modifying `src/shared/schema.ts`, generate Drizzle migrations in `drizzle/` (`bun run db:generate`) rather than altering the database manually.

## Views & Frontend (JSX, HTMX v4, Alpine.js, Tailwind, DaisyUI)

- Use **HTMX v4** and **Alpine.js** installed via the package manager, not manually vendored static files.
- **HTMX v4 First**: Prioritize and utilize all native **HTMX v4** features before using Alpine.js or other client-side libraries. Only reach for Alpine.js or custom JavaScript when HTMX v4 does not provide the required capability.
- Use `@elysiajs/html` (`Html`) JSX pragma as configured in `tsconfig.json` (`jsxFactory: "Html.createElement"`, `jsxFragmentFactory: "Html.Fragment"`).
- Wrap full pages with `Layout` from `src/shared/views/layout.tsx` and enable only the scripts needed (`alpine`, `htmx`, `htmxWebSocket`, `customScript`).
- Return partial JSX components from `views.tsx` for HTMX swaps and error fragments instead of building raw HTML strings.
- Style components using Tailwind CSS v4 and DaisyUI v5 utility classes; put custom CSS only in `public/input.css`.
- Follow HTMX v4 conventions documented in `.agents/skills/htmx-*` (copied from `node_modules/htmx.org/dist/skills/`): use colon-separated events (`htmx:before:request`, `htmx:after:request`, `htmx:config:request`, `hx-on:htmx:*`), `event.detail.ctx.request` for request mutation, explicit `:inherited` modifier where inheritance is needed, `hx-ignore` instead of HTMX 2's `hx-disable`, and `bunx htmx.org upgrade-check --ext .tsx -- ./src ./public` to verify compatibility.

## Logging

- Use a lightweight shared logger wrapper in `src/shared/logger.ts` instead of calling `console.log`, `console.warn`, or `console.error` directly across modules.
- Include structured context fields (e.g., `module`, `userId`, `roomId`, `error`) and appropriate log levels (`debug`, `info`, `warn`, `error`), gating verbose `debug` logs based on `config.NODE_ENV`.
- In production (`config.NODE_ENV === 'production'`), write log output to files inside `./logs` (creating the directory automatically if needed and keeping `./logs` out of version control).
