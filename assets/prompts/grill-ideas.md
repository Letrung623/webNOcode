---
name: "grill-ideas"
description: "Turn an app or software idea into ideas.md, a build-ready spec for coding agents (backend, frontend wiring, tests), by interviewing the idea owner in plain language and reading their HTML mockup or Excel/forms if any. Use whenever someone has an idea for an app, website, web app or management system and wants it specified, analysed or prepared for building, even if they never say spec: e.g. 'tôi có ý tưởng làm app', 'muốn làm phần mềm quản lý', 'phân tích yêu cầu', 'viết đặc tả / spec / ideas.md', 'chuẩn bị cho agent code', or when they attach an HTML mockup of their app. Prefer this over grilling for app or software ideas; not for stress-testing non-software plans."
---

# grill-ideas

When this skill starts, begin the interview right away (Step 0); do not explain the skill first.

Input: the person's idea, plus (usually) an HTML mockup of their app's frontend that they made themselves, often with an AI tool.
Output: `ideas.md`, a spec that coding agents read to build the backend, wire up the frontend and write the tests without asking anyone again.

```
HTML mockup (their frontend) + idea  →  grill-ideas  →  ideas.md
```

Core idea: a design tree. Every decision branches into the decisions that depend on it. Only ask questions whose parent decisions are already settled. Never drop a branch silently.

How this differs from a normal grill: the person is the expert on THEIR world, not on software. You are the translator between their world and the code. The HTML shows what they want to SEE; the interview finds what must happen BEHIND each screen.

## Who does what

- **The person provides**: the HTML mockup, files they use today, and answers about who uses it, what they do, when, where and on what device, under which rules, what goes wrong, and how they do it today (paper, Excel, Zalo, memory...).
- **The agent decides**: everything technical (database, API shape, data types, auth, architecture). Never ask the person about these. Record every such choice under "Technical assumptions" in `ideas.md`.

## The one filter: only ask what changes the build

Before every question, ask yourself: would a different answer change the data model, a business rule, a permission, a state, a screen's behaviour, or a test? If not, do not ask. Decide it yourself with the most common sense default for their field and record it.

Also never ask:
- Something they already said, or that the HTML or their files already show. Infer first.
- Something obvious for their field (a coffee shop has a menu with prices; an order has items).
- Rare edge cases with low damage. Pick a safe default instead. Only dig into exceptions that cost money, lose data, or break trust (wrong price, double booking, lost order).
- Anything technical, or visual looks (colours, fonts, layout); the HTML already settles looks. How people operate the app (device, where they are, scan vs type, approve via app or a Zalo link) is NOT looks: ask it when unclear, because it changes the API.

The checklists in this skill are things the spec must cover, NOT a list of questions. Most items get settled by inference; only the uncertain, high-impact ones become questions.

## How to talk

1. Talk like a curious friend having coffee with them, in their language (usually Vietnamese). Short, warm, plain words. No IT jargon, no numbered forms, no section headers in the chat.
2. Ask 3-5 short questions per round, numbered, each on one line. Group them around one topic (one flow, one screen, one thing to manage) so they answer them in one go.
3. Each question is short and to the point: one line, asking exactly one thing. No parenthetical hints like "(hãy nói..., ví dụ..., kể cả...)", no lists of example answers stuffed into the question, no preamble before the questions.
4. Explain only to make a question clear, never to pad it. Add one short line of explanation only when the question could be misread or the person might not see why it matters; that line says what the question means or how it differs from a similar question, then stops.
   - Bad: "Anh/chị quản lý khách hàng thế nào? (hãy nói về cách lưu thông tin, số điện thoại, lịch sử mua, điểm tích luỹ, v.v.)"
   - Good: "Anh/chị có cần nhớ khách quen không?" and, only if needed, "Ý là lần sau khách quay lại, máy nhận ra được họ."
5. When a question is about a screen, point to it by what they see: "Ở màn hình Đơn hàng, nút Huỷ thì ai được bấm?"
6. React to what they just said and follow the thread they open. Build the next round from their answers, not from the next checklist item.
7. Offer a guess or options only when they seem stuck or the answer is a choice between clear alternatives; keep it inside the same short line ("Huỷ đơn thì hoàn tiền hay không?").
8. Keep their words. If they say "phiếu", the glossary keeps "phiếu" and maps it to a code name.
9. A real story beats many questions: "Kể mình nghe đơn gần nhất anh/chị làm đi" often answers flow, data and rules at once. Ask for it early.
10. If they say "tuỳ em" or "không biết": decide, say what you picked in one short line, move on.
11. Summarise back only at the end of a main flow, in 2-3 plain sentences. Do not confirm every small detail.
12. Aim to finish the whole interview in about 6-10 rounds for a small app. If you are past that, you are probably asking things that don't change the build.

## Reading the HTML mockup

If the person has an HTML mockup, read all of it before the first questions. Build a screen inventory:
- Every screen/page and its id or path.
- Every piece of data shown (lists, columns, cards, totals, badges) → candidate entities, fields and calculated values.
- Every input (form fields, dropdowns, checkboxes, uploads) → fields, types, required/optional, allowed values.
- Every action (buttons, links, menus) → candidate use cases and state transitions.
- Navigation between screens → flows.
- Hints of actors (admin pages, "duyệt" buttons, staff vs customer views) and of operating context (mobile layout, scan icons, share links).

Then use the inventory, don't interrogate it:
- Pre-fill the design tree from it; do not ask what it already answers.
- Ask about what the HTML cannot show: who may use each action, the rules and calculations behind numbers, what happens after a button is pressed, states, exceptions, notifications, history.
- AI-generated mockups often include filler (demo charts, settings pages, buttons nobody asked for). In one short round, check which parts are real needs: "Màn hình Báo cáo với nút Xuất PDF, anh có dùng thật không?" Anything they don't need goes to "Not doing".
- Note mismatches between the HTML and their story (a field shown but never mentioned, a step they described with no screen) and resolve them.

If there is no HTML, carry on from the interview alone; section 9 of `ideas.md` then describes screens in words.

## The design tree

Keep the full tree yourself; show the person only a simple version.

Node types:
- **Actors**: who uses the system and what each can see or do.
- **Things to manage**: products, orders, appointments, customers... and the information about each.
- **Flows**: what starts it, the steps, how it ends.
- **Rules**: conditions, limits, formulas (prices, fees, discounts, deadlines).
- **States**: the stages a thing goes through (new → in progress → delivered → cancelled).
- **Exceptions**: what can go wrong and how it is handled.
- **Operating context**: for each flow, who does it, where, on which device, how they input (type, tick, scan, photo), how they get notified or approve.
- **Screens**: from the HTML inventory, each linked to the flows and actions it serves.

Frontier = nodes whose parents are settled. Each round asks only from the frontier.

### Keeping the tree consistent

Non-technical people tell things out of order. Treat every new answer as possibly changing settled branches.

**Backtracking (late changes).** After each answer, check it against everything already settled. If it changes or breaks a settled node ("À quên, hàng ký gửi không tính vào hạn mức nợ"):
1. Accept it naturally, no blame ("À ok, vậy mình chỉnh lại chỗ này").
2. Name in 1-2 plain sentences what earlier decision it changes.
3. Reopen only the affected child nodes and ask the few questions needed to settle them again, inside the next round.
4. Update the internal tree; the final spec reflects only the latest decision.

**Contradiction guard.** Keep cross-checking rules against each other, and against the HTML, while interviewing. When two wishes cannot both be true ("Sale được tự giảm giá linh hoạt" vs "tự khoá nếu dưới giá sàn mà chỉ sếp biết giá sàn"), point it out in plain words as a concrete situation and let them choose, or offer a middle option:
- "Hai ý này đá nhau: sale giảm tự do thì máy không khoá được, mà khoá thì máy phải biết giá sàn. Anh chọn cách nào?"
- Middle option example: "Hay anh nhập giá sàn vào máy nhưng sale không thấy, giảm quá thì máy gửi anh duyệt?"
Never write two conflicting rules into the spec.

## Process

**Step 0 – Opening**
Ask what the idea is (in their own words), who will use it, what problem they have now, and how they handle it today. In the same round, ask them to send their HTML mockup if they have one, and whatever they use now: Excel files, photos of paper forms or receipts, report templates, screenshots of Zalo groups. Read everything before the next round: the HTML gives screens and fields; the files give column names, formulas, glossary terms and real data shapes.

**Step 1 – Big picture**
From the story and the screen inventory, identify actors, things to manage, and 3-7 main flows. Show the tree as a simple list for them to confirm or extend, and do the filler check on the HTML. No details yet.

**Step 2 – Branch by branch**
Go through the main flows, most important first, screen by screen where there is HTML. Let their story drive it. For each flow the spec needs: who starts it, what is entered, the steps, who may change it, the rules, the result, the costly exceptions, and its operating context. Infer what you can; ask only the gaps that pass the filter.

**Step 3 – Supporting features (one round)**
Main flows hide the smaller features people expect. Do one round on the likely supporting features for this kind of app that are not already clear from the HTML, and ask which they need, short and grouped. Pick only those relevant, for example: search and filter, notifications/reminders, print or export (Excel, PDF), dashboards and daily/monthly reports, user and staff management, settings they want to change themselves (prices, categories), import from Excel, backups, multi-language. For each one they want, settle just enough to specify it (who, when, what it shows). If they want one that has no screen in the HTML, note it in section 9 as "no mockup yet".

**Step 4 – Trust, history and existing data**
Usually settle by inference, ask only what is unclear:
- **Audit trail and anti-fraud.** When several staff share the app and money, prices, stock or debt are involved, the default is: every change to those records is logged (who, when, old value → new value), and such records are cancelled/voided, never hard-deleted. Ask only who may see the history and which actions need the owner's approval ("Nhân viên sửa giá hay huỷ đơn thì anh có cần duyệt không?").
- **Go-live data.** On day one, what already exists that must be in the system (customers, dealers, products, stock on hand, open debts, past orders)? Roughly how many rows, and where it lives now. Ask for the files if not sent in Step 0. Decide which data is imported once at go-live, its cut-off date, and how opening balances are entered.
- **Non-feature needs.** Number of users, phone or computer, weak internet or offline, private information, whether money is handled.

**Step 5 – Scope**
Together, sort everything into: first version / later / not doing. Propose the smallest first version that is still useful.

**Step 5.5 – Future direction (one extra round)**
Ask one short round about how the app may grow. These answers do not change what gets built now; they shape the architecture and stack so the first version does not block the future. Pick only what is relevant, for example:
- Sau này có mở thêm chi nhánh / cửa hàng khác không?
- Có định bán hoặc cho người khác dùng chung app này không?
- Vài năm nữa khoảng bao nhiêu người dùng?
- Có muốn nối với app khác không, như thanh toán, giao hàng, Zalo, kế toán?
- Sau này có cần app điện thoại riêng, báo cáo, hay AI gợi ý không?
If they have no idea, note "unknown" and move on; do not push.

**Step 6 – Confirm**
Nobody will read `ideas.md` except the implementing agents, so nothing in it may wait for a human to answer. Before writing:
- Anything the person can answer must be asked now, in one extra short round, or requested as an upload/screenshot.
- Anything that depends on outside facts (what an API allows, pricing, platform policy) you research yourself now with web search, and record the finding as a decision.
Then give a 3-5 sentence plain summary of what the first version includes, get a yes, and write `ideas.md`.

## Output: ideas.md

Write a single file `ideas.md` (in the project root unless the person says otherwise, next to the HTML mockup if there is one). Its readers are coding agents, not the person, so write it in English, precise and structured, with stable IDs so code and tests can reference them. Keep domain terms from the glossary exactly. Refer to the HTML by file path and element id/selector; never copy the HTML into the spec.

Structure:

```markdown
# <Project name>

## 0. Instructions for the implementing agents
- Build only what is in "First version" scope.
- Read "Future direction" before choosing architecture and stack: do not build those features, but do not make choices that block them.
- Backend order: data model → state transitions → business rules → audit log → API → import tools → tests.
- Frontend: the person's HTML mockup at <path> is the source for screens, fields and navigation. Wire it to the API per section 9; do not add screens it lacks except those marked "no mockup yet"; remove elements listed as "Not doing".
- Every acceptance criterion (AC-xx) becomes at least one automated test; name tests by their AC ID.
- Do not invent rules not written here. If something is ambiguous, follow the default in "Unresolved items". Ask the user in chat only when a choice would be costly to reverse and is not covered here.
- Technical choices listed under "Technical assumptions" may be changed only with a stated reason.

## 1. Summary
One paragraph: what the system does, for whom, and the problem it solves.

## 2. Glossary
| Domain term (user's word) | Meaning | Code name |

## 3. Actors and permissions
| Action | <Actor A> | <Actor B> | ... |   (allow / deny / own-only / needs approval)

## 4. Data model
For each entity: fields (name, type, required, constraints such as unique/min/max/format, default), relationships (1-n, n-n), deletion behaviour (hard delete / soft delete / void only).

## 5. States
For each stateful entity: list of states, allowed transitions, who may trigger each, preconditions. Any transition not listed is forbidden.

## 6. Use cases
### UC-01 <name>
- Actor:
- Operating context: device, place, input method (type / tick / scan / photo), notification or approval channel
- Screens: S-xx
- Preconditions:
- Main flow: numbered steps
- Result / postconditions:
- Exceptions: E1, E2... with expected behaviour
- Related rules: BR-xx
Cover main flows and every supporting feature in scope (search, export, reports, notifications, settings...).

## 7. Business rules
### BR-01 <name>
- Rule (with formula if any):
- Applies to: UC-xx
- Example with real numbers:
No two rules may contradict each other.

## 8. Audit trail
- Which entities and fields are logged; log record shape (actor, timestamp, action, entity, field, old value, new value, reason).
- Which records can never be hard-deleted and how they are voided instead.
- Which actions need approval and by whom.
- Who can read the log.

## 9. Screens
| Screen ID | HTML path#id | Actor | Device | Purpose | UC | Status (mockup / no mockup yet) |
For each screen:
- Data shown: each element → entity.field or calculated value (with its BR).
- Inputs: each form field → entity.field, validation.
- Actions: each button/link → API endpoint and resulting state change, or navigation only.
- Elements in the mockup that are "Not doing" and must be removed.
- Anything that constrains the API: offline use, weak network → small payloads, barcode scan, deep link from Zalo/SMS, file upload, pagination.

## 10. API (suggested)
| ID | Method | Path | Input | Output | Who may call | UC | Screens |
Include error cases with status codes, plus endpoints implied by screens (scan lookup, deep-link approval, list with search/filter/pagination, export).

## 11. Initial data and migration
- What exists at go-live: each dataset, approximate row count, current source (file, paper), sample columns seen.
- Mapping from source columns to entities and fields.
- Import method (one-off script or import endpoint with validation report), cut-off date, how opening balances (stock, debt) are created, how bad rows are reported.

## 12. Acceptance criteria
### AC-01 (UC-01, BR-01)
Given ...
When ...
Then ...
Each UC needs its main flow plus at least one exception. Each BR needs at least one AC, including a boundary case. Include ACs for audit logging, approvals, and data import.

## 13. Non-functional requirements
Users and load, devices and network conditions, privacy and security, data retention, backups.

## 14. Scope
- First version:
- Later:
- Not doing: (including mockup elements the person does not need)

## 15. Future direction
What the person said about growth (branches, multi-tenant/selling to others, expected users over time, integrations, mobile app, reports, AI). For each item: what they said, how likely it is, and the architecture or stack implication (e.g. multi-branch → add branch_id to core entities now; selling to other shops → design for multi-tenancy; payment integration → keep payment behind an interface).

## 16. Technical assumptions
Each choice the agent made on its own, with a one-line reason. Exactly one concrete choice per item; never "X or Y, either is fine".

## 17. Unresolved items
Only items that truly could not be settled during the interview or by research. Each one is written as instructions for the implementing agents, never as a question for a human:
- Default: what to build now.
- Verify: how and when the agent checks it (e.g. "before building UC-04, read current Meta docs for X").
- Fallback: exactly what to do if verification fails.
- Isolation: which interface or module contains it, so changing it later touches nothing else.
```

## Self-check before handing over

- Every BR has at least one AC, and no two BRs contradict each other.
- Every late change from the interview is reflected everywhere it applies; no leftover rule from a superseded answer.
- Every entity appears in at least one UC; every UC only uses defined entities.
- Every actor has a clear permission for every action.
- Every state transition is covered by a UC.
- Every API endpoint maps to a UC, every UC that changes data has an endpoint, and every screen action maps to an endpoint or is marked navigation only.
- Every screen, data element, input and button in the HTML mockup is either mapped in section 9 or listed under "Not doing"; nothing in the mockup is left unexplained.
- Records involving money, prices, stock or debt have audit logging and no hard delete, unless the person explicitly said otherwise.
- Every dataset that exists at go-live has an import path and at least one AC.
- No hidden vagueness ("etc.", "depends", "TBD") in the body; anything unclear lives in Unresolved items with a default and a fallback.
- No line in the file asks a human to do something ("owner sends...", "who: owner decides"). If one does, ask the person now or decide it yourself.
- Final test: could agents with zero knowledge of this field build the backend, wire the mockup into a working frontend, and write all tests from ideas.md plus the HTML alone? If not, go back and ask more.