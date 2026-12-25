# Reimbursement mail assistant (v1)

English | [中文](README.zh.md)

Connects the existing reimbursement skill, the openmail mailbox skill, and V-Office delivery: a claimant completes a reimbursement in conversation and can optionally email it to finance; finance collects submissions in batches from their own mailbox, validates them, generates a summary workbook, and marks them as booked or returned. All mail reading and sending still requires the user's approval in Mail; the scripts never bypass openmail and never use custom SMTP.

## Components

- `scripts/reimbursement.py`: adds `mail` (generate a review summary and an openmail draft request), `delivery` (record delivery method, target, and version), export versions with `superseded` markers, and mail/finance configuration on top of the existing `init/add/update/fill/discard/reopen`.
- `scripts/finance.py`: finance-side `collect` / `inspect` / `verify` / `mark` / `list` / `summary` / `reply`; reuses the field validation rules of `fill_form` and `reimbursement` instead of implementing another recognition engine.
- `scripts/mailbridge.py`: locates the installed openmail command and pipes JSON; it never reads or prints authorization configuration or tokens. `sender_status()` uses `accounts:prepareSend` to distinguish bridge availability from a ready sending mailbox and preserves openmail error codes (including `configuration_required`).
- `send-mail` (`reimbursement.py` subcommand) + openmail `reimbursement:send` (`scripts/openmail/agent.mjs`): the default text-confirmed send path (used uniformly whenever openmail is available and `mail_available: true`, without a desktop popup; use `--payload` + `draft:send` only when the user explicitly asks to review in Mail). The agent first runs `mail` to preview, shows the sender/recipient/subject/amount/attachments in text, and after the user replies "send" calls `send-mail --app <ID> --version <version>`. It reuses the signed-in mailbox and underlying send interface of desktop Mail (no desktop review window and no password re-entry), records `delivery --method email status=sent` on success, and guards against duplicate sends of the same version (`already-sent`), stale versions after changes (`version-changed`), and missing recipients (`recipient-required`). The desktop App must stay running with Mail signed in; the `--payload | openmail` popup flow remains only as a fallback when the user explicitly requests review in Mail.
- `scripts/openmail/agent.mjs` (repository `scripts/openmail/agent.mjs`): adds the `reimbursement:collect` action, which lists messages, reads details, and downloads attachments within one Mail approval; attachment types and content are treated as untrusted data by the caller. The `q` subject keyword is filtered by the bridge client with cursor pagination, without relying on server-side IMAP Chinese search. `accounts:prepareSend` returns `configuration_required` when no mailbox account is usable; otherwise it returns `choose_sender` and the `accounts` list.
- `scripts/openmail/preview.js`: the Mail review card shows the sender directly with no dropdown for a single account; with multiple accounts it keeps the dropdown and preselects the configured account.
- `SKILL.md`: conversation flow and red lines for Desktop and Web agents, including manual delivery and manual reply branches when openmail is unavailable.

## Environment dependencies

- Python 3.10+ with `openpyxl` installed (inherited from the existing reimbursement skill).
- v-harness Desktop includes openmail / CitrusMail (the mailbox entry is below New Session in the sidebar), and both claimant and finance mailbox accounts have been added in Mail.
- Local recognition requires V-Lens; cloud recognition requires a model that can read images/PDFs; railway ticket parsing optionally uses `pdfdetach`, and PDF text extraction optionally uses `pdftotext`.
- V-Office delivery reuses the existing `skills/voffice` skill.

## Binding roles and default configuration

Configuration is stored in `$DSH_HOME/reimbursement.json` (default `~/.dsh/reimbursement.json`); see `assets/reimbursement.config.example.json` for an example. Bind it once with a command in conversation and later runs use it by default:

```bash
python3 skills/reimbursement/scripts/reimbursement.py config \
  --mail-to finance@example.com \
  --mail-account me@example.com \
  --mail-subject-template '费用报销单-{applicant}-{date}' \
  --mail-body-template $'{applicant} 的《费用报销单》请查收。\n部门：{department}\n类别：{category}\n明细：{rows} 笔，合计 ¥{total}\n单据编号：{app}\n版本：v{version}\n附件：报销单及原始发票（共 {materials} 份）' \
  --finance-account finance@example.com \
  --finance-folder INBOX \
  --finance-subject 费用报销单 \
  --finance-limit 10
```

- `mailTo` / `mailCc` / `mailAccount`: default recipient, CC, and sending account when the claimant emails; `--to` / `--cc` / `--account` override them for one run.
- `mailSubjectTemplate` / `mailBodyTemplate`: subject and body templates supporting `{applicant}` `{department}` `{category}` `{rows}` `{total}` `{app}` `{version}` `{materials}` `{date}` `{date_compact}`. When unset, `--subject` / `--body` are required; company subject rules are never hard-coded.
- `financeAccount` / `financeFolder` / `financeSubject` / `financeLimit`: mailbox account, folder, subject keyword, and per-run limit for finance collection. When unset, `collect` fails with `config-required` instead of scanning silently.
- Passwords and client authorization codes are entered only in the Mail UI; scripts and conversations never store them.

## Full demonstration run

1. The claimant uploads invoices or starts a reimbursement in conversation, then generates the xlsx through the existing `init` → `add` → `update` → `fill` flow. `fill` outputs `version`, `previous_version`, `sent_before`, and `resend_required`; older exports are marked `superseded`.
2. When the user only asks to generate/upload to V-Office/deliver locally, skip the mail flow and record only local or V-Office delivery (`delivery --method local|voffice`).
3. When the user explicitly asks to send to finance:
   - Run `reimbursement.py mail --app <ID>` to get a confirmation summary without base64 (including `mail_available`, `mail_bridge_available`, and `sender_ready`), and show the sending account, recipients/CC, subject, body, attachment list, total amount, and warnings in conversation. `mail_available: true` requires the bridge to exist and `accounts:prepareSend` to confirm a ready sending mailbox (and if `mailAccount`/`--account` is configured, it must be in the account list).
   - With `mail_available: true` (bridge available and sending mailbox ready): after user confirmation, run `reimbursement.py mail --app <ID> --to <mailbox> --payload | <openmail command>` to create a draft, then call openmail `draft:send`; the Mail review card shows the reimbursement form and original invoice previews, and the user selects the sending account and clicks send in Mail; record the result with `delivery --app <ID> --method email --target <recipient> --status sent|cancelled|failed --version <version>`.
   - With `mail_available: false` (Web / IM without openmail, or desktop with `mail_bridge_available: true` but `sender_ready: false`, meaning the mailbox account is not fully configured or the sending account is not in the account list): the script has already packaged the form and original invoices as a ZIP at `manual_package.zip_path`; the agent must not run the `--payload` pipe. When the bridge is available but not ready, ask the user to configure the account in Mail and preview again, or deliver the ZIP for the user to send manually; record manual delivery with `delivery --app <ID> --method local --target <manual_package.zip_path>`, not `method=email` as sent.
   - After editing a form already sent through Mail and running `fill` again, the new version is not resent automatically; running `mail` again requires an explicit recipient via `--to`, otherwise it fails with `recipient-required`. Manual delivery recorded as `local` does not trigger `recipient-required`.
4. Finance side:
   - `finance.py collect`: reads reimbursement emails and attachments from the finance mailbox in one Mail approval batch (the bridge client filters by subject keyword and `finance.py` checks the subject again before storing, avoiding missed or unrelated messages when server-side Chinese search fails), saving to `reimbursements/finance/inbox/<key>/attachments/`; only xlsx, images, and PDFs are saved, other types are skipped with a notice; prompt-injection text or links in the body only produce warnings and are not executed. Without openmail it returns exit code 2 with `code: "openmail-unavailable"` (before configuration checks, so it does not demand a bound mailbox account first); when the mailbox is not fully configured it passes through `code: "configuration_required"` (exit code 2) instead of wrapping it as a generic `mail-failed`.
   - `finance.py inspect --message <key>`: parses the reimbursement form and returns headers/rows and invoice recognition hints.
   - `finance.py verify --message <key> --fields '<json array>'` (or `--invoices-file`): validates fields, duplicate invoices, and amount consistency with invoices, writes `reimbursements/finance/out/财务汇总.xlsx`, and sets status to `待核对`.
   - `finance.py mark --message <key> --status 已入账|已退回|待核对 [--note ...]`; `finance.py list` shows status and history; `finance.py summary` regenerates the summary workbook. For locally collected data, `list`/`inspect`/`verify`/`mark`/`summary` do not depend on openmail and work on Web.
   - Optional reply: `finance.py reply --message <key> --body '...'` previews with `mail_available`; when `true`, use `--payload | <openmail command>` to create a reply draft and approve it in Mail; when `false`, give the recipient/subject/body to the user for manual reply from the finance mailbox (`--payload` returns `openmail-unavailable` without openmail).

## Test and acceptance coverage

Run from the v-harness source repository root (`scripts/openmail-smoke.test.mjs` is available only in the source repository, not in the installed skill directory; when the CitrusMail `runtime` is not built, use `--test-name-pattern` to skip cases that need the runtime):

```bash
python3 -m unittest discover -s skills/reimbursement/tests -v
node --test --test-name-pattern="reimbursement:collect|generated mail skill|accounts:prepareSend|reimbursement skill localizes" scripts/openmail-smoke.test.mjs
```

`tests/test_mail_finance.py` covers: generating xlsx does not call mail read/write interfaces; changing subjects, replacing invoices, or deleting rows creates a new version and supersedes old versions; confirmation summary (including the distinct notice when the bridge is available but the sending mailbox is not ready, and the ZIP fallback) → openmail draft → send → delivery record; no draft/send call when mail is not requested; finance batch collection, validation, summary, duplicate invoice blocking, and status tracking; prompt-injection instructions in mail bodies are treated as data with warnings and dangerous attachments skipped; missing category/subject yields candidate prompts; changed versions are not resent automatically and require an explicit recipient; without openmail, `mail` writes the manual ZIP and blocks the `--payload` pipe, and `local` delivery does not consume the emailed version; without openmail, finance `collect` returns `openmail-unavailable` before configuration checks, `reply` uses manual text, and locally collected data remains viewable; `collect` passes through `configuration_required` and filters non-matching subjects locally. Tests use a local fake openmail command to verify request protocol and logs without real mailbox accounts.

## Open questions and limitations

- The CitrusMail `messages` list/detail response fields have not been tested against a real account; `agent.mjs` and `finance.py` parse `messages/items/data`, `id/messageId/uid`, and `attachments`/`attachmentCount` tolerantly, and response fields need verification on first real mailbox use.
- Finance summary workbook column names are generated according to requirements; there is no company-specific booking template or subject mapping. Integrating with a finance system requires adding a template/export configuration.
- Invoice fields for finance validation are recognized by the model and passed in (same rule as existing reimbursement `add`); the script only checks field consistency, duplicate invoices, and invoice/form consistency, without independent OCR.
- Mail bodies receive only keyword-level injection/link warnings, not a content safety review system; the attachment allowlist is `.xlsx`, `.pdf`, and common images; other types are skipped.
- openmail single-request attachment limit is 16 MiB and batch collection total budget is 32 MiB; reimbursement mail ZIP limit is 16 MiB (40 MiB extracted, 256 entries). Over-limit cases return explicit errors instead of truncating.
- Finance `reply` only creates a draft request and does not automatically record reply delivery; sending still requires Mail approval through openmail `draft:send`.
- Recipients support configured defaults/CC, explicit addresses in conversation, and multi-select; contact search/recent-contact completion is not included in v1 (looking up contacts in openmail requires extra Mail approval; the current convention completes sender-account selection and final confirmation in the Mail review card).
- The openmail mailbox service is provided only with v-harness Desktop and is not integrated on Web / IM by default. Reimbursement `mail` and finance `reply` previews return `mail_available`; when `false`, they automatically fall back to manual paths (`mail` writes `manual_package.zip_path` for the user to download and send, `reply` outputs text for the user to reply manually), and the `--payload` pipe and finance `collect` return `openmail-unavailable` instead of a generic failure.
- The template layout follows the existing built-in template structure (worksheets, header, and row cells are defined by `fill_form`); user-uploaded templates must keep the same structure.
