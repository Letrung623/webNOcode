# webNOcode

Dành cho người không biết về công nghệ thông tin cũng có thể triển khai trang web với AI.

webNOcode turns an idea into a working static website and then into a build-ready spec by chatting with Claude, using your own Anthropic API key. Step 1 (Tạo giao diện) interviews you and draws the site, which you test, edit by drag and drop or with AI, and download as a .zip. Step 2 (Triển khai ý tưởng) takes that site plus your business files (Excel, Word, photos) and writes the spec `ideas_<slug>.md`.

- Live: https://letrung623.github.io/webNOcode/
- Spec: [docs/ideas_webNocode.md](docs/ideas_webNocode.md) · Tech: [docs/tech.md](docs/tech.md) · Architecture: [docs/architecture.md](docs/architecture.md)

## Using the live site

Open the link, paste your Anthropic key (`sk-ant-…`) on the start screen, and click **Create website**. Everything (projects, sites, files, the encrypted key) is stored in your browser (IndexedDB). AI calls go directly from your browser to Anthropic with your key. Clearing site data for the page deletes your projects.

## Run locally

Requirements: Node 24.

```sh
npm ci
npm run dev        # http://127.0.0.1:3000, API runs in the page (same as GitHub Pages)
npm test           # unit + API tests (AI replaced by a scripted fake)
npm run build      # static build in dist/
```

### Worker mode (tech.md target: Hono on Cloudflare Workers + PostgreSQL + R2)

```sh
npm run db:up                      # Postgres 17 in Docker on 127.0.0.1:5432
cp .dev.vars.example .dev.vars     # fill APP_ENCRYPTION_KEY
VITE_API_MODE=remote npm run build # frontend that calls /api over the network
npm run dev:worker                 # wrangler dev on 127.0.0.1, local R2 under ./data
```

## CI/CD

- `.github/workflows/ci.yml`: typecheck, tests, Pages build, Worker dry-run build on every push and PR.
- `.github/workflows/deploy.yml`: after CI passes on `main`, deploys `dist/` to GitHub Pages. It also deploys the Worker to Cloudflare when the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` exist (set `DATABASE_URL` or a Hyperdrive binding, the `APP_ENCRYPTION_KEY` secret and an R2 bucket `webnocode-files` first).

## Layout

| Path | What |
|---|---|
| `src/app/` | React screens S-01…S-06, API client, preview iframe and edit layer |
| `src/api/` | Hono API (`createApp`), agent runtime, Anthropic client, file handling |
| `src/api/domain/` | Pure site rules: checker, edit ops, feature delete, ids, slug, frame codes |
| `src/hosts/` | Browser host (PGlite + IndexedDB) and Cloudflare Worker host |
| `assets/` | Verbatim AI prompts, site template (`base.css`, `hanh-vi.js`), built-in parts |
| `du-an/` | Original HTML mockup the screens are ported from |
