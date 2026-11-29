# webNOcode

## 0. Instructions for the implementing agents
- Build only what is in "First version" scope (section 14).
- Read "Future direction" (section 15) before choosing architecture and stack: do not build those features, but do not make choices that block them.
- Backend order: data model → state transitions → business rules → audit/version history → AI agent runtime (section 6, UC-07/UC-19) → API → tests.
- Frontend: the HTML mockup at `./index.html` (with `./base.css`, `./hanh-vi.js`, `./features.json`, `./features/*.md`) is the source for screens, fields and navigation. Element references in this spec use the mockup's `data-id` values, written `#<data-id>`. Wire it to the API per section 9; do not add screens it lacks except those marked "no mockup yet"; remove elements listed as "Not doing". Mockup demo content (Cà phê Gió Biển, sample chat bubbles, the 10 sample frame cards, sample files) is placeholder data and must be rendered from real data.
- Every acceptance criterion (AC-xx) becomes at least one automated test; name tests by their AC ID.
- Do not invent rules not written here. If something is ambiguous, follow the default in "Unresolved items". Ask the user in chat only when a choice would be costly to reverse and is not covered here.
- Technical choices listed under "Technical assumptions" may be changed only with a stated reason.
- Two of the owner's skills are embedded in this product as AI instructions: `grill-ideas-fe` (creates a static frontend by interview) and `grill-ideas` (turns an idea + HTML into a spec). Their full SKILL.md texts are shipped at `prompts/grill-ideas-fe.md` and `prompts/grill-ideas.md` and must be used verbatim as the core of the system prompt, plus the app-specific addenda defined in BR-14 and BR-21. Never paraphrase or shorten them.

## 1. Summary
webNOcode is a web app that lets people with no IT knowledge (coffee-shop owners, small-shop owners, anyone) turn an idea into a working website frontend and then into a build-ready spec, by talking to an AI. Step 1 ("Tạo giao diện"): the user picks (or lets AI pick) a business-domain frame, optionally uploads a logo, and chats with an AI that follows the `grill-ideas-fe` method; the AI draws a static HTML/CSS site. The user then tests it (Thử mode), edits it by drag-and-drop, direct edits and AI-assisted edits on selected blocks (Sửa mode), adds reusable parts, and downloads it as a .zip. Step 2 ("Triển khai ý tưởng"): the user brings that frontend plus business files (Excel, Word, photos of paper forms…) and chats with an AI that follows the `grill-ideas` method, producing a downloadable spec `.md`. The first version runs on the owner's own computer for the owner alone; the AI is paid for with the user's own Claude API key. The product is intended to become free and open to everyone later.

## 2. Glossary
| Domain term (user's word) | Meaning | Code name |
|---|---|---|
| Key AI | the user's own Anthropic (Claude) API key | `ApiKey` |
| Dự án | one website being built: its chats, generated site files, parts, business files, spec | `Project` |
| Khung mẫu / khung | a pre-made frame (HTML template folder) in a group, used as the base for drawing | `Frame` |
| Nhóm (khung) | frame group: Bán hàng, Quản lý, Cá nhân, Đặt lịch, Landing page | `FrameGroup` |
| Mã khung | frame code like `BH-01` | `Frame.code` |
| Kho khung mẫu | the frame catalogue screen | `FrameCatalogue` |
| Logo | image the user uploads; the site's colours are taken from it | `Project.logo` |
| Giao diện | the generated static site folder (index.html, base.css, hanh-vi.js, assets/, features.json, features/*.md) | `Site` / `SiteVersion` |
| Chức năng | one feature of the user's site, listed in its `features.json` | `Feature` |
| Nút chức năng / mục lục | numbered feature buttons in the left sidebar of Bàn làm việc | feature index |
| Làm nổi bật | highlight all blocks of one feature, dim others | `highlight` |
| Bàn làm việc | the workspace with preview, Thử/Sửa, sidebar | `Workspace` |
| Chế độ Thử | run the site like a real website | `mode=test` |
| Chế độ Sửa | edit the site | `mode=edit` |
| Khối / phần | a block of the site carrying a `data-id` | `Block` |
| Bôi đen | select one or more blocks in Sửa mode to ask AI to edit only them | `Selection` |
| Thanh sửa nhỏ | small toolbar on a selected block: Sửa chữ, Đổi màu, Nhân đôi, Xóa | block toolbar |
| Kho phần / Thêm phần | panel of parts to drag into the site; tabs "Có sẵn" and "Của tôi" | `PartLibrary` |
| Phần có sẵn | built-in parts: Chữ, Ảnh, Nút, Thẻ món, Bảng giá, Ô điền, Bản đồ, Cảm nhận khách | `BuiltinPart` |
| Phần của tôi | a part the user created with AI or imported | `CustomPart` |
| Hoàn tác | undo the last edit | `undo` |
| Tải về | download the site as .zip | export |
| Triển khai ý tưởng | step 2: spec interview | `SpecSession` |
| File nghiệp vụ | business files the user drops in (xlsx, docx, images, pdf…) | `BusinessFile` |
| Đặc tả | the generated spec markdown | `SpecDocument` |
| Triển khai (trong chat) | the user's approval in the grill-ideas-fe chat to start drawing (mockup button "Đồng ý, tạo đi") | `approve_draw` |

## 3. Actors and permissions
Single actor in the first version: **User** (the owner, on his own computer; no login). A second role **Owner** (catalogue manager) is the same person in v1; keep the distinction in code (see section 15).

| Action | User | Owner (same person in v1) |
|---|---|---|
| Save / replace / remove API key | allow | allow |
| Create, open, rename, delete project | allow (own) | allow |
| Chat to create interface, edit, test, download | allow (own) | allow |
| Create / import / download custom parts | allow (own project) | allow |
| Spec session (Triển khai ý tưởng), download spec | allow (own) | allow |
| Upload / delete frames (Thêm khung mẫu) | deny in future multi-user mode; allow in v1 | allow |

In v1 every action is allowed (single local user). Implement authorization checks through one function `can(actor, action, resource)` that returns allow for everything in v1, so multi-user can be added without touching call sites.

## 4. Data model
All ids are UUIDv7 strings unless stated. Timestamps are UTC ISO-8601. "Files" live on local disk under a data root (`DATA_DIR`, default `./data`); the database stores paths relative to `DATA_DIR`.

### AppSettings (singleton row)
- `id` int = 1
- `api_key` text, nullable, stored encrypted (see BR-02)
- `api_key_last4` text, nullable (for display)
- `api_key_status` enum `none | valid | invalid`, default `none`
- `api_key_checked_at` timestamp, nullable
- `ai_model` text, default per section 16

### FrameGroup (fixed seed, not editable in v1)
| code_prefix | slug | name_vi | skill_frame_id (grill-ideas-fe Phụ lục A) |
|---|---|---|---|
| BH | ban-hang | Bán hàng | ban-hang |
| QL | quan-ly | Quản lý | quan-ly |
| CN | ca-nhan | Cá nhân | gioi-thieu |
| DL | dat-lich | Đặt lịch | dat-lich |
| LP | landing | Landing page | gioi-thieu |

### Frame
- `id`, `group_slug` (FK FrameGroup.slug, required)
- `code` text, unique, format `^(BH|QL|CN|DL|LP)-\d{2,}$`, generated (BR-10)
- `name` text, required, 1–60 chars
- `description` text, required, 1–160 chars
- `folder_path` text, required (extracted frame folder, contains `index.html`)
- `created_at`
- Deletion: soft delete (`deleted_at`); deleted frames disappear from the catalogue; projects already using them keep their copied site files.

### Project
- `id`, `name` text required 1–80 chars (default per BR-08), `slug` text (derived from name, for file names)
- `frame_id` FK Frame, nullable (null = AI chooses); `frame_code_snapshot` text nullable
- `logo_path` text nullable
- `palette` json nullable (`{primary, secondary, ...}` extracted by AI, written into the site's `:root`)
- `status` enum (section 5)
- `last_screen` enum `tao-giao-dien | ban-lam-viec | trien-khai`, default `tao-giao-dien`
- `current_site_version_id` FK SiteVersion nullable
- `created_at`, `updated_at` (bumped on any change in the project)
- Deletion: hard delete of the row and its whole folder after confirmation (BR-09). No money is involved, so no audit retention.
- Relationships: 1-n Conversation, 1-n SiteVersion, 1-n CustomPart, 1-n BusinessFile, 1-n SpecDocument.

### Conversation
- `id`, `project_id` FK, `kind` enum `create_ui | spec`, unique (`project_id`, `kind`)
- Messages are stored in **Message**: `id`, `conversation_id`, `role` enum `user | assistant | system_event`, `content` json (text + attachments refs + tool-call summaries), `created_at`, `seq` int (monotonic per conversation).
- `system_event` messages render as the green system chips in the mockup (e.g. "✅ Đã thêm chức năng: …").

### SiteVersion (the generated site; one row per saved state, used for undo)
- `id`, `project_id` FK, `seq` int (monotonic per project), `folder_path` (full copy or content-addressed store, section 16), `cause` enum `ai_draw | ai_edit_block | ai_edit_global | manual_edit | part_insert | feature_delete | undo`, `created_at`
- The site folder always follows grill-ideas-fe Phụ lục B: `index.html`, `base.css`, `hanh-vi.js`, `assets/`, `features.json`, `features/<id>.md`.

### Feature (derived, not a table)
Read from the current SiteVersion's `features.json` (`id`, `ten`, `thu_tu`, `trang_thai ∈ {chua-lam, dang-lam, xong}`). The sidebar lists features with `trang_thai = xong`, ordered by `thu_tu`.

### BuiltinPart (shipped with the app, read-only)
8 parts: `chu` (Chữ), `anh` (Ảnh), `nut` (Nút), `the-mon` (Thẻ món), `bang-gia` (Bảng giá), `o-dien` (Ô điền), `ban-do` (Bản đồ), `cam-nhan` (Cảm nhận khách). Each is an HTML snippet using only the shared classes and `var(--...)` colours from `base.css`, with `data-id` placeholders.

### CustomPart
- `id`, `project_id` FK, `name` text required 1–40 chars, `icon` text (one emoji, default 🧩)
- `html` text (snippet), `css` text (may be empty; only `var(--...)` colours allowed)
- `origin` enum `ai_created | imported`, `created_at`
- Deletion: hard delete (v1 has no delete UI; deleted with the project).

### BusinessFile
- `id`, `project_id` FK, `file_name`, `mime`, `size_bytes` (max 25 MB each), `path`, `kind` enum `ui_zip | ui_folder | business`, `created_at`, `removed_at` nullable (the ✕ in the file list sets `removed_at`; removed files are no longer sent to AI).

### SpecDocument
- `id`, `project_id` FK, `file_name` (BR-22), `content` text (markdown), `created_at`. Each new spec from the AI creates a new row; the newest is the one offered for download.

## 5. States
### Project.status
States: `draft` → `interviewing_ui` → `drawn` ; any of them ↔ `spec_interview`; `spec_ready`.
| From | To | Trigger | Precondition |
|---|---|---|---|
| (none) | draft | first save action on a new project (UC-05 step 1) | — |
| draft | interviewing_ui | first user message in create_ui conversation | — |
| interviewing_ui | drawn | AI finishes drawing after approval (UC-07) | site passes BR-15 checks |
| drawn | drawn | any edit / redraw | — |
| draft, interviewing_ui, drawn | spec_interview | first user message in spec conversation or first file added in Triển khai | — |
| spec_interview | spec_ready | AI emits a spec (UC-19) | — |
| spec_ready | spec_interview | user continues chatting after a spec | — |
| spec_interview, spec_ready | drawn | user returns to Bàn làm việc of a project that has a site | site exists |
Any transition not listed is forbidden. Status is informational (drives the project card subtitle and `last_screen` default); it never blocks the user from any screen.

### AppSettings.api_key_status
`none` → `valid` | `invalid` on save (BR-02); `valid` → `invalid` when an AI call returns an authentication error (BR-04); `valid|invalid` → `none` on removal.

## 6. Use cases

### UC-01 Save AI key
- Actor: User. Operating context: computer browser, types/pastes. Screens: S-01 (`#o-key-ai`).
- Main flow: 1. User pastes key into `#o-nhap-key` (masked input). 2. Clicks `#nut-luu-key`. 3. Server validates (BR-02). 4. On success `#trang-thai-key` shows "Đã có key ••••<last4>" and a toast "Đã lưu key, bạn bắt đầu được rồi"; the input is cleared.
- Exceptions: E1 empty input → inline message "Bạn chưa dán key". E2 key rejected by provider → status "Key không dùng được", nothing saved over a previously valid key. E3 provider unreachable → toast "Không kiểm tra được key, kiểm tra mạng rồi thử lại", nothing saved.
- Related rules: BR-01, BR-02, BR-03.

### UC-02 Enter Create website without a key
- Screens: S-01, S-02, popup `#o-chua-co-key`.
- Main flow: User clicks `#nut-create-website` → navigates to S-02 regardless of key. If `api_key_status ≠ valid`, the popup `#o-chua-co-key` opens on top of S-02. `#nut-ve-nhap-key` goes back to S-01 and focuses `#o-nhap-key`; `#nut-dong-chua-co-key` just closes it.
- Related: BR-03.

### UC-03 Choose a direction
- Screen S-02. `#the-tao-giao-dien` → S-03 with a new unsaved project context (UC-05). `#the-trien-khai-y-tuong` → S-06 with a new unsaved project context (UC-18). Both are always clickable. `#nut-quay-lai-bat-dau` → S-01.

### UC-04 Browse frames
- Screen S-03 (`#kho-khung`). Group buttons `#hang-nhom` filter cards to one group (default Bán hàng). Cards `#luoi-khung` are rendered from Frame rows of that group (thumbnail = live scaled render of the frame's `index.html`, code, name, description). Empty group shows "Nhóm này chưa có khung · AI sẽ tự dựng khung giúp bạn".
- Selecting a card marks it (green border) and the chip row shows "Đang dùng khung <code>" (`.chip-khung`); with no selection the chip "Chưa chọn khung · AI sẽ chọn giúp" (`#chip-chua-chon`) shows. Clicking the selected card again deselects it.
- The selection is stored on the current project (creating it if needed, UC-05). After the project is `drawn`, frame cards are disabled for that project (BR-11).

### UC-05 Start a new project (create UI)
- Screen S-03 reached from S-02. The project is created lazily (status `draft`) on the first of: selecting a frame, uploading a logo, sending a chat message. Default name per BR-08. Before that nothing is saved.

### UC-06 Upload logo
- Screen S-03 `#o-logo` (click or drag-drop, `#chon-file-logo`). Accept png, jpg, jpeg, webp, svg; max 5 MB.
- Result: stored as `assets/logo.<ext>` for the project; the logo box shows a thumbnail; the logo is attached to the next AI turn (as an image) so the AI takes colours from it (grill-ideas-fe rule).
- Exceptions: wrong type or too big → toast "Logo cần là ảnh, tối đa 5 MB". Replacing an existing logo overwrites it and, if the site is drawn, the AI is not re-run automatically.

### UC-07 Chat with AI to create the interface (grill-ideas-fe)
- Actor: User. Screens: S-03 `#khung-chat-tao` (before drawing), then `#chat-noi` + `#bong-chat` on S-04 (after drawing).
- Preconditions: key valid (else BR-04 popup on send).
- Main flow:
  1. User types in `#o-nhap-chat-tao`, sends with `#nut-gui-chat-tao` or Enter.
  2. Server runs the AI agent turn (BR-14) with the conversation history, the chosen frame (or none), the logo, and the tools of BR-16. Assistant text streams into `#dong-chat-tao`.
  3. When the AI updates `features.json`, the app posts a `system_event` chip ("✅ Đã thêm chức năng: 1. … · 2. …") and adds sidebar buttons for features that reached `xong` (UC-09).
  4. When the AI asks for approval to draw (skill's "Duyệt trước khi vẽ"), the app shows the two buttons `#nut-dong-y-tao` ("Đồng ý, tạo đi") and `#nut-chua-tao` ("Khoan, mình muốn thêm"). "Đồng ý" sends the user message "Triển khai". "Khoan" just focuses the input (toast "Bạn cứ kể thêm, AI sẽ hỏi tiếp"). The user can also type the approval in words.
  5. AI draws the site with file tools; progress chip "AI đang vẽ…". On finish the app runs BR-15 checks, saves SiteVersion (`ai_draw`), sets status `drawn`, and navigates to S-04 in Thử mode (UC-10) with the chat collapsed into `#bong-chat`.
  6. After drawing, the same conversation continues in `#chat-noi`; requests there are whole-site changes (BR-17): adding features, restyling, etc. Each AI change saves a SiteVersion (`ai_edit_global`).
- Exceptions: E1 auth error → BR-04. E2 rate limit / overloaded → chip "AI đang bận, thử lại sau ít phút" + "Thử lại" button resending the same turn. E3 network drop mid-stream → partial assistant text is kept, marked "(bị ngắt)", with "Thử lại". E4 drawn site fails BR-15 checks → the agent is given the errors and must fix them (max 3 fix rounds); if still failing, the site is saved anyway and a chip "Có vài chỗ chưa chuẩn, bạn cứ nhắn AI sửa" is shown.
- Related: BR-11, BR-13–BR-17.

### UC-08 Open an existing project
- Screen S-03 `#khu-lam-tiep`: cards for all projects ordered by `updated_at` desc (thumbnail = scaled render of current site, or the frame/blank placeholder if not drawn; name; "Khung <code> · <n> chức năng · sửa lần cuối <relative time>"). Section hidden when there are no projects.
- Clicking a card opens the project at its `last_screen` (S-03 with its chat, S-04, or S-06), exactly as it was left (chat history, mode=test, files, highlight off).

### UC-09 Feature index (mục lục) and highlight
- Screen S-04 `#muc-luc`. One button per feature with `trang_thai = xong`: number + name. Clicking highlights blocks whose `data-feature` contains that id (outline) and dims all other `[data-feature]` blocks; clicking the same button again or `#nut-bo-noi-bat` clears it. Works in both modes. Blocks with `data-feature="chung"` are dimmed when any feature is highlighted.

### UC-10 Test mode (Thử)
- Screen S-04, toggle `#cong-tac-che-do` → Thử. The preview runs the site's own `hanh-vi.js` exactly like the downloaded site (buttons, popups, page switches, toasts). Device toggle `#cong-tac-thiet-bi`: 💻 full width (max 1000px), 📱 380px width. Default after drawing: Thử + 💻.

### UC-11 Edit mode (Sửa) – select and toolbar
- Toggle to ✎ Sửa. Site's own click behaviours are disabled; hovering a block shows a dashed outline; clicking selects it (single); Shift+click or drag a selection rectangle adds blocks (multi-select = "bôi đen").
- With exactly one selected block, the toolbar `#thanh-sua-nho` appears on it: Sửa chữ (inline text editing of text nodes, commit on blur/Enter), Đổi màu (picker listing the site's palette variables plus "Màu khác"; BR-18), Nhân đôi (clone with new data-ids, BR-19), Xóa (removes the block; no confirmation, undoable).
- Each committed change saves a SiteVersion (`manual_edit`).

### UC-12 AI edits a selected block (local fix)
- With ≥1 selected block, the floating box `#o-ai-canh` appears next to the selection showing "Đang chọn: <label>" (label = first block's visible heading or data-id, plus count). User types a request in `#o-nhap-ai-canh`, clicks `#nut-gui-ai-canh`.
- AI receives only the selected blocks' HTML, the site's `:root` variables and class list, and the request (BR-17); it returns replacements for exactly those blocks (and optional CSS appended to `base.css`). Toast "AI đang sửa đúng phần bạn đã chọn…". Saved as `ai_edit_block`.
- Exceptions: AI output that changes blocks outside the selection is rejected and retried once; then toast "AI chưa sửa được, bạn thử nói cách khác nhé".

### UC-13 Drag and drop blocks anywhere
- In Sửa mode, any block can be dragged (cursor grab) and dropped at any position in the page structure: before/after any block or inside any container block; an insertion line shows the target. The moved block keeps its `data-id` and `data-feature`. Saved as `manual_edit`. Layout of the target container is respected (no absolute pixel positioning, BR-20).

### UC-14 Undo
- `#nut-hoan-tac` (visible in Sửa mode; also Ctrl+Z when focus is not in a text field) restores the previous SiteVersion of the project; repeated undo walks back up to 50 versions. Undo itself is saved as a new SiteVersion (`undo`) pointing at the restored content, so redo is not offered in v1. Toast "Đã hoàn tác thay đổi vừa rồi"; when nothing to undo, the button is disabled.

### UC-15 Delete a feature
- Each sidebar item has `#nut-xoa-<id>` (✕, visible on hover; always visible on touch). Click → popup `#o-xoa-chuc-nang` with the feature name in `#ten-chuc-nang-xoa`. "Thôi, giữ lại" closes. "Xoá chức năng" applies BR-12, saves SiteVersion (`feature_delete`), removes the sidebar button, posts a system chip "🗑 Đã xoá chức năng <tên>" into the create_ui conversation (so the AI knows). Undoable via UC-14.

### UC-16 Part library (Thêm phần)
- `#nut-them-phan` (Sửa mode) opens `#kho-phan`; `#nut-dong-kho-phan` closes it. Tabs: Có sẵn / Của tôi.
- Có sẵn: drag a built-in part into the preview (drop rules as UC-13). On drop the snippet gets fresh data-ids and `data-feature` per BR-19. Saved as `part_insert`.
- Của tôi: lists this project's CustomParts; drag to insert the same way.
- Tạo phần mới cùng AI: `#nut-tao-phan-ai` toggles `#o-tao-phan-ai`; user describes the part in `#o-mo-ta-phan`, clicks `#nut-gui-tao-phan`; AI returns a snippet using the site's classes/variables (BR-17); it is saved as CustomPart (`ai_created`, name = AI-proposed short name) and appears in Của tôi; toast "AI đang tạo phần mới, xong sẽ lưu vào Của tôi".
- Tải phần về: ⬇ on a custom part (`.nut-tai-phan`) downloads `<part-slug>.zip` containing `part.html`, `part.css`, `part.json` (`{format:"webnocode-part", version:1, name, icon}`).
- Thêm phần từ dự án khác: `#nut-them-phan-tu-file` accepts such a .zip; validates format; AI adapts the snippet to the current site's palette variables and classes (BR-17); saved as CustomPart (`imported`) in Của tôi. Invalid file → toast "File này không phải phần của webNOcode".

### UC-17 Download the interface
- `#nut-tai-ve` opens `#o-tai-ve` showing "giao-dien-<project-slug>.zip · <n> chức năng". `#nut-tai-zip` downloads the current SiteVersion folder as that zip. `#nut-mang-sang-trien-khai` navigates to S-06 for the same project with the current site auto-attached as the UI file (`kind = ui_zip`, listed in `#ds-file-giao-dien`).

### UC-18 Add files for the spec (Triển khai ý tưởng)
- Screen S-06. Entry from S-02 (new project context; project created lazily on first file or message, default name from the first zip name or BR-08) or from UC-17 (same project).
- `#o-tha-giao-dien` accepts one .zip (`#chon-file-zip`) or a folder (`#chon-folder-giao-dien`, zipped client-side); replacing the UI file swaps the previous one. `#o-tha-nghiep-vu` accepts multiple files of any of: xlsx, xls, csv, docx, pdf, png, jpg, jpeg, webp, txt, md (max 25 MB each, max 20 business files per project). Each listed file has ✕ (sets `removed_at`). Header badge "Đã đọc <n> file" = count of non-removed files already sent to the AI.
- Exceptions: unsupported type or too big → toast naming the file and the limit.

### UC-19 Spec interview (grill-ideas)
- Screen S-06 `#chat-trien-khai`. Preconditions: key valid (BR-04).
- Main flow: 1. User sends a message (`#o-nhap-trien-khai`, `#nut-gui-trien-khai`); on the first turn the app also sends an opening system event listing the attached files. 2. Server runs the agent turn with the `grill-ideas` instructions (BR-21), the UI files (readable via tools) and the business files (BR-23). 3. Assistant text streams in; the conversation is saved per project and resumes next time (UC-08). 4. When the AI writes the spec (tool `write_spec`), a SpecDocument is saved, status → `spec_ready`, and a download card "📄 <file_name> · Tải về" appears in the chat. Clicking downloads the markdown file.
- Exceptions: as UC-07 E1–E3. Adding or removing files mid-conversation posts a system chip ("📎 Đã thêm …" / "Đã bỏ …") so the AI sees the change on the next turn.

### UC-20 Rename project
- `#nut-doi-ten-du-an` (✎ on a card) opens `#o-doi-ten-du-an` with the current name in `#o-nhap-ten-du-an`; `#nut-luu-ten-du-an` saves (BR-08 validation). The workspace header `#ten-du-an` shows the new name.

### UC-21 Delete project
- `#nut-xoa-du-an` (🗑) opens `#o-xoa-du-an` naming the project. "Thôi, giữ lại" closes; "Xoá dự án" applies BR-09; the card disappears; toast "Đã xoá dự án".

### UC-22 Add a frame to the catalogue
- Actor: Owner. Screen S-05 (`#trang-them-khung`), reached by `#nut-mo-them-khung`; `#nut-quay-lai-kho-khung` returns to S-03.
- Main flow: choose group (`#chon-nhom-khung`), name (`#o-ten-khung`), short description (`#o-mo-ta-khung`), .zip (`#chon-file-khung`); `#ma-khung-moi` previews the next code for the chosen group (BR-10); `#nut-luu-khung` validates (BR-10) and saves; toast "Đã thêm khung <code> vào kho"; the list `#ds-khung-co-san` updates.
- Exceptions: missing field → inline error on that field; zip without `index.html` at root or in a single top folder → "File khung phải có index.html"; zip > 20 MB → "File khung tối đa 20 MB".

### UC-23 Delete a frame
- ✕ on a row in `#ds-khung-co-san` → soft-deletes the frame (no confirmation; toast "Đã xoá khung <code> khỏi kho"). Projects already using it are unaffected (they hold copies). Codes are never reused.

## 7. Business rules

### BR-01 One provider in v1
- Only Anthropic (Claude) keys are supported. All AI calls go through one `AiProvider` interface with a single implementation `AnthropicProvider`.
- Applies to: UC-01, UC-07, UC-12, UC-16, UC-19.
- Example: a key starting `sk-proj-` (OpenAI) fails validation (BR-02) with "Key không dùng được".

### BR-02 Key validation and storage
- On save, call the provider with the key using the cheapest authenticated request (section 17 U-1). 2xx → store encrypted, `status=valid`, `last4` = last 4 chars. 401/403 → `status=invalid`, do not overwrite a previously valid stored key. Network/5xx → do not change anything.
- The full key is never sent back to the browser; responses expose only `status` and `last4`.
- Applies to: UC-01. Example: saving "sk-ant-abc…wxyz" valid → card shows "Đã có key ••••wxyz".

### BR-03 No key does not block navigation
- Every screen is reachable without a valid key. Only AI actions require it.
- Applies to: UC-02, UC-04, UC-08, UC-17, UC-22.

### BR-04 AI action without a usable key
- If `status ≠ valid` when the user triggers an AI action, or an AI call returns an authentication/permission error (status set to `invalid`), the action is not run (or is aborted), the user's typed text is kept in the input, and popup `#o-chua-co-key` opens (it is reusable on S-03, S-04, S-06).
- Applies to: UC-07, UC-12, UC-16, UC-19.

### BR-05 Autosave
- Every change (message sent, AI result, edit, part, file, rename, frame selection) is persisted immediately; there is no Save button. `Project.updated_at` is bumped.

### BR-06 Project isolation
- Conversations, site versions, custom parts, business files and specs belong to exactly one project and are never visible from another project. Cross-project reuse only happens through part download/import (UC-16).

### BR-07 Ordering
- Project cards are ordered by `updated_at` desc. Frames in a group by `code` asc.

### BR-08 Project name
- 1–80 chars after trimming; duplicates allowed. Default name: if the AI has learned the business name (the create_ui agent calls tool `set_project_name`), use it; else "Dự án <dd/mm/yyyy HH:mm>". `slug` = lowercase, Vietnamese diacritics removed, non-alphanumerics → "-", collapsed, trimmed, max 50 chars; empty slug → "du-an".
- Example: "Cà phê Gió Biển" → slug `ca-phe-gio-bien`; zip name `giao-dien-ca-phe-gio-bien.zip`.

### BR-09 Project delete is permanent
- Only after explicit confirmation in `#o-xoa-du-an`; deletes DB rows and the project folder. Not undoable.

### BR-10 Frame code and validation
- Code = group prefix + "-" + next number, 2 digits minimum, = (max number ever used in that group, including soft-deleted) + 1.
- Upload must be a .zip ≤ 20 MB containing `index.html` at root or inside exactly one top-level folder; it is extracted into the frames store. Zip entries with absolute paths or `..` are rejected.
- Example: group Bán hàng has BH-01, BH-02 (BH-02 deleted) → next is BH-03. Empty group → BH-01.

### BR-11 Frame choice is locked after drawing
- While `status ∈ {draft, interviewing_ui}`, the user may change or clear the frame. Once `drawn`, frame cards are disabled for that project and the chip shows the used code (or "AI đã chọn khung <code>" / "AI tự dựng khung").

### BR-12 Deleting a feature
- Remove from the site every element whose `data-feature` contains only that id. For elements listing several ids, remove only that id from the attribute. Remove the entry from `features.json` and delete `features/<id>.md`; renumber remaining `thu_tu` 1..n keeping order. Remove `data-action` elements whose `data-target` no longer exists.
- Example: features 1 Xem menu, 2 Đặt món, 3 Liên hệ; delete "Đặt món": `#xem-phan-dat-mon` (data-feature `dat-mon`) removed; `#xem-phan-menu` (`menu dat-mon`) kept with `data-feature="menu"`; Liên hệ becomes thu_tu 2.

### BR-13 Site format
- Every generated or edited site must satisfy grill-ideas-fe Phụ lục B: single `index.html` with `[data-page]` sections, `base.css` with `:root` colour variables, unmodified `hanh-vi.js` (the 5 actions), `features.json`, `features/<id>.md`; every meaningful block has a unique `data-id`; every `data-feature` value is `chung` or an id in `features.json`; no raw colour codes in `index.html`.

### BR-14 create_ui agent instructions
- System prompt = verbatim `prompts/grill-ideas-fe.md` + app addendum stating:
  (a) the user is on webNOcode; replies appear in a chat bubble, so keep the skill's voice and round structure;
  (b) frames: if the project has a chosen frame, it is available at `frames/<code>/` (read-only) and must be used; if not, the agent chooses from the catalogue list provided (code, group, name, description) by mapping the skill's Phụ lục A ids through FrameGroup.skill_frame_id; if the group has no frames, build from the Phụ lục A layout description; the agent records its choice via tool `set_frame`;
  (c) logo: if attached, take colours from it per the skill;
  (d) the approval word is "Triển khai"; also treat the button message "Triển khai" as approval;
  (e) output goes into the project's site folder through the file tools only; do not zip (the app zips); `scripts/check.py` is replaced by tool `check_site`;
  (f) after drawing, further requests in the same chat change the whole site (BR-17 global).
- Applies to: UC-07.

### BR-15 Site checks (`check_site`)
- Implements BR-13 as an automated checker returning a list of errors: duplicate `data-id`; `data-target` not matching any `data-id`; `data-feature` value not in `features.json` and not `chung`; raw colour (`#hex`, `rgb(`, `hsl(`) inside `index.html`; missing required files; `hanh-vi.js` differing from the shipped copy.
- Example: two elements with `data-id="nut-dat"` → error "Trùng data-id: nut-dat".

### BR-16 Agent tools (create_ui)
- Tools scoped to the project's site folder (paths outside are rejected): `list_files`, `read_file`, `write_file`, `delete_file`, `check_site`, `set_frame(code|null)`, `set_project_name(name)`, `request_draw_approval()` (renders the approval buttons, see S-03). `features.json` writes trigger UC-09 updates. Max 40 tool calls per user turn; on hitting the limit the turn ends with a chip "AI cần thêm lượt, bạn nhắn 'tiếp' nhé".

### BR-17 Local vs global AI edits
- Local (UC-12, part creation, part import): AI may only return replacement HTML for the given blocks/snippet and optional CSS rules to append to `base.css`; it must reuse existing classes and `var(--...)`; it may add new `:root` variables only for a new colour the user asked for. Output that touches other blocks is rejected (UC-12).
- Global (chat after drawing): AI may change any site file through BR-16 tools; BR-15 checks run after.

### BR-18 Colour change
- Đổi màu sets the block's colour through a CSS variable: choosing a palette variable sets an inline `style="--block-accent: var(--x)"`-style override rule in `base.css` keyed by `[data-id="<id>"]`; "Màu khác" adds a new `:root` variable `--mau-them-<n>` and uses it. No raw colour enters `index.html` (BR-13).

### BR-19 New ids and feature tags for inserted/cloned blocks
- Cloned or inserted blocks get `data-id` = original/base id + "-" + smallest free integer ≥ 2 (applied recursively to descendants). `data-feature` of an inserted part = the `data-feature` of the container it is dropped into, or `chung` at top level of a page. Clones keep the original's `data-feature`.
- Example: duplicating `xem-mon-bac-xiu` → `xem-mon-bac-xiu-2`.

### BR-20 Drag-and-drop placement
- Drops change DOM position only (parent + index). No absolute/fixed pixel positions are written, so the site stays usable in the 📱 view.

### BR-21 spec agent instructions
- System prompt = verbatim `prompts/grill-ideas.md` + app addendum: (a) the HTML mockup is available read-only at `ui/` (extracted UI zip) and business files at `files/`; (b) the spec is delivered by calling tool `write_spec(content)` instead of writing a file; (c) web research (skill Step 6) uses the provider's web search tool if enabled (section 17 U-2), otherwise record the item under "Unresolved items" with a default; (d) keep the skill's voice: casual Vietnamese, 3–5 short numbered questions per round. Tools: `list_files`, `read_file` (read-only, scoped to `ui/` and `files/`), `write_spec`, `set_project_name`.

### BR-22 Spec file name
- `ideas_<project-slug>.md` (e.g. `ideas_ca-phe-gio-bien.md`).

### BR-23 Business file handling for AI
- Images (png/jpg/jpeg/webp) are sent as image inputs; PDF as document input; xlsx/xls/csv converted to CSV text per sheet (max 2,000 rows per sheet, note truncation); docx converted to markdown text; txt/md as text. Conversion happens once on upload and is cached next to the file. Files are attached in the first turn after they are added; later turns refer to them by name and the agent re-reads them via `read_file`.

### BR-24 Undo depth
- Keep the last 50 SiteVersions per project; older ones are pruned. Undo is limited to what is kept.

## 8. Audit trail
- No money, prices, stock or debt are handled; single local user. No audit log in v1.
- History that exists for the user: SiteVersion (undo, 50 deep), full conversation history, SpecDocument history.
- Hard delete applies to Project (after confirmation), CustomPart (with project), BusinessFile (✕ sets `removed_at`; the file stays until the project is deleted). Frame uses soft delete.
- No approvals are needed in v1.

## 9. Screens
| Screen ID | HTML path#id | Actor | Device | Purpose | UC | Status |
|---|---|---|---|---|---|---|
| S-01 | index.html#trang-bat-dau | User | computer browser | start, key | UC-01, UC-02 | mockup |
| S-02 | index.html#trang-chon-huong | User | computer | choose step 1/2 | UC-03 | mockup |
| S-03 | index.html#trang-tao-giao-dien | User | computer | frames, resume projects, logo, create chat | UC-04–UC-08, UC-20, UC-21 | mockup |
| S-04 | index.html#trang-ban-lam-viec | User | computer | workspace: preview, Thử/Sửa, sidebar, parts, download | UC-07, UC-09–UC-17 | mockup |
| S-05 | index.html#trang-them-khung | Owner | computer | add/delete frames | UC-22, UC-23 | mockup |
| S-06 | index.html#trang-trien-khai | User | computer | files + spec chat | UC-18, UC-19 | mockup |

Navigation is client-side; each screen should also have a URL (`/`, `/bat-dau-tao`, `/du-an/:id/tao`, `/du-an/:id/ban-lam-viec`, `/khung/them`, `/du-an/:id/trien-khai`) so refresh keeps the place. New-project contexts use `/du-an/moi/tao` and `/du-an/moi/trien-khai` until the project is created, then replace the URL.

### S-01 Trang bắt đầu
- Data shown: `#trang-thai-key` ← AppSettings.api_key_status/last4 ("Chưa có key" | "Đã có key ••••1234" | "Key không dùng được"). `#loi-chao-bat-dau` static.
- Inputs: `#o-nhap-key` → key (masked, not echoed back).
- Actions: `#nut-luu-key` → `PUT /api/settings/api-key`. `#nut-create-website` → navigate S-02 (+ UC-02 popup). `#nut-update-website` disabled, label "Sắp ra mắt" (kept as is).
- Popup `#o-chua-co-key` (shared component used on S-02, S-03, S-04, S-06): `#nut-ve-nhap-key` → navigate S-01 and focus key input; `#nut-dong-chua-co-key` close.

### S-02 Chọn hướng
- Actions: `#the-tao-giao-dien` → S-03 new context; `#the-trien-khai-y-tuong` → S-06 new context; `#nut-quay-lai-bat-dau` → S-01. Navigation only.

### S-03 Tạo giao diện
- Data shown: groups (FrameGroup), frame cards (`GET /api/frames?group=`), chips (project.frame), project cards `#khu-lam-tiep` (`GET /api/projects`), chat history `#dong-chat-tao` (`GET /api/projects/:id/conversations/create_ui`), logo thumbnail.
- Inputs: `#chon-file-logo` → `POST /api/projects/:id/logo`; `#o-nhap-chat-tao` → message.
- Actions: frame card → `PATCH /api/projects/:id {frame_id}`; `#nut-gui-chat-tao` → `POST /api/projects/:id/conversations/create_ui/messages` (streaming); `#nut-dong-y-tao` → same endpoint with text "Triển khai"; `#nut-chua-tao` → focus input (navigation only); `#nut-mo-them-khung` → S-05; project card → open (navigation, `GET /api/projects/:id`); `#nut-doi-ten-du-an` → popup, `#nut-luu-ten-du-an` → `PATCH /api/projects/:id {name}`; `#nut-xoa-du-an` → popup, `#nut-xac-nhan-xoa-du-an` → `DELETE /api/projects/:id`; `#nut-quay-lai-chon-huong` → S-02 (always, also for drawn projects).
- `.goi-y` buttons (`#nut-dong-y-tao`, `#nut-chua-tao`) render only when the latest assistant message requests approval (agent signals it with tool `request_draw_approval`, BR-16).
- The mockup's sample chat bubbles and the single sample project card are placeholders.

### S-04 Bàn làm việc
- Data shown: `#ten-du-an` ← project.name; `#muc-luc` ← features (xong); preview `#khung-xem` ← current SiteVersion served from `GET /api/projects/:id/site/*` inside a sandboxed iframe (the mockup draws it inline; implementation must isolate it, section 16); `#luoi-phan-co-san` ← BuiltinPart; `#luoi-phan-cua-toi` ← `GET /api/projects/:id/parts`; chat `#dong-chat-noi` ← create_ui conversation; `#o-tai-ve` text ← zip name + feature count.
- Inputs: `#o-nhap-ai-canh`, `#o-mo-ta-phan`, `#o-nhap-chat-noi`, `#chon-file-phan`.
- Actions: `#nut-quay-lai-tao` → S-03 for this project (navigation); mode/device toggles → client only; `#nut-hoan-tac` → `POST /api/projects/:id/site/undo`; `#nut-them-phan`/`#nut-dong-kho-phan` → panel (client); toolbar `#nut-sua-chu`, `#nut-doi-mau`, `#nut-nhan-doi`, `#nut-xoa-phan` → `POST /api/projects/:id/site/edits` (operation payload); drag/drop and part insert → same endpoint; `#nut-gui-ai-canh` → `POST /api/projects/:id/site/ai-edit`; `#nut-tao-phan-ai`/`#nut-gui-tao-phan` → `POST /api/projects/:id/parts/ai`; `.nut-tai-phan` → `GET /api/projects/:id/parts/:partId/download`; `#nut-them-phan-tu-file` → `POST /api/projects/:id/parts/import`; `#nut-xoa-<featureId>` → popup, `#nut-xac-nhan-xoa` → `DELETE /api/projects/:id/features/:featureId`; `#nut-huy-xoa` close; `#bong-chat` toggle `#chat-noi`; `#nut-gui-chat-noi` → create_ui messages endpoint; `#nut-tai-ve` → popup; `#nut-tai-zip` → `GET /api/projects/:id/site/export.zip`; `#nut-mang-sang-trien-khai` → `POST /api/projects/:id/files/attach-site` then navigate S-06.
- Mockup items rendered from data, not static: sample site "Gió Biển", the "Nhờ AI sửa" box (`#o-ai-canh`, only when a selection exists), `.dang-chon`/`.dang-boi-den` demo states, sample custom parts, sample chat.
- The edit layer (hover outline, selection, toolbar, drag) is injected by the app into the preview iframe; it is never written into the site files.

### S-05 Thêm khung mẫu
- Data shown: `#ds-khung-co-san` ← `GET /api/frames` (all groups, code · name, group icon); `#ma-khung-moi` ← `GET /api/frames/next-code?group=`. The "… và 7 khung khác" line is placeholder: list all frames (scrollable).
- Inputs: `#chon-nhom-khung`, `#o-ten-khung`, `#o-mo-ta-khung`, `#chon-file-khung`.
- Actions: `#nut-luu-khung` → `POST /api/frames` (multipart); `#nut-xoa-khung-<code>` → `DELETE /api/frames/:id`; `#nut-quay-lai-kho-khung` → S-03.

### S-06 Triển khai ý tưởng
- Data shown: `#ds-file-giao-dien`, `#ds-file-nghiep-vu` ← `GET /api/projects/:id/files`; badge "Đã đọc n file"; chat `#dong-chat-trien-khai` ← spec conversation; spec download card(s).
- Inputs: `#chon-file-zip`, `#chon-folder-giao-dien`, `#chon-file-nghiep-vu`, `#o-nhap-trien-khai`.
- Actions: uploads → `POST /api/projects/:id/files` (multipart, kind); ✕ → `DELETE /api/projects/:id/files/:fileId`; `#nut-gui-trien-khai` → `POST /api/projects/:id/conversations/spec/messages` (streaming); download card → `GET /api/projects/:id/specs/:specId/download`; `#nut-quay-lai-trien-khai` → S-02.
- Sample files and chat are placeholders.

## 10. API (suggested)
All JSON unless noted. Errors use `{error: {code, message_vi}}`. Common errors: 400 `VALIDATION`, 404 `NOT_FOUND`, 409 `CONFLICT`, 413 `TOO_LARGE`, 415 `UNSUPPORTED_TYPE`, 424 `NO_VALID_KEY` (BR-04), 429 `AI_BUSY`, 502 `AI_ERROR`. Streaming endpoints use Server-Sent Events: events `text_delta`, `system_event`, `features_updated`, `site_updated`, `approval_requested`, `spec_ready`, `error`, `done`.

| ID | Method | Path | Input | Output | Who | UC | Screens |
|---|---|---|---|---|---|---|---|
| A-01 | GET | /api/settings | — | {api_key_status, last4} | User | UC-01,02 | S-01 |
| A-02 | PUT | /api/settings/api-key | {key} | {api_key_status, last4}; 400 empty; 422 `KEY_REJECTED`; 503 `PROVIDER_UNREACHABLE` | User | UC-01 | S-01 |
| A-03 | DELETE | /api/settings/api-key | — | 204 | User | UC-01 | S-01 |
| A-04 | GET | /api/frames?group= | — | [{id, code, group, name, description, thumb_url}] | User | UC-04,22 | S-03,S-05 |
| A-05 | GET | /api/frames/next-code?group= | — | {code} | Owner | UC-22 | S-05 |
| A-06 | POST | /api/frames | multipart {group, name, description, file} | frame; 400/413/415 | Owner | UC-22 | S-05 |
| A-07 | DELETE | /api/frames/:id | — | 204 | Owner | UC-23 | S-05 |
| A-08 | GET | /api/frames/:id/preview/* | — | frame files (for thumbnails) | User | UC-04 | S-03 |
| A-09 | GET | /api/projects | — | [{id, name, frame_code, feature_count, updated_at, last_screen, thumb_url}] | User | UC-08 | S-03 |
| A-10 | POST | /api/projects | {origin: "tao"|"trien-khai"} | project | User | UC-05,18 | S-03,S-06 |
| A-11 | GET | /api/projects/:id | — | project detail | User | UC-08 | all |
| A-12 | PATCH | /api/projects/:id | {name?, frame_id?, last_screen?} | project; 409 `FRAME_LOCKED` (BR-11) | User | UC-04,20 | S-03,S-04 |
| A-13 | DELETE | /api/projects/:id | — | 204 | User | UC-21 | S-03 |
| A-14 | POST | /api/projects/:id/logo | multipart image | {logo_url}; 413/415 | User | UC-06 | S-03 |
| A-15 | GET | /api/projects/:id/conversations/:kind | — | {messages[]} | User | UC-07,19 | S-03,S-04,S-06 |
| A-16 | POST | /api/projects/:id/conversations/:kind/messages | {text} | SSE stream; 424 | User | UC-07,19 | S-03,S-04,S-06 |
| A-17 | POST | /api/projects/:id/conversations/:kind/retry | — | SSE stream | User | UC-07,19 | same |
| A-18 | GET | /api/projects/:id/site/* | — | site files of current version | User | UC-10,11 | S-04 |
| A-19 | POST | /api/projects/:id/site/edits | {op: edit_text|set_color|duplicate|delete|move|insert_part, target_ids[], payload} | {version_seq}; 400 invalid target | User | UC-11,13,16 | S-04 |
| A-20 | POST | /api/projects/:id/site/ai-edit | {target_ids[], request} | {version_seq}; 424; 502 | User | UC-12 | S-04 |
| A-21 | POST | /api/projects/:id/site/undo | — | {version_seq}; 409 `NOTHING_TO_UNDO` | User | UC-14 | S-04 |
| A-22 | DELETE | /api/projects/:id/features/:featureId | — | {version_seq} | User | UC-15 | S-04 |
| A-23 | GET | /api/projects/:id/site/export.zip | — | application/zip | User | UC-17 | S-04 |
| A-24 | GET | /api/builtin-parts | — | [{id, name, icon, html}] | User | UC-16 | S-04 |
| A-25 | GET | /api/projects/:id/parts | — | [CustomPart] | User | UC-16 | S-04 |
| A-26 | POST | /api/projects/:id/parts/ai | {description} | CustomPart; 424; 502 | User | UC-16 | S-04 |
| A-27 | GET | /api/projects/:id/parts/:partId/download | — | application/zip | User | UC-16 | S-04 |
| A-28 | POST | /api/projects/:id/parts/import | multipart zip | CustomPart; 400 `NOT_A_PART`; 424 | User | UC-16 | S-04 |
| A-29 | GET | /api/projects/:id/files | — | [BusinessFile] | User | UC-18 | S-06 |
| A-30 | POST | /api/projects/:id/files | multipart {kind, files[]} | [BusinessFile]; 413/415; 409 `TOO_MANY_FILES` | User | UC-18 | S-06 |
| A-31 | POST | /api/projects/:id/files/attach-site | — | BusinessFile (ui_zip of current version) | User | UC-17 | S-04 |
| A-32 | DELETE | /api/projects/:id/files/:fileId | — | 204 | User | UC-18 | S-06 |
| A-33 | GET | /api/projects/:id/specs/:specId/download | — | text/markdown attachment, BR-22 name | User | UC-19 | S-06 |

## 11. Initial data and migration
- No existing user data. Seed at first start: FrameGroup (5 rows, section 4), AppSettings singleton, BuiltinPart snippets (shipped files), prompt files `prompts/grill-ideas-fe.md` and `prompts/grill-ideas.md` (copied from the owner's skills; shipped with this spec), and the shipped `hanh-vi.js`/`base.css` template used by the create_ui agent (copy from this mockup folder: `./hanh-vi.js`, `./base.css`).
- Frames: the catalogue starts empty; the owner adds frames through S-05 (UC-22). No import script.
- AC for seeding: AC-40.

## 12. Acceptance criteria
### AC-01 (UC-01, BR-02) valid key
Given no key saved; When the user saves a key the provider accepts; Then status is `valid`, `#trang-thai-key` shows "Đã có key ••••<last4>", and A-01 never returns the full key.
### AC-02 (UC-01, BR-02) rejected key keeps old valid key
Given a valid key ending "wxyz" is saved; When the user saves a key the provider rejects with 401; Then status shows "Key không dùng được" for the attempt, the stored key is still the "wxyz" key and AI actions still work.
### AC-03 (UC-01 E1) empty key
When the user clicks Lưu with an empty input; Then no request reaches the provider and "Bạn chưa dán key" is shown.
### AC-04 (UC-01 E3) provider unreachable
Given the provider is unreachable; When saving a key; Then nothing changes and the toast says to check the network.
### AC-05 (UC-02, BR-03) no-key popup
Given status `none`; When the user clicks Create website; Then S-02 is shown and `#o-chua-co-key` is open; clicking "Về nhập key" shows S-01 with focus on `#o-nhap-key`.
### AC-06 (BR-04) AI action without key
Given status `none`; When the user sends a chat message on S-03; Then no provider call is made, the text stays in the input, and `#o-chua-co-key` opens.
### AC-07 (BR-04) key revoked mid-use
Given status `valid`; When an AI call returns 401; Then status becomes `invalid`, the turn ends without a broken message, and `#o-chua-co-key` opens.
### AC-08 (UC-04) group filter
Given frames BH-01 and QL-01 exist; When the user clicks "Quản lý"; Then only QL-01 is shown.
### AC-09 (UC-04) empty group
Given group Cá nhân has no frames; When selected; Then the empty message "Nhóm này chưa có khung · AI sẽ tự dựng khung giúp bạn" is shown.
### AC-10 (UC-04, UC-05) select frame creates project and chip
Given a new context on S-03; When the user selects BH-01; Then a `draft` project is created with frame BH-01 and the chip reads "Đang dùng khung BH-01"; clicking BH-01 again clears it and shows "Chưa chọn khung · AI sẽ chọn giúp".
### AC-11 (UC-05) lazy creation
Given a new context on S-03; When the user leaves without any action; Then no project is created.
### AC-12 (BR-11) frame locked after drawing
Given project status `drawn`; When PATCH frame_id is sent; Then 409 `FRAME_LOCKED`, and the cards are disabled in the UI.
### AC-13 (UC-06) logo upload
When the user drops a 1 MB png; Then it is saved as `assets/logo.png` and attached to the next AI turn. When the user drops a 6 MB png or a .pdf; Then the toast "Logo cần là ảnh, tối đa 5 MB" shows and nothing is saved.
### AC-14 (UC-07, BR-14) system prompt is verbatim skill
When any create_ui turn is sent; Then the system prompt starts with the exact bytes of `prompts/grill-ideas-fe.md` followed by the addendum.
### AC-15 (UC-07) features chips and sidebar
Given the agent writes features.json with "xem-menu" `xong` and "dat-mon" `dang-lam`; Then a system chip is posted and the sidebar (once on S-04) shows only "1 Xem menu".
### AC-16 (UC-07) approval buttons
Given the agent called `request_draw_approval`; Then `#nut-dong-y-tao` and `#nut-chua-tao` render; clicking "Đồng ý, tạo đi" sends the user message "Triển khai".
### AC-17 (UC-07, BR-15) drawing completes
Given approval; When the agent finishes and `check_site` returns no errors; Then a SiteVersion with cause `ai_draw` exists, status is `drawn`, and the app is on S-04 in Thử + 💻 with the chat collapsed.
### AC-18 (UC-07 E4) failing checks
Given the agent's site still fails `check_site` after 3 fix rounds; Then the site is saved and the chip "Có vài chỗ chưa chuẩn, bạn cứ nhắn AI sửa" is shown.
### AC-19 (UC-07 E2) busy
When the provider returns 429/529; Then the chip "AI đang bận, thử lại sau ít phút" with "Thử lại" shows; "Thử lại" re-runs the same turn without duplicating the user message.
### AC-20 (BR-16) tool sandbox
When the agent calls `write_file("../x.txt")` or an absolute path; Then the call is rejected and nothing is written outside the site folder.
### AC-21 (BR-16) tool-call limit
When a turn reaches 40 tool calls; Then it ends with the chip "AI cần thêm lượt, bạn nhắn 'tiếp' nhé".
### AC-22 (UC-08, BR-07) resume
Given projects A (updated yesterday, last_screen ban-lam-viec) and B (today, last_screen trien-khai); Then cards order B, A; clicking A opens S-04 with A's latest site and Thử mode.
### AC-23 (UC-09) highlight
Given features menu, dat-mon; When "Đặt món" is clicked; Then blocks whose data-feature includes `dat-mon` are outlined and all other `[data-feature]` blocks are dimmed; clicking it again clears.
### AC-24 (UC-10) test mode behaviours
In Thử mode, clicking a site button with `data-action="mo"` opens its target inside the preview; switching to 📱 sets the preview width to 380px.
### AC-25 (UC-11) edit text
In Sửa mode, editing a heading's text and pressing Enter saves a SiteVersion `manual_edit` with the new text.
### AC-26 (UC-11, BR-19) duplicate
Duplicating `xem-mon-bac-xiu` creates `xem-mon-bac-xiu-2` (and suffixed descendants) with the same data-feature; `check_site` has no duplicate-id errors.
### AC-27 (BR-18) colour change keeps format
Choosing "Màu khác" for a block adds `--mau-them-1` to `:root` and no raw colour appears in `index.html`.
### AC-28 (UC-12, BR-17) local AI edit scope
Given selection `xem-luoi-mon`; When the AI returns HTML that also modifies `xem-chan-trang`; Then the result is rejected and retried once; if still out of scope, the toast "AI chưa sửa được, bạn thử nói cách khác nhé" shows and the site is unchanged.
### AC-29 (UC-13, BR-20) move
Dragging `xem-chan-trang` above `xem-phan-menu` changes only DOM order; no `position:absolute` or pixel offsets are written; data-id/data-feature unchanged.
### AC-30 (UC-14, BR-24) undo
After 3 edits, pressing Hoàn tác 3 times restores the original site; a 4th press is disabled/409. With 60 edits, only 50 can be undone.
### AC-31 (UC-15, BR-12) delete feature
Given the mockup's sample site; When "Đặt món" is deleted and confirmed; Then `#xem-phan-dat-mon` is gone, `#xem-phan-menu` has `data-feature="menu"`, features.json has 2 entries numbered 1–2, `features/dat-mon.md` is deleted, `check_site` passes, and a system chip is posted.
### AC-32 (UC-15) cancel delete
Clicking "Thôi, giữ lại" changes nothing.
### AC-33 (UC-16, BR-19) insert built-in part
Dropping "Thẻ món" inside `xem-luoi-mon` (data-feature `menu`) inserts a block with fresh ids and `data-feature="menu"`; dropping at page top level gives `chung`.
### AC-34 (UC-16) part export/import round trip
Exporting custom part P from project 1 then importing the zip into project 2 creates a CustomPart in project 2 (origin `imported`) whose CSS uses only project 2's variables; importing a random zip returns `NOT_A_PART`.
### AC-35 (UC-17) export zip
The downloaded `giao-dien-<slug>.zip` contains index.html, base.css, hanh-vi.js, features.json, features/*.md, assets/ of the current version and contains no edit-layer code.
### AC-36 (UC-17, UC-18) carry to spec step
Clicking "Mang sang Triển khai ý tưởng" opens S-06 for the same project with the site zip listed under Giao diện.
### AC-37 (UC-18) file limits
Uploading a 30 MB xlsx → 413 with the file named; a 21st business file → `TOO_MANY_FILES`; an .exe → 415.
### AC-38 (UC-19, BR-21, BR-22) spec produced
When the spec agent calls `write_spec`; Then a SpecDocument `ideas_<slug>.md` is saved, status `spec_ready`, and the download card downloads exactly that content.
### AC-39 (UC-19) resume spec chat
Given a spec conversation with 6 messages; When the project is reopened; Then S-06 shows the 6 messages and the next AI turn includes the full history.
### AC-40 (section 11) seeding
On first start with an empty database: 5 frame groups, AppSettings row with status `none`, 8 built-in parts, and both prompt files exist; frames list is empty.
### AC-41 (UC-20, BR-08) rename
Renaming to "  Tiệm Bánh Mì Cô Ba  " saves "Tiệm Bánh Mì Cô Ba", slug `tiem-banh-mi-co-ba`; an empty name is rejected.
### AC-42 (UC-21, BR-09) delete project
After confirming, the project row and its folder are gone and the card disappears; cancelling changes nothing.
### AC-43 (UC-22, BR-10) frame code
Given BH-01 and deleted BH-02; When a Bán hàng frame is uploaded; Then its code is BH-03.
### AC-44 (UC-22, BR-10) frame zip validation
A zip without index.html → "File khung phải có index.html"; a zip containing `../evil` → rejected; a 21 MB zip → "File khung tối đa 20 MB".
### AC-45 (UC-23) delete frame keeps projects
Given project P drawn from BH-01; When BH-01 is deleted; Then BH-01 disappears from S-03/S-05 and P's site is unchanged.
### AC-46 (BR-06) isolation
Custom parts, files and conversations of project A never appear in project B's endpoints.
### AC-47 (BR-23) business file conversion
Uploading an xlsx with 2 sheets produces 2 cached CSV texts; a 3,000-row sheet is truncated to 2,000 rows with a truncation note sent to the AI.
### AC-48 (UC-19) file change notice
Removing a business file mid-conversation posts "Đã bỏ <tên file>" and the file is not sent on later turns.
### AC-49 (BR-05) autosave
After any edit, rename or message, reloading the browser shows the same state without any save action; `updated_at` increased.
### AC-50 (BR-01) non-Claude key
Saving an OpenAI-format key ("sk-proj-…") results in "Key không dùng được" and no change to a stored valid key.
### AC-51 (BR-21) spec prompt is verbatim skill
Every spec turn's system prompt starts with the exact bytes of `prompts/grill-ideas.md` followed by the addendum, and its tools are limited to `list_files`, `read_file`, `write_spec`, `set_project_name` (+ web search per U-2).
### AC-52 (BR-07) frame order
Frames BH-03, BH-01 in Bán hàng are shown BH-01, BH-03.

## 13. Non-functional requirements
- Users and load: 1 user, local machine; a handful of projects; AI calls dominate latency.
- Device: desktop/laptop browser (Chrome/Edge/Firefox current). The app UI must remain usable at ≥ 820px; the mockup's existing mobile CSS stays but mobile is not a target.
- Network: needs internet only for AI calls; everything else works offline.
- Privacy/security: server binds to 127.0.0.1 only; API key encrypted at rest (section 16) and never returned to the browser; site previews run in a sandboxed iframe (`sandbox="allow-scripts"`, no same-origin) so generated/imported HTML cannot reach the app API; uploaded zips are extracted with path-traversal protection and size limits (zip bomb guard: max 200 MB uncompressed, max 2,000 entries).
- Streaming: AI text appears within 2 s of the provider's first token; long drawing shows progress chips.
- Retention/backups: all data stays in `DATA_DIR` and the local database; no automatic backup in v1 (the user can copy the folder).

## 14. Scope
- First version: everything in UC-01 … UC-23.
- Later: Update website (`#nut-update-website` stays disabled with "Sắp ra mắt"); other AI providers (OpenAI, Gemini); online hosting, accounts and multi-user; automatic build after the spec (choose-tech → pstack → real working web); showing AI spending.
- Not doing: AI cost/usage display; AI-generated logos; redo; free pixel-position layout; login/sign-up inside generated sites (grill-ideas-fe already skips them).

## 15. Future direction
- Open to everyone, free (said: yes, wants non-IT people to build the app/web they want; no plan to charge). Implication: design for multi-user/multi-tenant later: every user-owned table already carries `project_id`; add `owner_id` on Project now (nullable, single implicit owner in v1); keep `can()` authorization hook; frames become owner-managed (Owner role).
- Online hosting with login (said: yes, later, not now). Implication: keep storage behind a `FileStore` interface (local disk now, object storage later) and the DB on PostgreSQL so moving to a hosted setup (owner leans to Cloudflare) needs no schema change; no browser-only state that matters.
- Other AI providers (likely). Implication: `AiProvider` interface (BR-01); per-provider key fields later.
- Automatic pipeline after the spec (said: yes, later; too complex now): spec → choose-tech → pstack → running web. Implication: the spec is stored as SpecDocument plus the site folder per project so a future "Build" step can pick both up; keep the agent runtime generic (tools + prompts per step).
- Update website (planned, "Sắp ra mắt"): importing an existing site and editing it with the same workspace. Implication: the workspace must accept any site folder that passes BR-15, not only AI-drawn ones.
- Expected users over time, integrations: unknown.

## 16. Technical assumptions
- Stack: the owner's standard base. Frontend Next.js (App Router, TypeScript) rendering the mockup screens; backend Hono (TypeScript) API; PostgreSQL via Docker Compose (owner runs Docker Engine in WSL). Reason: matches his standard repo shape and future Cloudflare hosting; choose-tech may refine versions with a stated reason.
- Run mode: `docker compose up` starts Postgres; the app runs locally and serves on `http://127.0.0.1:3000`. Reason: local single-user v1.
- Files: `DATA_DIR` on local disk behind a `FileStore` interface. SiteVersions stored as content-addressed blobs (hash per file) + a manifest per version, so 50 versions don't copy every file. Reason: cheap undo.
- API key encryption: AES-256-GCM with a random key generated on first start and stored in `DATA_DIR/secret.key` (file mode 600). Reason: avoid plaintext in the DB without needing an OS keychain.
- AI: Anthropic Messages API with streaming and tool use; default model `claude-sonnet-5-5` (configurable in AppSettings.ai_model, no UI in v1). Reason: good quality/cost balance for long interviews and HTML generation.
- Agent runtime: a server-side loop (send → tool calls → execute → continue) per user turn, with prompt caching on the system prompt (skill text) to reduce cost.
- Preview: the site is served from A-18 into an iframe with `sandbox="allow-scripts"`; the edit layer is a script the app injects via `postMessage` bridge, and edit ops are applied server-side to `index.html` with an HTML parser (not regex).
- Drag and drop: DOM reordering (BR-20) using the browser's pointer events inside the iframe, reported to the app via `postMessage`.
- Office conversion: xlsx/xls/csv via a spreadsheet parser to CSV; docx via a docx-to-markdown converter; done in the backend.
- Zip: server-side creation/extraction with traversal and size guards (section 13).
- Thumbnails: live scaled iframes (CSS transform scale) of frame/site `index.html`; no screenshot service.
- Built-in parts: 8 static snippet files shipped in `parts/builtin/`.
- i18n: Vietnamese UI only; strings centralized in one file for future languages.
- Tests: unit tests for BR rules (checker, id suffixing, feature delete, frame code, slug), API tests per endpoint, and e2e tests (browser automation) for the main flows; the AI provider is replaced by a scripted fake in tests (recorded tool-call sequences).

## 17. Unresolved items
### U-1 Cheapest key-validation request
- Default: call the Anthropic "list models" endpoint with the key (authenticated, no token cost).
- Verify: before building UC-01, read current Anthropic API docs for an authenticated free endpoint.
- Fallback: send a 1-token Messages request with the default model.
- Isolation: `AnthropicProvider.validateKey()`.

### U-2 Web search for the spec agent
- Default: enable Anthropic's server-side web search tool on spec turns.
- Verify: before building UC-19, check current docs for the web search tool name, pricing and whether it needs enabling on the account; test one call with the user's key.
- Fallback: do not offer web search; the BR-21 addendum tells the agent to put such items into "Unresolved items" with a default.
- Isolation: `AnthropicProvider` tool list for `kind = spec`.

### U-3 Default model string
- Default: `claude-sonnet-5-5`.
- Verify: at build time, confirm the model id exists in the provider's current model list (A-01 validation can reuse U-1's call).
- Fallback: the newest Sonnet-class model id from the list; if none, the newest available model.
- Isolation: `AppSettings.ai_model`.

### U-4 Frames uploaded with assets outside the zip (CDN links)
- Default: allowed; frames may reference external fonts/images by URL.
- Verify: when building UC-22 tests, upload a frame with an external stylesheet and confirm the preview sandbox still loads it.
- Fallback: if the sandbox blocks it, show the frame anyway (unstyled parts acceptable) and log a warning; no blocking.
- Isolation: frame preview route A-08.
