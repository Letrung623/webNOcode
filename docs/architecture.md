# Architecture

Spec: `docs/ideas_webNocode.md` (rules BR-xx, use cases UC-xx, acceptance AC-xx, API A-xx).
Tech choices: `docs/tech.md`. Mockup (source for screens, ids, CSS): `du-an/index.html`, `du-an/base.css`.

## One API, two hosts

The API is one Hono app, `createApp(deps)` in `src/api/app.ts`, mounted at `/api`. It only touches the outside world through `Deps` (`src/api/ports.ts`): `db` (Drizzle over Postgres), `files` (FileStore), `ai` (AiProvider), `secrets`, `assets`, `now`.

| Host | File | DB | FileStore | Used for |
|---|---|---|---|---|
| Browser | `src/hosts/browser.ts` | PGlite on IndexedDB | `IdbFileStore` | GitHub Pages deployment; the app calls `app.fetch()` in-page, AI calls go browser → Anthropic with the user's key |
| Worker | `src/hosts/worker.ts` | PostgreSQL (postgres.js / Hyperdrive) | `R2FileStore` | tech.md target: `wrangler dev --ip 127.0.0.1` locally, `wrangler deploy` to Cloudflare |
| Tests | `tests/helpers/deps.ts` | PGlite in-memory | `MemoryFileStore` | Vitest; AI = scripted `FakeProvider` |

The frontend never knows which host runs: `src/app/api/client.ts` sends a `Request` either to `browserApi().fetch` (default) or to `fetch(VITE_API_BASE + path)` when `VITE_API_MODE=remote`.

Schema: `src/api/db/schema.sql` (applied idempotently at boot) mirrored by `src/api/db/schema.ts` (Drizzle). Shipped text assets (prompts, site template, built-in parts, schema SQL) are bundled by `scripts/gen-assets.mjs` into `src/generated/assets.ts` (run by every npm script).

## Module ownership

| Folder | Owns |
|---|---|
| `src/shared/contract.ts` | DTOs, SSE events, edit ops. Changing it is a cross-team change. |
| `src/api/domain/` | Pure site rules on files: slug (BR-08), frame code (BR-10), `checkSite` (BR-15), edit ops (BR-18/19/20), feature delete (BR-12), local AI edit scope (BR-17), block extraction. No DB, no I/O. |
| `src/api/` (rest) | Routes, repositories, seeding (AC-40), site versions + undo (BR-24), agent runtime + tools (BR-14/16/21), AnthropicProvider, FakeProvider, zip + office conversion (BR-23). |
| `src/app/` | React screens S-01..S-06 ported from the mockup, API client, SSE reader, preview iframe + edit layer (`src/app/preview/`). |
| `src/hosts/` | Host wiring only. |

## Key decisions (with reasons, per spec §0.10)

- **Frontend: Vite + React SPA + react-router instead of Vinext.** GitHub Pages is the only host available without cloud credentials and needs a static SPA; every screen is client-rendered behind one local user, so App Router server features add nothing. Vinext static export is unverified.
- **AI client: direct `fetch` on the Anthropic Messages API instead of Vercel AI SDK.** The agent loop must round-trip provider content blocks verbatim inside a turn (server web-search results), set `cache_control` on the system prompt, and send `anthropic-dangerous-direct-browser-access` in browser mode. A ~200-line client behind `AiProvider` is smaller than adapting the SDK's message model, and the fake provider plugs in at the same seam.
- **Preview via `srcdoc`.** The site is fetched through A-18 and composed into an `<iframe sandbox="allow-scripts" srcdoc>` (opaque origin, cannot reach the app API). The edit layer script is appended to the srcdoc only, never written into site files. This works identically in both hosts.
- **Undo chain.** Each SiteVersion stores `prev_seq` = the version an undo from it restores. A normal save sets `prev_seq = current.seq`; undo from C creates U with C.prev's manifest and `U.prev_seq = target.prev_seq`. Pruning keeps the current version plus the 50 versions reachable through `prev_seq` (BR-24: exactly 50 undos).
- **Pre-draw working copy.** Before the first draw, agent file writes (features.json, features/*.md) live in a draft manifest at FileStore `projects/<id>/draft.json`; the first completed draw creates SiteVersion `ai_draw`.
- **Worker encryption key** is the secret `APP_ENCRYPTION_KEY`; the browser host keeps its random key in `localStorage` (the analogue of `DATA_DIR/secret.key`).
