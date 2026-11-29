# tech.md — webNOcode

Source of truth for agents. Built from `ideas_webNocode.md` (spec) + mockup `du-an/index.html`. Rule IDs (BR-xx), use cases (UC-xx), AC IDs and API IDs (A-xx) refer to the spec; read the spec for full wording of each rule. Every spec AC-xx becomes ≥1 test named by its AC ID.

## Stack
### Frontend
- Vinext 1.x (Next.js 16 App Router API on Vite) + React + TypeScript — base stack; renders the 6 mockup screens; no `"use cache"`, Cache Components, PPR or Vercel-only features
- Mockup `base.css` / `hanh-vi.js` reused for app chrome; site preview in `<iframe sandbox="allow-scripts">` (no same-origin)
- Edit layer = app-injected script talking to the app via `postMessage`; never written into site files
### Backend
- Hono 4.x + TypeScript on Cloudflare Workers (separate API app) — base stack; SSE via Hono `streamSSE`
- v1 runs locally with `wrangler dev --ip 127.0.0.1` (workerd); same code deploys to Workers later (spec §15)
- HTML edits / `check_site`: `parse5` or `linkedom` (pure JS, Workers-safe), never regex
- Zip: `fflate` (streaming unzip, traversal + size guards)
- Office conversion: SheetJS (`xlsx`) → CSV; docx → markdown via a Workers-compatible converter (verify, see Assumptions)
### Database
- PostgreSQL + Drizzle ORM — base stack; v1: Postgres in Docker Compose (WSL); later: Neon, no schema change
- Driver: `postgres` (postgres.js) with `nodejs_compat`; production connects via Hyperdrive
### Auth
- None in v1 (spec: single local user, no login). Better Auth reserved for multi-user; all checks go through `can(actor, action, resource)` returning allow in v1

## Modules
- `ai-api` — Vercel AI SDK (`ai` + `@ai-sdk/anthropic`) behind the spec's `AiProvider` interface (`AnthropicProvider`); streaming, tool use, prompt caching on system prompt, `anthropic.tools.webSearch` for spec turns (U-2)
- `file-storage` — R2 via S3 SDK behind the spec's `FileStore` interface; v1 uses the local R2 binding of `wrangler dev` persisted under `DATA_DIR` (`--persist-to`), so no cloud account is needed

## Features
Common to all project-scoped features: every `/api/projects/:id/*` handler loads the project and calls `can()`; resources (parts, files, specs, messages, versions) are always queried by `project_id` = path id (BR-06).

### F-001 Save / remove AI key (UC-01)
- Routes: `/` (S-01 `#trang-bat-dau`); A-01, A-02, A-03
- Data: AppSettings(api_key enc, api_key_last4, api_key_status, api_key_checked_at)
- Permissions: User → read status, update, delete key; full key never readable
- Acceptance:
  - [ ] AC-01: provider-accepted key → status `valid`, `#trang-thai-key` = "Đã có key ••••<last4>"; A-01 response never contains the full key
  - [ ] AC-02: valid "wxyz" key stored, new key rejected 401 → "Key không dùng được"; stored key still "wxyz"; AI calls still succeed
  - [ ] AC-03: empty input → no provider request; "Bạn chưa dán key"
  - [ ] AC-04: provider unreachable → no DB change; toast "Không kiểm tra được key, kiểm tra mạng rồi thử lại"
  - [ ] AC-50: "sk-proj-…" key → "Key không dùng được"; stored valid key unchanged
  - [ ] Key stored in DB is AES-256-GCM ciphertext, not plaintext
  - [ ] DELETE A-03 → status `none`, last4 null

### F-002 Enter Create website without a key (UC-02)
- Routes: `/` → `/bat-dau-tao`; shared popup `#o-chua-co-key`
- Data: AppSettings.api_key_status
- Permissions: User → navigate (no key needed, BR-03)
- Acceptance:
  - [ ] AC-05: status `none`, click `#nut-create-website` → S-02 shown with `#o-chua-co-key` open; `#nut-ve-nhap-key` → S-01 with focus in `#o-nhap-key`
  - [ ] `#nut-dong-chua-co-key` closes popup, stays on S-02
  - [ ] `#nut-update-website` disabled with "Sắp ra mắt"

### F-003 Choose a direction (UC-03)
- Routes: `/bat-dau-tao` (S-02) → `/du-an/moi/tao` | `/du-an/moi/trien-khai` | `/`
- Data: none
- Permissions: User → navigate
- Acceptance:
  - [ ] `#the-tao-giao-dien` → S-03 new context; `#the-trien-khai-y-tuong` → S-06 new context; `#nut-quay-lai-bat-dau` → S-01; all clickable without key

### F-004 Browse and select frames (UC-04, BR-07, BR-11)
- Routes: `/du-an/:id/tao` (S-03 `#kho-khung`); A-04, A-08, A-12
- Data: FrameGroup, Frame (non-deleted), Project.frame_id, frame_code_snapshot
- Permissions: User → read frames; update frame of own project while `draft|interviewing_ui`
- Acceptance:
  - [ ] AC-08: BH-01 + QL-01 exist, click "Quản lý" → only QL-01 shown
  - [ ] AC-09: empty group → "Nhóm này chưa có khung · AI sẽ tự dựng khung giúp bạn"
  - [ ] AC-10: select BH-01 in new context → `draft` project with frame BH-01, chip "Đang dùng khung BH-01"; click again → chip "Chưa chọn khung · AI sẽ chọn giúp"
  - [ ] AC-12: project `drawn` → PATCH frame_id returns 409 `FRAME_LOCKED`; cards disabled
  - [ ] AC-52: BH-03, BH-01 shown as BH-01, BH-03
  - [ ] Default group on load = Bán hàng; thumbnails are live scaled iframes of A-08

### F-005 Lazy project creation (UC-05, BR-08)
- Routes: `/du-an/moi/tao` → replaced by `/du-an/:id/tao` after creation; A-10
- Data: Project(name, slug, status=draft)
- Permissions: User → create
- Acceptance:
  - [ ] AC-11: open S-03 new context and leave with no action → 0 projects created
  - [ ] First of frame select / logo upload / chat send creates exactly one project; URL replaced
  - [ ] Default name "Dự án <dd/mm/yyyy HH:mm>" unless `set_project_name` was called

### F-006 Upload logo (UC-06)
- Routes: S-03 `#o-logo`; A-14
- Data: Project.logo_path → site `assets/logo.<ext>`
- Permissions: User → update own project; project B's logo endpoint rejects/404s when id is A's resource mismatch
- Acceptance:
  - [ ] AC-13: 1 MB png → saved as `assets/logo.png`, attached as image to next AI turn; 6 MB png or .pdf → toast "Logo cần là ảnh, tối đa 5 MB", nothing saved
  - [ ] Accepts png/jpg/jpeg/webp/svg; replacing overwrites and does not re-run AI

### F-007 Create-UI chat agent (UC-07, BR-13–BR-17)
- Routes: S-03 `#khung-chat-tao`, S-04 `#chat-noi`/`#bong-chat`; A-15, A-16, A-17 (SSE events: `text_delta`, `system_event`, `features_updated`, `site_updated`, `approval_requested`, `error`, `done`)
- Data: Conversation(kind=create_ui), Message, SiteVersion, Project.status/palette/frame
- Permissions: User → create messages in own project only; agent tools scoped to the project site folder
- Acceptance:
  - [ ] AC-06: status `none`, send on S-03 → no provider call, text stays in input, `#o-chua-co-key` opens
  - [ ] AC-07: provider 401 mid-use → status `invalid`, turn ends without broken message, popup opens
  - [ ] AC-14: system prompt begins with exact bytes of `prompts/grill-ideas-fe.md`, then BR-14 addendum
  - [ ] AC-15: features.json with `xem-menu` xong + `dat-mon` dang-lam → system chip posted; sidebar shows only "1 Xem menu"
  - [ ] AC-16: `request_draw_approval` → `#nut-dong-y-tao` + `#nut-chua-tao` render; "Đồng ý, tạo đi" sends user message "Triển khai"; "Khoan" focuses input with toast "Bạn cứ kể thêm, AI sẽ hỏi tiếp"
  - [ ] AC-17: approval + clean `check_site` → SiteVersion `ai_draw`, status `drawn`, S-04 in Thử + 💻, chat collapsed
  - [ ] AC-18: still failing after 3 fix rounds → site saved, chip "Có vài chỗ chưa chuẩn, bạn cứ nhắn AI sửa"
  - [ ] AC-19: 429/529 → chip "AI đang bận, thử lại sau ít phút" + "Thử lại"; retry does not duplicate the user message
  - [ ] AC-20: `write_file("../x.txt")` or absolute path → rejected, nothing written outside site folder
  - [ ] AC-21: 40 tool calls → turn ends with chip "AI cần thêm lượt, bạn nhắn 'tiếp' nhé"
  - [ ] Network drop mid-stream → partial text kept, marked "(bị ngắt)", "Thử lại" shown
  - [ ] Post-draw chat message → whole-site change saved as `ai_edit_global`
  - [ ] Agent for project A cannot read/write project B's site folder

### F-008 Open existing project (UC-08)
- Routes: S-03 `#khu-lam-tiep`; A-09, A-11
- Data: Project(name, updated_at, last_screen, current_site_version_id), feature count from features.json
- Permissions: User → read own projects
- Acceptance:
  - [ ] AC-22: A (yesterday, ban-lam-viec), B (today, trien-khai) → order B, A; click A → S-04 with A's latest site in Thử mode
  - [ ] Section hidden when 0 projects; card subtitle "Khung <code> · <n> chức năng · sửa lần cuối <relative time>"
  - [ ] AC-39 (with F-019): reopened project shows saved chat history

### F-009 Feature index and highlight (UC-09)
- Routes: S-04 `#muc-luc`, `#nut-bo-noi-bat`
- Data: features.json of current SiteVersion
- Permissions: User → read own
- Acceptance:
  - [ ] AC-23: click "Đặt món" → blocks with `data-feature` containing `dat-mon` outlined, other `[data-feature]` (incl. `chung`) dimmed; click again clears
  - [ ] Works in both Thử and Sửa

### F-010 Test mode (UC-10)
- Routes: S-04 `#cong-tac-che-do`, `#cong-tac-thiet-bi`; A-18
- Data: current SiteVersion files
- Permissions: User → read own; preview iframe cannot call app API (no same-origin)
- Acceptance:
  - [ ] AC-24: `data-action="mo"` button opens its target inside preview; 📱 → preview width 380px; 💻 → max 1000px
  - [ ] Script inside preview `fetch('/api/projects')` with credentials fails (opaque origin)

### F-011 Edit mode: select + toolbar (UC-11, BR-18, BR-19)
- Routes: S-04 `#thanh-sua-nho` (`#nut-sua-chu`, `#nut-doi-mau`, `#nut-nhan-doi`, `#nut-xoa-phan`); A-19
- Data: SiteVersion (`manual_edit`)
- Permissions: User → update own site; A-19 with target ids not in this project's site → 400
- Acceptance:
  - [ ] AC-25: edit heading text + Enter → new SiteVersion `manual_edit` containing the text
  - [ ] AC-26: duplicate `xem-mon-bac-xiu` → `xem-mon-bac-xiu-2` (+ suffixed descendants), same data-feature; `check_site` no duplicate-id errors
  - [ ] AC-27: "Màu khác" → `--mau-them-1` in `:root`; no raw colour in `index.html`
  - [ ] Shift+click / drag rectangle selects multiple blocks; toolbar only when exactly 1 selected
  - [ ] In Sửa mode site click behaviours do not fire

### F-012 AI edit of selected blocks (UC-12, BR-17)
- Routes: S-04 `#o-ai-canh`, `#o-nhap-ai-canh`, `#nut-gui-ai-canh`; A-20
- Data: SiteVersion (`ai_edit_block`), base.css append
- Permissions: User → update own; needs valid key (BR-04, 424)
- Acceptance:
  - [ ] AC-28: selection `xem-luoi-mon`, AI output also changes `xem-chan-trang` → rejected, retried once; still out of scope → toast "AI chưa sửa được, bạn thử nói cách khác nhé", site unchanged
  - [ ] AI request payload contains only selected blocks' HTML, `:root` vars, class list, user text
  - [ ] Box shows "Đang chọn: <label>" with count; toast "AI đang sửa đúng phần bạn đã chọn…"

### F-013 Drag and drop blocks (UC-13, BR-20)
- Routes: S-04 preview (Sửa); A-19 `op=move`
- Data: SiteVersion (`manual_edit`)
- Permissions: User → update own
- Acceptance:
  - [ ] AC-29: drag `xem-chan-trang` above `xem-phan-menu` → only DOM order changes; no `position:absolute`/pixel offsets; data-id/data-feature unchanged
  - [ ] Insertion line shown; drop inside container allowed

### F-014 Undo (UC-14, BR-24)
- Routes: S-04 `#nut-hoan-tac`, Ctrl+Z (not in text field); A-21
- Data: SiteVersion (`undo`), last 50 kept
- Permissions: User → update own
- Acceptance:
  - [ ] AC-30: 3 edits + 3 undos → original site; 4th → button disabled / 409 `NOTHING_TO_UNDO`; with 60 edits only 50 undoable
  - [ ] Toast "Đã hoàn tác thay đổi vừa rồi"; no redo control exists

### F-015 Delete a feature (UC-15, BR-12)
- Routes: S-04 `#nut-xoa-<id>`, popup `#o-xoa-chuc-nang` (`#ten-chuc-nang-xoa`, `#nut-xac-nhan-xoa`, `#nut-huy-xoa`); A-22
- Data: SiteVersion (`feature_delete`), features.json, features/<id>.md, create_ui Message (system_event)
- Permissions: User → delete in own project
- Acceptance:
  - [ ] AC-31: delete "Đặt món" on sample site → `#xem-phan-dat-mon` gone, `#xem-phan-menu` `data-feature="menu"`, features.json 2 entries numbered 1–2, `features/dat-mon.md` deleted, `check_site` passes, chip "🗑 Đã xoá chức năng Đặt món" posted
  - [ ] AC-32: "Thôi, giữ lại" → no change
  - [ ] Undo restores the deleted feature

### F-016 Part library (UC-16, BR-17, BR-19)
- Routes: S-04 `#kho-phan` (tabs Có sẵn / Của tôi), `#nut-tao-phan-ai`, `#o-tao-phan-ai`, `.nut-tai-phan`, `#nut-them-phan-tu-file`; A-19 `op=insert_part`, A-24…A-28
- Data: BuiltinPart (8 files in `parts/builtin/`), CustomPart, SiteVersion (`part_insert`)
- Permissions: User → read builtin; CRUD custom parts of own project only
- Acceptance:
  - [ ] AC-33: drop "Thẻ món" inside `xem-luoi-mon` (feature `menu`) → fresh ids, `data-feature="menu"`; top level → `chung`
  - [ ] AC-34: export part P from project 1, import into project 2 → CustomPart `imported` in project 2 using only project 2 variables; random zip → `NOT_A_PART`, toast "File này không phải phần của webNOcode"
  - [ ] AC-46 (part): project A's custom parts never returned by A-25 for project B
  - [ ] AI-created part saved as `ai_created` with AI name, appears in Của tôi; toast "AI đang tạo phần mới, xong sẽ lưu vào Của tôi"
  - [ ] Part zip = `part.html`, `part.css`, `part.json` `{format:"webnocode-part", version:1, name, icon}`

### F-017 Download the interface (UC-17)
- Routes: S-04 `#nut-tai-ve`, popup `#o-tai-ve`, `#nut-tai-zip`, `#nut-mang-sang-trien-khai`; A-23, A-31
- Data: current SiteVersion, BusinessFile(kind=ui_zip)
- Permissions: User → read/export own
- Acceptance:
  - [ ] AC-35: `giao-dien-<slug>.zip` contains index.html, base.css, hanh-vi.js, features.json, features/*.md, assets/ of current version; no edit-layer code
  - [ ] AC-36: "Mang sang Triển khai ý tưởng" → S-06 same project, zip listed in `#ds-file-giao-dien`
  - [ ] Popup text "giao-dien-<slug>.zip · <n> chức năng"

### F-018 Add files for the spec (UC-18, BR-23)
- Routes: `/du-an/:id/trien-khai` (S-06) `#o-tha-giao-dien`, `#o-tha-nghiep-vu`; A-29, A-30, A-32
- Data: BusinessFile (+ cached conversion next to file)
- Permissions: User → create/delete files in own project
- Acceptance:
  - [ ] AC-37: 30 MB xlsx → 413 naming the file; 21st business file → 409 `TOO_MANY_FILES`; .exe → 415
  - [ ] AC-47: 2-sheet xlsx → 2 cached CSV texts; 3,000-row sheet truncated to 2,000 with note
  - [ ] AC-46 (files): project A's files never returned for project B
  - [ ] Folder upload zipped client-side; new UI zip replaces previous
  - [ ] Badge "Đã đọc <n> file" counts non-removed files already sent to AI

### F-019 Spec interview agent (UC-19, BR-21, BR-22)
- Routes: S-06 `#chat-trien-khai`; A-15, A-16, A-17 (kind=spec, SSE adds `spec_ready`), A-33
- Data: Conversation(kind=spec), Message, SpecDocument, Project.status
- Permissions: User → own project; agent read-only on `ui/` and `files/` of this project
- Acceptance:
  - [ ] AC-38: `write_spec` → SpecDocument `ideas_<slug>.md`, status `spec_ready`; download returns exactly that content
  - [ ] AC-39: 6 saved messages → reopen shows 6; next turn includes full history
  - [ ] AC-48: remove business file mid-chat → chip "Đã bỏ <tên file>"; file not sent on later turns
  - [ ] AC-51: system prompt starts with exact bytes of `prompts/grill-ideas.md` + addendum; tools only `list_files`, `read_file`, `write_spec`, `set_project_name` (+ web search per U-2)
  - [ ] AC-06/AC-07/AC-19 behaviours also hold on S-06
  - [ ] Agent `read_file("../../other-project/…")` rejected

### F-020 Rename project (UC-20, BR-08)
- Routes: S-03 `#nut-doi-ten-du-an`, popup `#o-doi-ten-du-an`; A-12
- Data: Project.name, slug
- Permissions: User → update own
- Acceptance:
  - [ ] AC-41: "  Tiệm Bánh Mì Cô Ba  " → "Tiệm Bánh Mì Cô Ba", slug `tiem-banh-mi-co-ba`; empty → 400
  - [ ] `#ten-du-an` on S-04 shows new name

### F-021 Delete project (UC-21, BR-09)
- Routes: S-03 `#nut-xoa-du-an`, popup `#o-xoa-du-an`, `#nut-xac-nhan-xoa-du-an`; A-13
- Data: Project + all child rows + FileStore prefix
- Permissions: User → delete own
- Acceptance:
  - [ ] AC-42: confirm → rows and stored files gone, card disappears, toast "Đã xoá dự án"; cancel → nothing changes

### F-022 Add a frame (UC-22, BR-10)
- Routes: `/khung/them` (S-05); A-04, A-05, A-06
- Data: Frame (+ extracted folder in FileStore)
- Permissions: Owner → create (User = Owner in v1; `can()` keeps the distinction)
- Acceptance:
  - [ ] AC-43: BH-01 + deleted BH-02 → new Bán hàng frame = BH-03
  - [ ] AC-44: no index.html → "File khung phải có index.html"; entry `../evil` → rejected; 21 MB → "File khung tối đa 20 MB"
  - [ ] Missing field → inline error on that field; success toast "Đã thêm khung <code> vào kho"

### F-023 Delete a frame (UC-23)
- Routes: S-05 `#nut-xoa-khung-<code>`; A-07
- Data: Frame.deleted_at
- Permissions: Owner → delete
- Acceptance:
  - [ ] AC-45: project P drawn from BH-01, delete BH-01 → gone from S-03/S-05, P's site unchanged
  - [ ] Code never reused (covered by AC-43)

### Cross-cutting
- [ ] AC-40 seeding: empty DB → 5 FrameGroups, AppSettings status `none`, 8 builtin parts, both prompt files present, 0 frames
- [ ] AC-49 autosave: after any edit/rename/message, reload shows same state; `updated_at` increased
- [ ] AC-46: conversations of project A never returned under project B

## Data model
- app_settings: id=1, api_key (ciphertext), api_key_last4, api_key_status enum(none|valid|invalid), api_key_checked_at, ai_model default `claude-sonnet-5-5`
- frame_groups: code_prefix, slug PK, name_vi, skill_frame_id; seeded 5 rows (spec §4)
- frames: id, group_slug FK, code unique `^(BH|QL|CN|DL|LP)-\d{2,}$`, name(1–60), description(1–160), folder_path, created_at, deleted_at
- projects: id, owner_id nullable, name(1–80), slug, frame_id FK nullable, frame_code_snapshot, logo_path, palette jsonb, status enum(draft|interviewing_ui|drawn|spec_interview|spec_ready), last_screen enum, current_site_version_id FK nullable, created_at, updated_at
- conversations: id, project_id FK, kind enum(create_ui|spec); unique(project_id, kind)
- messages: id, conversation_id FK, role enum(user|assistant|system_event), content jsonb, seq int, created_at; unique(conversation_id, seq)
- site_versions: id, project_id FK, seq int, manifest jsonb (path → blob hash), cause enum(ai_draw|ai_edit_block|ai_edit_global|manual_edit|part_insert|feature_delete|undo), created_at; unique(project_id, seq); keep last 50
- blobs (FileStore, not a table): content-addressed by sha256, shared across versions of one project
- custom_parts: id, project_id FK, name(1–40), icon, html, css, origin enum(ai_created|imported), created_at
- business_files: id, project_id FK, file_name, mime, size_bytes (≤25 MB), path, kind enum(ui_zip|ui_folder|business), created_at, removed_at
- spec_documents: id, project_id FK, file_name, content text, created_at
- All project children: ON DELETE CASCADE; ids UUIDv7; timestamps UTC

## Roles
- User: everything in v1 on own projects; key management
- Owner: same person in v1; frame catalogue (F-022, F-023). Enforced only through `can()` so multi-user can be added later

## Assumptions
- Runtime: spec §16 said "Hono on local Node + local disk"; changed to Hono on Workers run locally by `wrangler dev` (bound 127.0.0.1) so v1 code deploys to Cloudflare unchanged (spec §15, owner leans Cloudflare). Reason stated per spec §0.10.
- `DATA_DIR`: maps to `wrangler dev --persist-to ./data` (local R2 + state). DB stays in Docker Postgres.
- Encryption key: spec's `DATA_DIR/secret.key` (mode 600) becomes a Worker secret `APP_ENCRYPTION_KEY` in `.dev.vars`, generated by a setup script on first start; Workers have no filesystem.
- Zip-bomb guard: spec's 200 MB uncompressed limit exceeds Worker memory (128 MB). Unzip must stream entry-by-entry to R2 and abort at 200 MB total / 2,000 entries; if streaming proves infeasible, lower the cap to 100 MB and record it.
- docx → markdown: verify a converter runs on workerd with `nodejs_compat` before building F-018; fallback = extract plain text from `word/document.xml` with fflate + XML parser.
- Agent turns (up to 40 tool calls) run inside one streaming request; mostly I/O wait so Worker CPU limits are not expected to bite. Raise `limits.cpu_ms` if needed.
- AI SDK custom SSE: backend maps `streamText` events to the spec's SSE event names; frontend does not use AI SDK UI hooks.
- Prompt files: shipped verbatim from mockup zip `du-an/prompts/grill-ideas-fe.md` and `du-an/prompts/grill-ideas.md`.
- Spec unresolved items U-1…U-4 keep the spec's defaults (U-1 list-models call, U-2 Anthropic web search tool, U-3 `claude-sonnet-5-5`, U-4 external URLs allowed).
- No module for `realtime`: AI streaming is one-way SSE per request, covered by `ai-api`.
- `heavy-compute` not picked: largest jobs are ≤25 MB file conversions and ≤20 MB zips.

## Proposed (needs approval)
None

## Needs team
None
