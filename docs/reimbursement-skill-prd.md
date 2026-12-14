# v-harness expense claim skill — requirements

English | [中文](reimbursement-skill-prd.zh.md)

Status: draft (2026-12-07)

Applicable project: v-harness (`/home/wr/v-harness`)

Related inputs: the company's `费用报销单模板一.xlsx`, `报销制度（试用版）.pdf`, existing `skills/`, `PLUGINS.md`, `MULTIUSER.md`

Related external systems: V-Lens (invoice OCR/field extraction), dsh-im (WeChat entry)

## 1. Background

### 1.1 Target users and scenarios

Company developers submit their own claims: they send invoices, itineraries, approval forms, and other materials to v-harness (Web or WeChat), which organizes them, fills in the company's `费用报销单` template, and hands the result to Finance after the user confirms.

Users do not need to understand OCR, template formulas, or expense accounts; they only need to:

1. Upload materials;
2. Answer a few missing fields (department, category, project, original loan, etc.);
3. Confirm the generated form;
4. Download it and submit it to Finance.

### 1.2 Current state

v-harness already has:

- One Linux account, one dsh process, and one `DSH_HOME` per tenant, with OS-level isolation (`MULTIUSER.md:7`).
- A three-layer extension model: filesystem skills, agent tool plugins, and client cards (`PLUGINS.md:9`).
- `office-xlsx` / `office` tools: create, modify, and validate xlsx with openpyxl/pandas (`packages/skill/skill-office/assets/office/SKILL.md`).
- The `voffice` skill: store deliverables in V-Office and obtain online preview/edit links (`skills/voffice/SKILL.md`).
- The `dsh-im` WeChat entry (`gateway/agent-plugins/registry-plugins.json:3`).
- A bundled Python runtime and libraries such as `openpyxl`, obtained through `load_workspace_dependencies` (`packages/skill/tool-workspace-dependencies`).

V-Lens already has:

- Invoice upload, OCR, LLM field extraction, dual-engine cross-checking, duplicate detection, reimbursement sets, and general Excel/PDF/ZIP export.
- Local OCR compute (PaddleOCR/PP-OCRv4; GPU profiles use the device's ollama vision model), so local recognition and rule parsing can run without external LLM tokens; local OCR and the LLM engine can be configured independently.
- MCP exposes only `extract_document` / `polish_text`, returning text/tables/layout and no structured invoice fields (`backend/app/routers/mcp.py:50`).
- Structured invoice fields are tied to the `upload → asynchronous OCR → GET /api/invoices/{id}` flow, which creates an invoice record.
- `invoice_type` is not persisted; export hardcodes "电子发票" (`backend/app/services/reimbursement_service.py:557`).
- No "extract only, no invoice record" endpoint.

### 1.3 Problems to solve

1. v-harness has no reimbursement skill: after collecting materials there is no next step.
2. V-Lens only turns invoices into fields and does not hand them to a downstream flow; its general Excel is not the company template.
3. The company template and policy are fixed: cells must be filled individually, formulas preserved, and rules such as 20 rows and one category per claim enforced.
4. The WeChat entry must put images/files into the tenant workspace and map the sender to the current VOS user.
5. Generated records must be searchable; at minimum the applicant can retrieve past claims.

Also, sending every invoice's full-page OCR text to a model by default wastes tokens. Prefer V-Lens local OCR/rule parsing and escalate to an LLM only for low confidence or missing key fields.

## 2. Goals and non-goals

### 2.1 Goals

- **P0**: v-harness provides a `reimbursement` skill covering "collect materials → extract fields → fill the template → validate → output xlsx → local records are searchable".
- **P0**: Template filling is deterministic; amounts, tax, totals, page counts, and refund/balance are computed by code, not by model arithmetic.
- **P0**: The WeChat entry receives images/files through dsh-im; single chats are supported at minimum, and materials land in the current tenant workspace.
- **P0**: V-Lens is a replaceable invoice field source; the skill does not depend on V-Lens reimbursement sets or general Excel.
- **P0**: Extraction defaults to low-token mode: V-Lens local OCR/rule parsing first, LLM escalation only as needed; simple invoices produce no LLM call.
- **P1**: Gateway-level claim records/queries (cross-session, cross-device), searchable by Finance or the applicant by time and status.
- **P1**: Non-invoice attachments (approval forms, contracts, itineraries) are included in the attachment list and page count.
- **P1**: Merged print PDF, V-Office archiving, export records.

### 2.2 Non-goals

- Do not implement the company reimbursement template, policy, approval flow, or records inside V-Lens.
- Do not implement approval automation, payments, loans, or Finance system integration; approvals and signatures remain manual.
- Do not build cross-user financial reports, permission systems, or reconciliation; P0 covers only the applicant's own records.
- Do not train or fine-tune OCR models; invoice recognition accuracy itself is out of scope.
- Do not submit to Finance on the user's behalf; the user must confirm and send the claim.
- Do not promise automatically generated "receipt merge/paste pages"; P0 fills the claim form only, and the user does the pasting.

## 3. Terminology

| Term | Meaning |
|---|---|
| Application / application | The material set and form data for one claim |
| Material / material | One invoice, itinerary, payment receipt, approval form, or contract |
| Detail row / row | One of rows 5–24 on the claim form, normally one invoice |
| Template | The company's `费用报销单模板一.xlsx` |
| Expense account | The 28 reimbursement accounts in template column `K` |
| Category | R&D / manufacturing / sales / administration; one per claim |
| Completion signal | The user says "done / no more / fill the form", freezing materials and starting form filling |
| Low-token mode | V-Lens local OCR/rule parsing first; LLM only for low confidence or missing fields |

## 4. User flow

### 4.1 WeChat/conversation main flow

1. The user says "I want to submit an expense claim" in a single chat or sends the first invoice directly.
2. The skill creates an application (`collecting`), confirms receipt, and lists common missing materials by expense type.
3. The user sends images/PDFs/files in sequence; the skill acknowledges each and deduplicates by message id + file SHA-256.
4. On each invoice, the skill calls V-Lens low-token extraction (local OCR/rules first) and escalates to an LLM only for low confidence or missing key fields. On failure it tells the user which material needs a new photo or more information.
5. When the user says "done / no more / fill the form", or after the material list is satisfied and the skill asks "anything else?" and the user confirms, the flow continues.
6. The skill freezes the materials and validates them together: category, expense account, 20-row cap, special/general invoice, amounts, company name/tax ID, duplicates, travel/overtime limits.
7. Missing header fields are requested in one pass: department, category, applicant, filler, project, original loan, attachment page count.
8. The skill generates the xlsx and replies with a summary (count, total, tax amount, refund/balance, warnings), then hands the file to the user.
9. After the user confirms, the file is placed under `~/reimbursements/<id>/out/` and the manifest is marked `exported`; the user prints and submits it to Finance.
10. Later, when the user says "show my claims from last month", the skill returns the matching local manifest list.

### 4.2 Web/manual file flow

When dsh-im is unavailable or WeChat cannot be used, the user can put files directly into the conversation workspace or hand them to the skill through an upload entry; the rest of the flow is the same. P0 must keep this fallback usable.

### 4.3 Completion signal

Priority:

1. The user explicitly says "done / no more / that's all / fill the form";
2. The material list is satisfied (by expense type);
3. After an idle timeout, the skill asks "anything else?" and the user confirms.

**Do not generate a claim automatically on timeout alone.** Automatic filling produces a draft only; the `exported` mark requires user confirmation.

## 5. Functional requirements

### F1 Material intake (P0)

- Accept images (JPG/PNG) and PDF; keep the 10MB per-file cap from V-Lens and report overruns explicitly.
- Preserve original bytes for WeChat images/files; do not keep only compressed thumbnails.
- Record per material: `message_id`, `sender_id`, `chat_id`, `file_name`, `mime`, `sha256`, `size`, `received_at`.
- Redelivery of the same `message_id` or `sha256` returns the existing material without creating a second row.
- Write files under `~/reimbursements/<id>/materials/`, sanitizing file names against zip-slip.

### F2 Application/session (P0)

- The same WeChat single chat + same user + consecutive materials belong to one `collecting` application by default.
- A "new claim / start over" message creates a new application.
- Application states: `collecting → parsing → needs_review → ready → filled → confirmed → exported`; failure may set `cancelled`.
- State is persisted in `manifest.json`, not derived from conversation history.
- Processing for one application is serialized to avoid concurrent manifest writes.

### F3 Invoice field extraction (P0)

- The skill obtains structured fields through V-Lens; V-Lens is the default implementation, not the only one.
- Prefer the stateless extraction endpoint (§9.2); when unavailable, fall back to `POST /api/invoices/upload` plus polling `GET /api/invoices/{id}`.
- **Low-token mode by default**: run V-Lens local OCR + rule/parser first and do not call an LLM. Local OCR uses device CPU; GPU profiles use the device's ollama vision model; neither consumes external LLM tokens.
- **Escalate as needed**: only when local confidence is below the threshold, key fields are missing, or OCR/rule results conflict; send only the necessary fields/text fragments, not the full OCR page. Cap escalations per invoice and per application.
- **LLM mode**: use the whole-file LLM path only when the user/administrator explicitly asks or local OCR is unavailable.
- Extraction results include at least: invoice number, invoice code, invoice type (special/general/red), issue date, buyer name/tax ID, seller name/tax ID, item name, amount, tax rate, tax amount, total with tax, confidence, issue list, page count, plus `mode_used` / `used_llm` / `llm_calls`.
- Low confidence, missing key fields, or OCR/LLM disagreement marks the material `needs_review`; ask the user item by item in chat rather than silently filling values. User confirmations take precedence over model output.
- Extraction failures can be retried without creating duplicate materials. A hit on the same file SHA-256 + same mode cache does not call OCR/LLM again.

### F4 Category and expense account (P0)

- Category must be R&D, manufacturing, sales, or administration; different categories require separate claims.
- Expense account must be one of the template's 28 accounts (Appendix B) and must use a listed value.
- Account mapping priority:
  1. Explicit user choice;
  2. Rule/keyword mapping configured in `policy.json`;
  3. Model suggestion plus user confirmation;
  4. When still uncertain, ask Finance rather than writing "other" as a placeholder.
- Multiple accounts may appear in one claim; category remains single.
- Mark "hardware-related" for R&D/manufacturing approval routing; determination is confirmed by the user or configured by account/project.

### F5 Template filling (P0)

- Copy the template and write only data cells; preserve formulas, merges, styles, data validation, and print area.
- Fixed mapping is in §6.
- Write dates as text `YYYY.M.D`, not Excel date values.
- Write amounts as numbers; fill column `J` only for VAT special invoices.
- Write page counts in Chinese uppercase numerals into `L3`.
- Leave `C25` empty/0 when there is no original loan; with a loan, let the template formula compute the refund/balance.
- Fill `J34` with the filler's name and `L34` with the filling date.
- Keep approval opinions, payee signature, and accountant/reviewer/signature areas empty.
- When the template changes, change only the template and mapping, not script logic.

### F6 Validation (P0)

Must validate:

- One category per claim; detail rows 1–20.
- Expense account is within the 28 listed values.
- Amounts and tax amounts are valid numbers; total equals the sum of row amounts; tax amount counts special invoices only.
- Column `J` may have a value only for special invoices; a general invoice with a tax amount is an error.
- Dates are valid and correctly formatted; cross-month/cross-year is a warning, never an automatic change.
- Invoice company name/tax ID matches company configuration (skip with a notice when unconfigured).
- The same invoice number/file SHA-256 is not repeated within one application; across applications only warn.
- Travel/overtime amounts are within policy limits.
- Attachment page count is not less than the number of detail rows; warn when it is.
- The refund/balance direction derived from the original loan and the total is correct.

Output `warnings[]` and `errors[]`; on an error, either do not produce the final file or mark it `needs_review` after producing it (implementation choice, but the behavior must be explicit).

### F7 Output and delivery (P0)

- Output one xlsx; suggested file name: `<报销人>_<类别>_<YYYYMMDD>_费用报销单.xlsx`.
- Also write `manifest.json` and `warnings.json` (or merge them into the manifest).
- Deliver through `present` / a file card; in WeChat send a file or download link.
- Tell the user: approval and signature areas are blank and need handwriting; print setup keeps A4 landscape.
- P1 options: merged PDF, V-Office archiving, ZIP.

### F8 Searchable records (minimum P0)

- Each application saves a `manifest.json` containing at least: id, created_at, updated_at, status, applicant, department, category, period, material summary, form summary, exports, warnings.
- The skill offers a `list` capability filterable by applicant, time range, status, and category; by default it lists only the current tenant's records.
- Records live under `~/reimbursements/<id>/`; cross-device/cross-session lookup depends on tenant workspace persistence.
- P1 may add a gateway SQLite ledger for Finance/admin cross-user queries; P0 does not.

### F9 Errors, retries, and degradation (P0)

- V-Lens unavailable: mark materials `pending_extract`, ask the user to retry later, and never fabricate fields.
- OCR failure/low confidence: keep the original, mark `needs_review`, and ask the user to reshoot or fill key fields manually.
- File too large/unsupported format: report explicitly; for WeChat images suggest sending the original or a PDF.
- Template missing/damaged: stop generation and report the missing sheet or cell.
- Duplicate messages/files: return idempotently without double counting.
- Generation failure: keep input.json and materials so the run can be repeated.
- Never submit to Finance on the user's behalf under any circumstances.

## 6. Template contract

Template: `费用报销单模板一.xlsx`, sheet `报销单模板一`, print area `A1:M34`, A4 landscape.

| Cell/range | Content | Write rule |
|---|---|---|
| `M1` | Reimbursement department | Text; from user or department mapping |
| `M2` | Category | Only R&D / manufacturing / sales / administration; template already has data validation |
| `L3` | Total pages of form and attachments | Chinese uppercase page count; keep parentheses and the suffix for "pages" |
| `A5:A24` | Sequence number | Template prefills 1–20; do not rewrite |
| `B5:B24` | Date | Text `YYYY.M.D`, e.g. `2026.1.5` |
| `C5:C24` | Applicant | Per row; defaults to applicant, multiple people allowed |
| `D5:D24` | Summary | Merge `D:H`; describe the event, do not pile up invoice item names |
| `I5:I24` | Amount (CNY) | Number; merged receipts use the page total |
| `J5:J24` | Tax amount (special invoices only) | Fill only for VAT special invoices; leave others blank |
| `K5:K24` | Expense account | Must be one of the 28 accounts; template has data validation |
| `L5:L24` | Project number/name | Merge `L:M`; optional |
| `C25` | Original loan | Number; blank/0 when none |
| `I25` / `J25` | Total / tax total | Template formulas; do not overwrite |
| `C26` | Refund/balance amount | Template formula; do not overwrite |
| `I26` | Amount in Chinese uppercase | Template formula; do not overwrite |
| `B28:J33` | Summary by account/applicant | Template array formulas; do not overwrite |
| `K28/K30/K32` | Department/admin/leader opinions | Leave blank for handwriting |
| `J34` | Filler | Name |
| `L34` | Filling time | `YYYY 年 M 月 D 日` |

Hard constraints:

- Do not change the template's formulas, merges, data validation, print area, column widths, or row heights.
- At most 20 rows; split the claim when exceeded.
- One category per claim; split when categories differ.
- When merging receipt paste pages, one row corresponds to one page total; the summary states the page count and content.
- Never fill approval/signature areas.

## 7. Policy rules

Source policy: `报销制度（试用版）`. Rules must be configurable, not hardcoded.

### 7.1 Categories

R&D, manufacturing, sales, administration. One category per claim.

### 7.2 Expense accounts

Twenty-eight accounts: raw materials, material costs, processing, design and testing, outsourced R&D, inspection, intellectual property, equipment commissioning, equipment maintenance, other R&D, fixed assets, repairs, transport, travel, local transport, employee benefits, business entertainment, office supplies, rent, utilities, insurance, consulting services, cloud services, exhibitions, meetings, advertising, commissions, other.

### 7.3 Approval routing

| Scenario | Amount | Route |
|---|---|---|
| R&D/manufacturing, hardware-related | ≤1,000 | First approver |
| R&D/manufacturing, hardware-related | 1,000–10,000 | Second approver |
| R&D/manufacturing, hardware-related | >10,000 | Final approver |
| R&D/manufacturing, non-hardware | Any | Final approver |
| Sales/administration | ≤2,000 | First approver |
| Sales/administration | >2,000 | Final approver |
| Travel/overtime, within limit | Any | Verify with Administration, then Finance |
| Travel/overtime, over limit | Any | General Manager |

Private data such as approver names, company name/tax ID, and department mapping belongs in `policy.local.json`, which is not committed.

### 7.4 Travel and overtime limits

- Travel: economy-class airfare, second-class high-speed rail, hard sleeper on trains.
- Accommodation: 400 (first-tier cities), 300 (second-tier), 200 (others) CNY per person per day.
- Working meal: 100 CNY per person per day.
- Overtime taxi: after 22:00 on weekdays commuting home, or weekend/holiday round trips, ≤100 CNY per person per day.
- Overtime meal: after 21:00 on weekdays; on weekends/holidays one meal for 4–8 hours and two meals for over 8 hours; ≤50 CNY per meal.
- Within-limit expenses are reimbursed as incurred; over-limit expenses require General Manager approval. The skill only warns and never changes amounts.

### 7.5 Attachment list

| Item | Attachments |
|---|---|
| Material purchase | Invoice, purchase contract, purchase requisition, delivery note, receiving note |
| Outsourced design/inspection/R&D | Invoice, outsourcing contract, payment requisition |
| Outsourced processing | Invoice, outsourcing contract, payment requisition |
| Fixed assets | Invoice, purchase contract, purchase requisition, asset registration information |
| Equipment repair | Invoice, repair contract or repair order, payment requisition |
| Business travel | Train tickets, airfare/itinerary, taxi receipts, working-meal invoices, travel approval form, itinerary description |
| Local transport | Taxi/fuel/parking invoices, purpose and start/end description |
| Overtime allowance | Taxi/bus/meal invoices, overtime approval form |
| Business entertainment | Meal invoice, entertainment approval form |
| Office supplies | Invoice, purchase requisition |

Other filling rules:

- Note deposits and installments in the summary: "deposit receipt", "first payment", "final payment", etc.
- Print e-invoices on A4; paper receipts may be merged and pasted with page count and total noted.
- Attachment order matches detail rows; do not use staples.
- Overseas spending: attach payment proof/exchange-rate note; convert at the actual CNY paid or the Bank of China midpoint rate on the purchase date.

## 8. Data and file layout

### 8.1 Workspace

```
~/reimbursements/
  <application-id>/
    manifest.json
    input.json
    materials/
      <sha256>_<filename>
    out/
      <报销人>_<类别>_<YYYYMMDD>_费用报销单.xlsx
      warnings.json
```

- `application-id`: `<YYYYMMDD>-<applicant-slug>-<short-hash>`.
- All paths stay inside the tenant home; `..` and absolute paths are forbidden.
- Record persistence relies on the tenant workspace; container rebuild/migration is handled by v-harness's existing volumes.

### 8.2 manifest.json

```json
{
  "id": "20260105-zhangsan-a1b2c3",
  "created_at": "2026-01-05T10:00:00+08:00",
  "updated_at": "2026-01-05T10:05:00+08:00",
  "status": "exported",
  "applicant": "张三",
  "department": "软件开发部",
  "category": "管理",
  "period": "2026-01",
  "materials": [
    {
      "id": "m1",
      "type": "invoice",
      "file": "materials/abc123_发票.pdf",
      "sha256": "abc123",
      "message_id": "wx-msg-1",
      "status": "extracted",
      "extract": {
        "invoice_number": "...",
        "invoice_type": "普通发票",
        "issue_date": "2026-01-05",
        "seller_name": "...",
        "amount": "108.93",
        "tax_amount": null,
        "total_with_tax": "108.93",
        "confidence": 0.96,
        "issues": []
      }
    }
  ],
  "form": {
    "department": "软件开发部",
    "category": "管理",
    "applicant": "张三",
    "filler": "张三",
    "fill_date": "2026-01-05",
    "pages": 3,
    "loan": "0.00",
    "rows": []
  },
  "exports": [
    {
      "format": "xlsx",
      "path": "out/张三_管理_20260105_费用报销单.xlsx",
      "sha256": "...",
      "created_at": "2026-01-05T10:05:00+08:00"
    }
  ],
  "warnings": []
}
```

## 9. Interfaces

### 9.1 Skill entry (proposed)

- `SKILL.md` owns conversation flow, completion signal, follow-up questions, confirmation, and error copy.
- `scripts/reimbursement.py` (or a Node CLI) owns state and orchestration: `init`, `add`, `list`, `complete`, `fill`, `show`.
- `scripts/fill_form.py` owns pure form filling: input `input.json`, output xlsx plus a JSON receipt.
- `assets/费用报销单模板一.xlsx`: blank template with example person data removed.
- `assets/policy.json`: categories, accounts, approval tiers, travel/overtime limits, attachment list; `policy.local.json` overrides private data.

P0 may use a single Python CLI for state and filling, but filling logic must be independently testable.

### 9.2 V-Lens extraction contract (dependency)

**Recommended: stateless endpoint**

```
POST /app/com.ictrek.v-lens/api/invoices/extract
Content-Type: multipart/form-data
file=<binary>
filename=<name>
persist=false
mode=local            # local | hybrid | llm；默认 local，不调用 LLM
```

Response:

```json
{
  "ok": true,
  "invoice": {
    "invoice_number": "...",
    "invoice_code": "...",
    "invoice_type": "专用发票|普通发票|电子发票|红字发票",
    "issue_date": "2026-01-05",
    "buyer_name": "...",
    "buyer_tax_id": "...",
    "seller_name": "...",
    "seller_tax_id": "...",
    "item_name": "...",
    "amount": "100.00",
    "tax_rate": "13%",
    "tax_amount": "13.00",
    "total_with_tax": "113.00",
    "is_red": false,
    "page_count": 1
  },
  "confidence": 0.96,
  "mode_used": "local",
  "used_llm": false,
  "llm_calls": 0,
  "needs_llm": false,
  "escalated_fields": [],
  "suggested_fields": [],
  "token_usage": null,
  "issues": [],
  "meta": { "engine": "...", "model": "...", "elapsed_ms": 1200 }
}
```

Requirements:

- `persist=false` creates no invoice record and does not enter a reimbursement set.
- The same file SHA-256 can be cached/idempotent; repeated calls return the same result.
- **Default `mode=local` makes no LLM call**: when local OCR/rules are insufficient, return `needs_llm=true` and `suggested_fields` and let the caller decide whether to escalate, so V-Lens itself never spends tokens silently.
- `mode=hybrid`: escalate only low-confidence/missing fields; `escalated_fields` says which fields were escalated; cap LLM calls per invoice at N (configurable).
- `mode=llm`: whole-file LLM, only on explicit user request or when local OCR is unavailable.
- Return `used_llm`, `llm_calls`, and optional `token_usage` so v-harness can account for and rate-limit usage.
- Cache by SHA-256 + mode; repeated uploads do not repeat calls.
- Stable error codes: unsupported format, oversized file, OCR unavailable, model not ready, parse failure.
- Authentication: VOS user Bearer token, signed by the v-harness gateway; the agent does not hold a token.
- If V-Lens does not provide this endpoint, fall back to `upload` + polling; the fallback creates a V-Lens invoice record and must be documented as such.

### 9.3 dsh-im requirements (dependency)

- Receive images/files in single chats and download original bytes into the current tenant workspace.
- Pass through `message_id`, `sender_id`, `chat_id`, `received_at`.
- Map the sender to the current VOS user/tenant; identity cannot be self-reported in message content.
- Support sending text, files/download links, and replying to the user after a file is generated.
- Do not expose the VOS token to the agent subprocess.
- If dsh-im supports text only, P0 must provide manual file placement/web upload as a fallback.

### 9.4 Authentication and tenancy

- The skill runs as the tenant's dsh process and can access only its own `~/reimbursements`.
- V-Lens calls go through a per-tenant capability proxy in the v-harness gateway (see the `voffice.sock` pattern in `gateway/office.mjs`) or use a restricted service token plus user assertion.
- Never write a VOS access token into an environment variable, workspace, conversation log, or `presentationMeta`.

## 10. Non-functional requirements

### 10.1 Determinism

- Template filling, amount calculations, uppercase page counts, and expense-account validation must be code paths; the model only suggests extractions, polishes summaries, and asks follow-up questions.
- Repeating the same input must produce identical cell contents except for file timestamps.

### 10.2 Privacy and security

- Invoices, tax IDs, and bank details are sensitive; process them only in the current tenant workspace and current single chat.
- Do not echo full invoice numbers/tax IDs in group chats; do not put sensitive data into `presentationMeta` or tool-result summaries.
- Do not commit company-private data from the template or policy to a public repository; do not commit `policy.local.json`.
- Do not send generated files externally; the user sends them after confirmation.

### 10.3 Idempotency and concurrency

- Deduplicate on `message_id` + `sha256`.
- Serialize work on one application; write the manifest with atomic replacement.
- Repeated completion signals do not regenerate a file; an existing `exported` record returns the original file.

### 10.4 Limits

- Single file ≤10MB; single application ≤20 rows; suggested ≤50 materials per run.
- Support PDF/JPG/JPEG/PNG; HEIC/OFD/archives are not supported in P0 and must be reported explicitly.
- Template supports at most 20 rows; split the claim when exceeded.

### 10.5 Performance and token cost

- Target ≤10 seconds per invoice extraction (depends on V-Lens); limit batch parallelism so OCR is not overwhelmed.
- Form-filling script <1 second; it must not block chat.
- Make long tasks (OCR/PDF) asynchronous and report progress in chat.
- **No LLM token by default**: local OCR/rule parsing first, escalate only on low confidence/missing fields, at most one LLM call per invoice (configurable).
- Cache by file SHA-256 + mode; repeated uploads do not repeat calls.
- Do not send full-page OCR text back to a model for a second summary on the skill side; use rules/templates for summaries and send only key fragments when needed.
- Record `mode_used`, `used_llm`, `llm_calls`, and optional `token_usage` for accounting and rate limiting.

### 10.6 Compatibility

- Do not change the behavior of existing `voffice`, `office-xlsx`, `album`, `image-studio`, or other skills.
- The new skill can be switched off through `skill-toggles`; when off, the CLI refuses to run.
- Template/policy upgrades are managed through configuration and version numbers and do not require users to reinstall.

## 11. Acceptance criteria

1. A WeChat single chat sends 3 invoices + 1 itinerary and says "done"; the skill generates one xlsx with correct header, rows, total, and uppercase page count.
2. Resending the same image (same message id or hash) does not add a second row.
3. With 21 rows of materials, the skill explicitly asks to split or generates two claims; it never puts row 21 into the template.
4. Special invoices fill column `J`; general invoices leave it blank; a general invoice with a tax amount is rejected with a prompt.
5. An account outside the 28 listed values is rejected; when uncertain the skill asks the user/Finance instead of writing "other".
6. One application mixing R&D and administration is split into two claims.
7. Template formulas, merges, data validation, and print area survive in the output; approval/signature areas are empty.
8. When V-Lens is unavailable, materials are marked pending extraction and the user can retry; no fake data is generated.
9. No VOS token is visible in the agent environment; V-Lens calls are authenticated through the gateway.
10. `list` finds the user's claims by time/status and the files can be downloaded again.
11. Existing v-harness skill tests do not regress; the new skill can be switched off.
12. The generated xlsx recalculates correctly in Excel/WPS and its print preview is A4 landscape.
13. A general invoice completes extraction in default `local` mode with `used_llm=false`; escalation happens only on low confidence/missing fields.
14. `hybrid` mode escalates only low-confidence fields and returns `escalated_fields`; re-uploading the same file does not call the LLM again.
15. The extraction receipt records `mode_used`, `used_llm`, and `llm_calls` for token accounting.

## 12. Test plan

- **Unit tests**: `fill_form.py` fills the template with fake data and asserts `M1/M2/L3`, detail rows, `C25`, `J34/L34`, preserved formulas, data validation, and print area.
- **Boundary tests**: 0 rows, 20 rows, 21 rows, invalid account, general invoice with tax amount, negative amounts, excessive page count, with/without a loan.
- **Integration tests**: mock V-Lens responses and verify the full material → input.json → xlsx chain; message/hash idempotency.
- **Token tests**: high-confidence local results do not trigger LLM; low-confidence hybrid triggers one call; a cache hit triggers none; `used_llm`/`llm_calls` are recorded correctly.
- **End-to-end**: simulate with dsh-im or file placement and run collect → complete → generate → download.
- **Manual acceptance**: open the generated file in Excel/WPS and check print preview, formulas, totals, and blank signature areas.
- **Security tests**: tenant A cannot read tenant B's `~/reimbursements`; no VOS token in the agent environment; path traversal is rejected.

## 13. Phasing

### P0 (this iteration)

- The `reimbursement` skill + template assets + `policy.json`.
- A deterministic `fill_form.py` (or equivalent CLI).
- Single-session material collection, completion signal, template filling, validation, and xlsx delivery.
- Local `manifest.json` records and `list` queries.
- V-Lens extraction (stateless endpoint first, upload+poll fallback); local OCR/rules first by default with LLM escalation as needed.
- Manual file placement fallback; dsh-im single-chat integration follows dependency availability.

### P1

- Non-invoice attachment types, automatic attachment page counting, attachment list validation.
- Merged print PDF, V-Office archiving, ZIP.
- Gateway SQLite ledger, cross-session/cross-device queries, read-only Finance view.
- Receipt merge/paste page generation.
- Template/policy version management and upgrade prompts.

### P2

- Approval routing prompts/form generation (never signing on anyone's behalf).
- Integration with Finance/Feishu/procurement systems.
- Reporting and monthly reminders.

## 14. Risks and open questions

| Risk/question | Impact | Handling |
|---|---|---|
| Whether dsh-im supports image/file downloads and sender mapping | WeChat entry unavailable | Confirm capability first; P0 keeps manual placement fallback |
| V-Lens has no stateless extraction endpoint | Fall back to upload+poll and create invoice records | Push V-Lens to add `extract`; or accept records and clean them up periodically |
| Local OCR accuracy insufficient | More reviews, possibly still an LLM call | Configurable confidence threshold; escalate or ask for human confirmation |
| LLM escalation out of control | Token cost rebounds | Per-invoice/per-application caps, key fields only, caching, accounting |
| Local OCR compute saturated | Slower/queued extraction | Limit concurrency, async tasks, escalate to LLM only when needed |
| `invoice_type` not persisted | Cannot decide special-invoice column `J` automatically | V-Lens adds/returns the field; P0 lets the user specify it |
| 28 accounts mismatch the existing 10 categories | Wrong accounts/rejection by Finance | `policy.json` mapping plus user confirmation |
| Company name/tax ID, departments, approvers unconfigured | Validation/prompts unavailable | Configure `policy.local.json`; prompt when unconfigured |
| City tier list missing | Accommodation limit cannot be decided | Configure first-tier/second-tier/other city lists |
| Page-count definition | Attachment page counts inaccurate | P0 user confirmation; P1 automatic PDF/image page counting |
| Template updated by Finance | Cells/formulas change | Template version number + regression tests; scripts depend only on mapping |
| WeChat image compression/HEIC | Lower OCR accuracy | Ask for the original/PDF; HEIC unsupported in P0 |
| Local records are tenant-only | Lost when changing devices/reinstalling | Rely on workspace persistence; P1 gateway ledger |
| Generated file edited by hand | Formulas/format broken | Document "rerun to change data"; never hand-edit formulas |

## 15. Appendix

### A. Template data validation

- `M2`: `"研发,生产制造,销售,管理"`.
- `K5:K24`: `报销单填写说明!$B$32:$B$62` (28 accounts).
- Print area: `A1:M34`; A4 landscape.
- Key formulas: `I25=SUM(I5:I24)`、`J25=IF(SUM(J5:J24)=0,"",SUM(...))`、`C26=ABS(C25-I25)`、`I26` amount in Chinese uppercase、`B28:C33`/`F28:G33` summary array formulas.

### B. The 28 expense accounts

Raw materials, material costs, processing, design and testing, outsourced R&D, inspection, intellectual property, equipment commissioning, equipment maintenance, other R&D, fixed assets, repairs, transport, travel, local transport, employee benefits, business entertainment, office supplies, rent, utilities, insurance, consulting services, cloud services, exhibitions, meetings, advertising, commissions, other.

### C. Reference documents

- `PLUGINS.md`: the three-layer model of skill / agent tool plugin / client card; per-tenant capability socket; tokens must not reach the agent.
- `MULTIUSER.md`: one Linux account, dsh process, and `DSH_HOME` per tenant; V-Office capability pattern.
- `skills/voffice/SKILL.md`: how a skill CLI uses a capability socket.
- `packages/skill/skill-office/assets/office/SKILL.md`: openpyxl conventions.
- V-Lens: `backend/app/routers/mcp.py`, `backend/app/routers/invoices.py`, `backend/app/services/reimbursement_service.py`.
