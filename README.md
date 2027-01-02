# JFM Platform (V23.12, Ionic, Angular and Supabase)

The scalable rebuild of the JFM Property Platform. Standard for every project: **Ionic, Angular, Supabase, TypeScript**.

From 8 Dec 2026 every new feature goes into this app only. V13 (nai-jet.vercel.app) is frozen: it stays live for staff until this app does everything V13 does, then it is switched off.

## What is in this first build (V14 alpha 1)

* Sign in, with a built in demo when no database is connected.
* Portfolio: buildings, units, open and overdue works, needs attention.
* Each building: Overview, Works, Accounts (budget and arrears; leaseholders see their own balance and share), History.
* Works: add, search, tick off, move through the stages with a Check your work step, checklist, notes, full history of who changed what.
* My tasks: personal tasks only you see, grouped Overdue, Today, This week, Later, Done.
* Leaseholders and tenants see their own building only. Tenants never see money.
* Works on phones, tablets and computers. iPhone and Android apps through Capacitor.

## Added in V14 alpha 2

* Building facts on Overview: last accounts issued, last health and safety assessment, last fire risk assessment, last site inspection.
* Site tab: site information and an asset register (service intervals, overdue flags, Serviced, Create task, PDF).
* Calendar tab: maintenance calendar of asset services, compliance, key dates, works due and inspections; add planned maintenance.
* Compliance tab: register with Record renewal, Create task and PDF.
* Site inspection tab: the 25 check SOP, photos or video on issues, issues become works, passed works close; records download as PDF only; each issue can be assigned.
* Documents tab: records with who can see them, and upload a survey or report (PDF, text or pasted) to turn each issue into a work after checking.
* Works: a responsible person, checklist steps with an owner and due date (the owner is notified), notes with a file attached, files on every work.



| Part | What it is |
| --- | --- |
| `supabase/migrations` | The database: proper tables, row level security, an activity log written by the database itself |
| `supabase/seed.sql` | The same fictional demo data as V13 |
| `supabase/tests/rls.test.mjs` | Over 700 checks that each person sees only what they should (`npm run test:db`) |
| `scripts/demo-users.mjs` | Creates the demo sign ins in a real Supabase project |
| `src/app/core` | Session, access rules, and the data layer: `SupabaseApi` (real) and `DemoApi` (demo) |
| `src/app/pages` | Login, menu, Portfolio, Building, My tasks |
| `src/app/shared` | Task card, task form, task detail, formatting |

Every row in the database belongs to an organisation (company), so the same database can run JFM and, later, every PHM company, each seeing only their own data.

## Added in V14 alpha 10

* Works: @mentions in notes (the person is notified), repeating works (the next one is created when one is completed), a reference on every work with a duplicate warning, and "Who is responsible" on a new work.
* Period filter (7, 30, 90 days, this year, all) on works, history, inbox, inspection, compliance and documents. Works download as Excel.
* Assignment reminders: a reminder after 24 hours, an urgent flag to managers after 48 hours, run by the database every 15 minutes.

## Added in V14 alpha 11

* Budget headings: tap a heading for budget, spent, committed on orders, waiting for approval, remaining after orders, forecast at the current rate, per flat, spend brought over from earlier records, its invoices and orders, earlier years, and "This heading, Excel".
* Leaseholders tap a heading to see what was spent of the budget, their share, and the approved invoices behind it. Nothing awaiting a decision is shown.
* Upload accounts: download this year's accounts, edit Budget, Actual or the reserve fund, upload it. The file is checked (right building, right year, real headings, amounts of 0 or more), every change is listed before anything is saved, an older download is flagged, and every version is kept with Restore.
* Direct Debit: leaseholders press "Yes, I would like Direct Debit"; staff see the count and the list.
* Purchase orders are emailed to the contractor from the building inbox when issued (straight away, or once approved).
* Mail merge letters can also be emailed to each person from the building inbox.
* Portfolio: All buildings accounts, Excel, and All works, Excel.

## Added in V14 alpha 12

* Overview: key dates (add, make a task, done rolls a yearly date to next year) and leases under 80 years.
* Portfolio: key dates within 14 days and compliance to fix under Needs attention, key dates in the next 60 days, and Compliance, all buildings PDF.
* Documents list PDF (staff and residents, each seeing only what they may), People Excel (every detail, fire list, short leases).
* Notices can also be emailed from the building inbox. My clients shows a badge for contracts renewing within 60 days.
* Team: changes save straight away with Undo for 6 seconds.

## Added in V14 alpha 13: the last of V13

* Sign in: slide to verify, lockout for 30 seconds after 5 wrong tries, "Hello Kadri! Ready to work?". Version shown on sign in and in the menu.
* Settings: sound and vibration, and "Allow vibration?" asked once on phones.
* Master admins (Marc, Naim) view the platform as any account with that account's own access, and switch back in one tap (edge function `view-as`, every switch logged).
* Interface polish: glow on hover (or nearest card while scrolling on a phone), sliding highlights, lists slide into place. Reduce motion turns it off.
* Site inspection: new photos and videos wait with thumbnails, remove one or Discard all, Confirm upload and move on jumps to the next unchecked item; finishing is blocked while any are waiting.
* My tasks: move the due date (+1 day, +3 days, +1 week, or a calendar), and reminders (in 1 hour, this evening, tomorrow morning, on the due date, or any time), sent to the bell once by the database every minute.
* Legal tab: Section 20, arrears recovery, insurance claims, lease queries and disputes, with stages, notes, next action and history. Section 20 drafts the notice to every leaseholder in the building inbox.
* Email templates in the building inbox (Works update, Arrears reminder to those in arrears, Section 20 notice to all owners, General notice).
* Update everywhere on a work: stage, the message residents read, who sees it, and an email to every leaseholder, in one confirmed step.
* Residents are told when their report is being handled, under Updates for you.
* Integrations page: what is connected and what is still to come. Email to tasks can use Claude (edge function `draft-tasks`).
* Offline and "Not shared yet" bars. Today's date follows the server clock if the device clock is more than 5 minutes out.
* Team: type to add people or buildings, with arrow keys, Enter and Escape.

## Added in V14 alpha 14: the V13 look, sound and Outlook connect

* The V13 look throughout: Public Sans and Montserrat, V13 colours in light and dark, the 250px charcoal sidebar with red counts (Inbox, My tasks, each building), Sync activity, Version, User settings at the bottom.
* V13 page heading: big title, a summary line, Go to, Reset demo and Sign out, the round bell top right, and the "Not shared yet" and "This device only" boxes.
* V13 sign in page: the charcoal side, Show password, Keep me signed in on this device, Forgot password (a reset email on the live version), Demo accounts, and the full screen "Hello Kadri! Ready to work?" welcome.
* Portfolio as on V13: Buildings, Units, Open works, Arrears, then Needs attention (tagged Works, Compliance, Accounts, Overview, each with Open) beside Key dates in the next 60 days.
* Building tiles Units, Open works, Arrears, Reserve fund; underline tabs; soft green buttons; V13 work cards with the round tick, progress bar and Details; the work opens on the right beside the list on wide screens.
* User settings as on V13: a list with coloured icons (Phone app and alerts, Away and cover, Outlook, Notifications, Sound & haptics, Appearance, Accessibility, Your details), switches and a Back button.
* Sound: V13's soft chime and a buzz when an action is confirmed, new work arrives or a reminder is due, and V13's pop up tick ("Email sent", "Task created", "Task done"); Pop-ups can be turned off.
* Outlook connect as on V13: Microsoft comes back to the site's root and the app opens Inbox; "Live · read only", Connected as, Latest 25 emails, Unread and Task created marks, Read full email, Open in Outlook, an expired sign in asks to connect again, and Connect or Disconnect from User settings. Email to tasks uses V13's rules (flat and building picked out, thanks listed as no work needed).
* Sync activity page: every change across your buildings, filter by area.

## Added in V14 alpha 15: the task manager and finance system (instead of Asana and Blockman)

* Every works and money save waits for the database to confirm it, then shows "Confirmed live" with the change and the exact database time to the second. No confirmation within 8 seconds shows an amber warning (`src/app/shared/live.ts`).
* Sealed change record (`20261209000010_live_ledger.sql`): each activity entry gets a number and a SHA 256 seal over the entry before it. Edits and deletes are blocked by a trigger. `verify_ledger()` checks the whole chain (CEO and senior managers), from Sync activity.
* Sync activity: old and new value per field, exact time, record number, Money and Works filters.
* Check your work on every money action.
* People always read back their own changes; personal task history stays private.

For Outlook on the live site, add the site address with a trailing slash (for example https://your-site.vercel.app/) as a Single page application redirect in the Microsoft app registration.

## Set up the database (the same Supabase project as V13)

V14 adds its own tables beside V13's and never touches V13's `records` table or V13's storage.

1. Easiest: add the repository secret `SUPABASE_DB_URL` (Session pooler connection string), then GitHub, Actions, Set up V14 database, Run workflow, type SETUP. Or in Supabase: SQL Editor, run the files in `supabase/install_parts` in order (01 to 59), each in a new query. Each is about 12,000 characters so it copies reliably on a phone, runs as one step, and ends by showing "Part N of 18 done". Together they create every table, rule and function, the demo data and the demo sign ins (kadri, dana, alex, naim, marc, password jfm2026). `supabase/install_v14.sql` is the same in one file, for a computer.
2. Optional, for email sending, Add employee, View as and AI drafting: deploy `supabase/functions` with the Supabase CLI and add the secret `ANTHROPIC_API_KEY`.
3. The URL and anon key are in `src/environments/environment.ts`. `npm start` uses them, so it opens the live trial database; `npm run demo` runs the same app with no database. `npx ng build --configuration demo` builds the demo with no database (Plan C).
4. After changing a migration: `node scripts/build-install-sql.mjs` and `node scripts/build-install-parts.mjs`.

Before any real resident data: change the demo passwords, and tighten V13's open demo rules on `records`.

## Added in V14.1

* Spending breakdown under each budget heading (invoice number, contractor, works order), invoice numbers with a duplicate block.
* Contracts (`supabase/migrations/20261209000011_contracts.sql`, `src/app/pages/building/contracts.component.ts`), linked to compliance through `compliance.contract_id`. Residents never see contracts. Contracts are ended with a reason, never deleted.
* Approvals page (`/approvals`) and Insurance renewals page (`/insurance`) across all buildings. Shared approval rules in `src/app/shared/decisions.ts`.
* Calendar events open their tab and highlight the item (`src/app/shared/spot.ts`).
* Photos and video on every site inspection check.

## Added in V14.2

* Works orders (`supabase/migrations/20261209000012_works_orders.sql`): line items, quote ref, terms, invoice to, numbered from 23501 by the database. Raised from emails, works, inspections and Accounts with `src/app/shared/raise-order.component.ts`; PDF in JFM's layout in `src/app/shared/works-order-pdf.ts`.
* Inspection report PDF in the Battersea Reach layout (`src/app/shared/inspection-pdf.ts`).
* Contracts and insurance PDF and Excel (`src/app/shared/contracts-export.ts`).
* Complaints (`supabase/migrations/20261209000013_complaints.sql`): residents raise and read their own, staff on the building answer, the resident's text is locked, Resolved or Closed needs a response, every step kept in a history and the resident notified.
* Notice board tab on every building (staff and resident views) and the Notice boards page (`/notice-boards`) to post to one, several or all buildings with a check step.
* Database setup from GitHub: Actions, Set up V14 database (`.github/workflows/db-setup.yml`), using the repository secret `SUPABASE_DB_URL`. It stops if V14's tables already exist.

## Added in V14.3

* `supabase/migrations/20261210000014_invoice_amend.sql`: `invoices.splits` (heading, schedule, amount), amendments while awaiting approval with a required `amend_note` and a locked `amend_log`, approval adds each part to its own heading, `building_spend` returns parts with schedule. Every invoice needs `po_id`. `purchase_orders.retro` and `retro_inv` for orders raised retrospectively.
* `supabase/migrations/20261210000015_contractor_portal.sql`: the `contractor` role (added to `app_role` in the core migration, so the database must be set up fresh), `profiles.contractor_id`, `contractors.details` and `workers`, `purchase_orders.schedule` and `cx_*` progress fields, `invoices.file_name`, `file_path`, `from_contractor`, the `cx_msgs` table, the storage bucket `v14-contractor-invoices`, and the functions `cx_portal`, `cx_progress`, `cx_invoice`, `cx_msg`, `cx_staff_msg`, `cx_workers`, `cx_all`. `is_staff()` now excludes contractors.
* `src/app/shared/invoice-edit.component.ts`: add or amend an invoice, split it, raise a retrospective works order. `src/app/shared/approval-detail.component.ts`: the full breakdown window in Invoice approvals.
* `src/app/pages/contractors/contractors.page.ts` (Contractors page and the contractor account at `/contractor`, guarded by `contractorOnly`) and `src/app/core/demo-cx.ts` (demo data and rules), brought in from the preview build of 10 Dec 2026.
* `invite-employee` also creates contractor sign ins tied to their company.

## Added in V14.4

* `supabase/migrations/20261211000016_schedules.sql`: building codes and unit codes unique per company (`units.unit_code`), `schedules`, `budget_lines.schedule_id`, `code`, `grp`, `reserve`, `apportionments` (each flat's percentage of each schedule, leaseholders read only their own), `unit_charge()` (a flat's share of each schedule), `import_budget()` (schedules, lines, shares and new flats in one step, keeping spend), `add_invoice_to_budget()` (each invoice part on its own schedule's line).
* `src/app/shared/budget-import.ts`: reads the platform template, the development layout (schedules across, matrix sheet) and the site layout (schedules one under another).
* `src/app/pages/building/schedules.component.ts` (panel and upload on Accounts) and `src/app/shared/charge-breakdown.component.ts` (the leaseholder's breakdown).
* The Supabase data layer reads units and apportionments a thousand rows at a time, so large developments are never cut short.

## Added in V14.5

* `supabase/migrations/20261211000017_lease_schedules.sql`: `apportionments.method` (Percentage, Fixed, Equal), `fixed`, `frequency` (Yearly, Half yearly, Quarterly) and `charged`; `unit_charge()` returns the lease text inputs, yearly charge and Q1 to Q4; `save_unit_schedules()` for Edit unit lease schedules; `import_frequency()`.
* `chargeLines()` and `quarters()` in `src/app/core/models.ts` work the same way as the database and drive statements.
* `src/app/shared/charge-breakdown.component.ts`: the MyBlockman style table and the editor.

## Added in V14.6

* `supabase/migrations/20261211000018_year_end.sql`: `buildings.ye_month`, `year_end_m()`, `year_end_for()`, `set_year_end()` (moves budget years with it). Approvals, accounts uploads and leaseholder spend use the building's own year.
* `yearEndOf(date, month)`, `yearStartOf()`, `quarterStart()` and `yeMonth()` in `src/app/core/models.ts`.

## Added in V14.7

* View as bar at the top for master admins (`src/app/pages/shell/shell.component.ts`): CEO, Kadri, Account manager, Tenant. Uses the `view-as` Edge Function; switching while already viewing restores the admin session first (`SupabaseApi.viewAs`).
* `supabase/JFM_V14.7_account_manager.sql` adds Jordan Hale, Account Manager, to a live database. `supabase/JFM_clean_setup.sql` clears a half finished V14 setup and installs from the start.

## Added in V15

* Migrations 0019 to 0022: `demands` (issue_demands, demand_preview, cancel_demand, set_landlord, set_demand_summary), `year_end_accounts` (year_end_figures, certify_year_end, issue_balancing), `push_subscriptions` and `push_config` (save_push_subscription, push_notify trigger through pg_net), `commercial_leases` (save_commercial_lease, issue_rent_demands).
* Edge Function `send-push` (Web Push with npm:web-push). Turn Verify JWT off; a master admin runs the set up from Settings once.
* `public/sw.js` is now the push service worker. Pages: `demands`, `year-end` and `commercial` components on the Accounts tab; Settings, Demands for the summary of rights.
* `supabase/JFM_V15_update.sql` moves a V14.7 database to V15.

## Added in V15.1

* Insurance renewals list the documents on each renewal task. Contractors moved off the main menu into each building's Accounts tab, searchable by name and trade, sorted by miles from the building (`src/app/shared/geo.ts`, postcodes.io, cached in localStorage `jfm_geo_v1`). Labelled works order items.

## Added in V15.2

* Migration 0023 `setup_alerts`: `notifications.link`, `setup_check()` sends CEOs an urgent reminder linking to `/settings?sec=demands` until the summary of rights is saved; trigger `setup_done` clears it. The bell shows Do it now and Later for linked notices.

## Added in V15.3

* Migration 0024 `monthly_inspections`: `inspection_check()` creates one "Monthly site inspection: <Month YYYY>" work per building, owned by the lead, due the last day of the month; trigger `inspection_done` completes it when an inspection is completed. Runs from pg_cron daily (`jfm-monthly-inspections`) and from the shell on open (`api.inspectionCheck()`).
* Site inspection banner for this month, Portfolio tile "Inspected this month" and last week reminders.
* `supabase/JFM_V15.3_update.sql` moves a V15 or V15.1 database to V15.3 (includes V15.2). 294 database checks pass.

## Added in V16: the double entry ledger

* Migration 0025 `ledger`: `ledger_entries`, `ledger_lines` (debit positive, credit negative; fund SC, RF or GR) and `ledger_periods`, all locked against update and delete. `ledger_post` refuses an entry that does not balance in every fund and dates anything in a closed year the day after it.
* Posting is automatic: a trigger `ledger_on_change` on demands, invoices, bank_tx, manual_payments, bank_accounts and buildings (reserve) calls `ledger_sync_*`, which keeps the ledger in line with the source through `ledger_set` (reverse what it holds, post the new state). Receipts are split across funds by `ledger_alloc`.
* Reports: `ledger_trial`, `ledger_journal`, `ledger_check` (funds balance, bank equals `platform_balance`, each flat equals its balance), `unit_funds`. Actions: `ledger_transfer`, `ledger_journal_post`, `ledger_close_year`, `ledger_align`.
* `invoices.fund` (SC or RF). Ground rent: `ground_rent_preview`, `issue_ground_rent` (s166: due 30 to 60 days after), `set_ground_rent_notes`; demand kind `Ground rent`.
* App: `src/app/pages/building/ledger.component.ts` on the Accounts tab; ground rent notices in `demands.component.ts`; notes in Settings; Paid from on the invoice; funds on `app-charge`. Demo: `src/app/core/demo-ledger.ts` works the ledger out from the demo's records with the same rules.
* `supabase/JFM_V16_update.sql` moves a V15.3 database to V16 and brings existing figures in as opening balances. 336 database checks pass.

## Deploy

* Live: the Nai repository (github.com/naimbernard/Nai) builds on Vercel at nai-jet.vercel.app on every push to main. Settings are in `vercel.json`.
* V13.13 is kept in `public/v13` and served at /v13/. Its Outlook sign in needs https://nai-jet.vercel.app/v13/ added as a redirect in Azure.
* `public/sw.js` hands phones that had V13 installed over to V14.
* If V14's tables are missing from Supabase, the app starts as the demo with a note (see `src/main.ts`).
* Phones: `npx cap add ios`, `npx cap add android`, `npm run cap:sync`, then open in Xcode or Android Studio.

## Plan B and Plan C

* **Plan A:** this app on Vercel with Supabase London.
* **Plan B:** V13.13 stays live at /v13/ for anything staff still need from it.
* **Plan C:** with no database, the app runs in demo mode from the same code, and all data can be exported from Supabase as SQL or CSV at any time. Nothing is locked in.

## Move order from V13

1. Works, tasks, buildings (alpha 1) ✓
2. Site inspection, compliance, documents, site, assets, calendar, building facts (alpha 2) ✓
3. People: flat details, fire list, leaseholder record (account and documents), leases, mail merge letters (alpha 3) ✓
4. Accounts: invoices and approvals, purchase orders and contractors, previous years, Excel downloads (alpha 4) ✓
5. Client account: bank import, matching, payments by hand, reconciliation, audit pack (alpha 5) ✓
6. Team and building assignment, task assignment with pop ups, notifications bell, My clients (alpha 6) ✓
7. Inbox and Outlook, email to tasks, notices, resident portal, settings (alpha 7) ✓
8. Phone app (alpha 8) ✓
9. Every smaller V13 detail (alphas 9 to 13) ✓
10. Replace Asana and Blockman: live confirmation and the sealed record (alpha 15) ✓
11. Switch off V13

## Added in V23.12: documents keep their file, budgets keep their spend

* Migration 0055 `documents_and_spend`. Private store `v23-documents`, path `<building>/<file>`, read through the `documents` row. Use `addDocument`, `attachDocument`, `documentUrl` and `removeDocument`, and `openDocument()` from `shared/open-document.ts`. Never insert a document with a path by hand.
* `import_budget()` is rewritten. Its matching rules are in `carryOn()` in `shared/budget-keep.ts` for the check screen and the demo: keep the two the same. It returns `kept`, and stops if the total spend would change.
* SQL: `supabase/JFM_V23.12_update.sql`, for a database on V23.10. It holds 0054 and 0055.

## Added in V23.11: Works and Tasks

* Migration 0054 `works_and_tasks`: `tasks.kind` (Work or Task), filled by the trigger `task_kind_rules` when it is not given. `task_is_work` turns a task into a work when an order or a quote request names it. The guess for a new one is `task_kind_guess()` in SQL and `guessKind()` in `shared/work-kind.ts`: keep the two the same.
* Use `kindOf(task)` to read it. `SupabaseApi` saves without the kind if the database has not had 0054 yet.
* `calendar_tell(ids)` tells the building's team what was added to its calendar. `DataApi.added()` calls it for every `createTask`, 2.5 seconds after the last one, so a batch is one message: callers do nothing. The calendar takes `[focus]` to open an item's month and day.

## Added in V23.3 to V23.10

* **Links to an item**: always use `openLink(router, url)` from `shared/goto.ts`, never `navigateByUrl` plus `spotlight`. The router ignores a link to the current address, so pages listen to `arrival()`. Put `[attr.data-spot]="id"` on anything a notification can point at.
* Migration 0050 `notifications_open`: `notification_go(org, person, link, body)` works out where a notification leads as it is saved. A new kind of notification should be given its link with `?tab=` and `&spot=`, or a rule here and in `core/demo-go.ts`.
* Migration 0051 `contract_quotes`: `quote_requests.kind` (Job or Contract), `terms`, `contract_id`, `new_contract_id`, `chosen_quote`; `contracts.replaced_by`; table `quote_asks`. Functions `contract_quote_create`, `quote_accept` (hands a contract to `contract_quote_accept`, never callable from the app), `cx_contracts`, `cx_quote_ask`, `quote_ask_list`, `quote_ask_decline`. Demo: `core/demo-cquotes.ts`.
* `shared/contract-services.ts` lists the usual services. `pages/building/works-orders.component.ts` is the works order list and search (`findOrders`). `pages/building/event-panel.component.ts` shows a calendar event.
* Migration 0052 `letter_files`: `letters.files`, `emails.files`, private store `v23-letter-files`. Show them with `app-letter-files`. `functions/send-email` attaches them, and sends nothing if one cannot be read.
* `invoiceSheet()` in `accounts.component.ts` builds the merged Invoices sheet. **Accounts downloads carry no names or contact details of residents**: use flat, account number and payment reference.
* Migration 0053 `price_back`: `purchase_orders.cx_offer`, written only by `cx_offer` (contractor) and `po_offer_reply` (staff) through the transaction setting `jfm.offer`; `po_rules` blocks any other change. Shown with `app-price-offer`.
* SQL: `supabase/JFM_V23.10_update.sql`, for a database on V23. It holds 0049 to 0053.

## Added in V23.2: invoice to the client

* Migration 0049 `invoice_to_client`: trigger `ab_po_invoice_to` sets `purchase_orders.invoice_to` to the client's name (the building's if none) and keeps it once set. SQL: `supabase/JFM_V23.10_update.sql`, for a database on V23.

## Added in V23.1: alerts by device

* `shared/device.ts`: `thisDevice()` (phone, tablet, computer), `isApple()`, `deviceName(ua)`. Use `thisDevice()` in any wording about a device.
* Off is kept per person and device in localStorage `jfm_alerts_off`. `prefs.phoneAlerts` is false only when no device is left. `app-alerts` input is `heading`, not `title`.

## Added in V23: one set up for every company

* Migration 0048 `company_setup`: `organisations.settings`, `company_info`, `company_save`, `approval_limit` (now per company), trigger `aa_company_words` on notifications, `setup_import`, `setup_copy`, `setup_status`, `company_first` (never callable from the app).
* `shared/company.ts`: `CO` is the company. **Never write a company's name, address or limit in the code: use `CO`, `co` in a template, or `limitText()`.** In SQL messages write JFM: `new-company.mjs` and the trigger put in each company's own name.
* `shared/setup-steps.ts` is the standard: change the steps there and in `setup_status` together. `pages/setup/setup.page.ts`, `pages/building/setup-card.component.ts`, `shared/setup-book.ts` (the workbook). Demo: `core/demo-setup230.ts`.
* `scripts/brand.mjs` runs before every build and does nothing for JFM. `scripts/new-company.mjs` makes a new company's database file, or an update in its words. `brand/` holds the neutral icons.
* `npm run test:db` also sets up a second company from nothing (`supabase/tests/new-company.test.mjs`).

## Added in V22.1: official forms (SI 2026/1190)

* Migration 0047 `official_forms`: `building_forms` (one row per building, kind and period), `future_notices` (shares fixed when given; written only by `future_notice_give` and `future_notice_void`), `forms_remind(org, day)` called by `setup_check`.
* `shared/official-forms.ts` holds the statutory wording as data. Do not reword it. After any change run `node scripts/check-forms.mjs`, which compares it with `scripts/si-2026-1190-forms.txt` (machine read text of the instrument, Open Government Licence).
* `shared/official-pdf.ts`: `formsPdf` draws any form; `demandFiles` is the one route for demand downloads and picks the official form by date, use and kind; `statementNumbers` works out the statement of account from the ledger.
* `shared/form-editor.component.ts` builds the form to fill in from the same definitions. `pages/building/official-forms.component.ts` is the screen.

## Added in V22: year end accounts PDF

* `shared/year-end-pdf.ts`: `yearEndNumbers(doc)` works out every figure from the budget lines, `ledger_trial` for the year and the year before; `yearEndPdf` draws it. Draft unless there is a `year_end_accounts` row that still agrees. Button in `year-end.component.ts`.

## Added in V21.1: VAT, adjustments, payment runs, auditor

* Migration 0046 `accounts_controls`. SQL: `supabase/JFM_V23_update.sql`, for V20.4 or later (includes 0043 to 0048).
* `invoices.vat` (null = not stated). `invoices.amount` is the total to pay, VAT included. `cx_invoice(..., vat)`: `amt` is before VAT.
* `adjustments`: `adjust_raise`, `adjust_decide`, `adjust_reverse`; ledger `src_type` 'adjust', account 5800. `demand_credit_guard` stops cancelling a credited demand.
* `contractor_bank` (`set_contractor_bank`, `check_contractor_bank`) and `payment_runs` (`run_create`, `run_decide`, `run_paid`, `run_cancel`); `bank_tx.adj_id`, `bank_tx.run_id`. `log_money_step` writes history without bank details.
* `profiles.finance` 'auditor' (`set_finance`). Restrictive policy `auditor_closed` on every table not in the open list, trigger `auditor_no_write` on every table, `units_for_audit(b)` instead of `units`. **A new table must get both: add it in its own migration.** `Session.auditor()`, `Session.canEdit()`; in a building only buttons with class `vw` show.
* **Every migration that adds a function must end with the block that sets who may run each function** (see the end of 0046): Postgres lets everyone run a new function otherwise.
* Demo: `core/demo-fin211.ts`.

## Added in V21: year end from the ledger, accruals, accountant access, aged reports

* Migration 0044 `year_end_ledger`. One rule: `budget_lines.actual = brought + ledger spend` (5000, SC fund, by heading and schedule). `budget_lines.brought` is spend with no invoice or journal; trigger `budget_brought` adds any change to `actual` to it unless the session setting `jfm.spend` is `on`. `ledger_lines.schedule` is new.
* `ledger_spend(b, ye)` (internal), `year_end_figures` (now from the ledger), `year_end_check` (`problems` block, `notes` advise), `year_end_ok`, `certify_year_end` and `issue_balancing` (both refuse on problems; issuing also refuses if figures moved since certifying), `spend_locked_to(b)` (closed, or balancing issued), `ledger_accrual`, `ledger_journal_post` (posts to the budget line too).
* Accounts 1150 Prepayments and 2050 Accruals. Invoices post to the ledger on `invoices.date`. RF invoices do not touch the budget.
* `profiles.finance = 'accountant'` through `set_accountant` (CEO or admin; guarded by trigger `profile_finance_guard`), `is_finance_lead()`, `session.finance`.
* App: `aged.component.ts`, accrual form in `ledger.component.ts`, check panel in `year-end.component.ts`, Team page. Demo mirrors the rules in `demo-api.ts` and `demo-ledger.ts`.
* Migration 0045 `lock_functions`: execute revoked from public and anon on every function except `privacy_public`; default privileges changed to match. New functions for signed in people need an explicit `grant execute ... to authenticated`. Tests run with Supabase's default privileges.
* SQL: now part of `supabase/JFM_V23_update.sql`.

## Added in V20.10: alerts with the screen off

* Migration 0043 `push_health`: `push_subscriptions.last_ok_at`, `last_error`, `last_error_at`, `tested_at`; `push_call(payload)` (internal, the only route to the function, 15 s timeout); `push_notify` uses it; `push_test(ep, wait)`; `push_status()` (ready, own devices, totals for admins). SQL: included in `supabase/JFM_V21_update.sql`.
* `supabase/functions/send-push/index.ts`: answers at once and delivers through `EdgeRuntime.waitUntil`, urgency high, VAPID subject is the site address, records success and failure per device, handles `test_id`. Redeploy with Verify JWT off.
* `shared/alerts.ts` (`Alerts` service: state, on, off, test, setup, self repair) and `shared/alerts-panel.component.ts` (`app-alerts`; `[prompt]="true"` is the bar in `app.ts`). Used in Settings and the contractor portal.
* `public/sw.js`: icon, badge, vibration, `renotify`, urgent alerts stay. `icon-192`, `icon-512`, `icon-180`, `badge-96` and a JFM `favicon.ico` added to `public` (they were missing).

## Added in V20.9: contractors across several buildings, contractor menu, dark mode fixes

* Contractor portal (`portal.page.ts`): building picker above the tiles when a contractor works on more than one building. `bFilter` signal; `bList` computed (building name, open jobs, quotes to price, unpaid invoices). `orders`, `quotes` (from `quotesAll`), `invs` and every tile, tab count and list follow the chosen building. "Showing X only. Show all buildings".
* Contractor portal: the Sign out button is replaced by a lime "Menu" button: name and company, Appearance (Device, Light, Dark, saved to the profile), Phone alerts, Your company and insurance, Privacy notice, Sign out.
* Site inspection monthly banner uses `--good` / `--warn` colours, so it is green or amber in dark mode, not white.
* `v13.scss` defines `--success`, `--ok-bg`, `--danger`, `--surface-2` and `--head` in light and dark (they were used but never set).
* `angular.json`: component style budget 20 kB warning, 32 kB error.
* Contractor quotes: `qLive` (open requests, plus accepted quotes until `hasOrder`, matched on `purchase_orders.quote_ref`), `qPast` (not chosen or cancelled, behind `showPast`).
* `v13.scss`: one rule for every count badge (`.bell ion-badge`, `.bell > b`, `.badge`, `.cbadge`, `.cb`, `.tabs button > b`) using flex centring and `text-box: trim-both cap alphabetic`; cards with an open `app-typeahead` get `z-index: 30`; checked segment colour in dark mode.
* Integrations page lists only Outlook, email sending and the drafting service.
* No database change.

## Added in V20.8: no grey saving strip

* `shared/live.ts`: the grey "Saving…" strip is removed; green "Confirmed live" and the amber warning stay. No database change.

## Added in V20.7: no reload loops

* `Updates`: no reload on `VERSION_INSTALLATION_FAILED`; `guard()` (sessionStorage `jfm_upd`) allows one reload per target version, then unregisters workers and clears caches, then stops with the `stuck` bar. `ngsw-config.json` excludes `/sw.js` and `/version.json`.

## Added in V20.6: instant own actions, rows from the live feed, release broadcast

* Optimistic updates with rollback: building page `tick` (applied in the alert button handler), my tasks `tick`, task detail `setStage` (handler), `tickStep`, `addNote` (temp note replaced when the real one arrives).
* `onChange` info now carries `rows` (new records, or old ones with `_deleted`); batching 30 ms. Building page `applyTasks`, task detail `applyRows` (tasks, task_steps, task_notes) before the confirming reload.
* `DataApi.onRelease` (Supabase broadcast channel `jfm-release`): each client announces its version on joining; others check version.json at once. `Updates` polls every 30 s.

## Added in V20.5: one service worker, uncacheable version check

* `public/sw.js` now `importScripts('./ngsw-worker.js')` and adds the push handlers; `provideServiceWorker('sw.js')`; `subscribeClosedAlerts` reuses the existing registration. Never register a second worker at `/`.
* `scripts/write-version.mjs` (npm `prebuild`) writes `public/version.json`. `shared/updates.ts` (`Updates`, started in `app.ts`) checks it with `cache: 'no-store'` every 60 s, on focus, visibility and online, plus `SwUpdate` events; reloads at once when idle, otherwise shows a bar and reloads when typing stops.
* `vercel.json`: `no-cache, no-store, must-revalidate` on every page address, index.html, sw.js, ngsw-worker.js, ngsw.json and version.json.
* `SupabaseApi.onChange`: if the channel errors, times out or never subscribes within 15 s, every screen refreshes every 20 s until it is back.

## Added in V20.4: everything live

* Migration 0042 `live_everywhere` adds every remaining table screens read to the `supabase_realtime` publication.
* `SupabaseApi.onChange(cb)` listens to 57 tables on one channel, batches events for 120 ms and calls `cb(table, { b: building ids or null, ids })` once per table; it also sends `all` after a reconnect, coming back online, or 30 s hidden.
* `shared/fresh.ts`: `serial(this, 'load')` (every live screen: no overlapping loads, the last call always runs) and `concerns(info, buildingId)`. Building page reloads only for its building and tables; task detail only for its work; shell recounts only for counted tables (1.2 s debounce) and reloads on account change.
* `ngsw-config.json` `navigationRequestStrategy: freshness`; the shell takes a new version found in the first 20 s without asking.
* Demo: another tab's save is read when it has arrived (BroadcastChannel plus storage check).

## Added in V20.3: open any works order, polls for leaseholders only

* `shared/approval-detail.component.ts` now serves any order, not only those waiting: input `invoices`; contractor progress, visit, sign off, job done, `cx_photos` (opened with `api.cxFile`), invoices against the order (`api.cxInvoiceFile`) and `cx_updates`. Opened from the Accounts order list (`openPo`, Details and files) and the task detail Works orders list.
* Migration 0041 `polls_leaseholders`: every poll set to Leaseholders, trigger `polls_leaseholders` keeps it so, `poll_create` ignores the audience and tells only leaseholders with a flat. The poll form has no audience choice; tenants do not get `app-polls`.
* SQL: `supabase/JFM_V20.3_update.sql` covers 0036 to 0041.

## Added in V20.2: budget alerts on approval

* Migration 0040 `budget_alerts`: `add_invoice_to_budget` (called once by `invoice_rules` on approval) now tells the team through `building_team_tell`: one line per approval with each heading's amount, used of budget and %, flagged when it first passes 80%; an urgent "Over budget" alert when a heading first goes over 100% (reaches CEO and senior managers). Link `/buildings/<id>?tab=accounts`. Demo: the same in `DemoApi` invoice approval.
* SQL: `supabase/JFM_V20.2_update.sql` covers 0036 to 0040 (replaced by the V20.3 file).

## Added in V20.1: contractors say when an invoice is paid

* Migration 0039 `cx_paid`: `invoices.cx_received_on`, `cx_received_at`; `cx_paid(inv, d)` (contractor only; Approved becomes Paid on that date, Awaiting approval is noted and JFM is told urgently to approve); `cx_invoice_news` no longer tells a contractor about a payment they reported; `cx_portal` returns `cx_received_on`.
* App: contractor portal "Been paid?" banner, payment cards with the green button and paid on date, Invoices tab count; insurance cover shown as money. Demo: `core/demo-cx201.ts`.
* SQL: `supabase/JFM_V20.2_update.sql` covers 0036 to 0039 (replaced by the V20.2 file), for a database on V19.7 or later.

## Added in V20: residents' portal and data protection

* Migration 0037 `resident_portal_v20`: `building_private` (staff only site keys access, alarm, meters, stopcock, notes; trigger `building_site_private` moves them out of `buildings.site` on any write; `set_building_info` returns them to staff; `cx_portal` reads access from it), `buildings.resident_info` with `set_resident_info` (refuses codes), `detail_requests` with `my_details()`, `detail_request()`, `detail_decide()`, `detail_confirm()`.
* Migration 0038 `privacy`: `privacy_notice` (per company, versioned, draft flag), `profiles.privacy_version`, `privacy_get`, `privacy_accept`, `privacy_set` (CEO or admin), `privacy_public` (anon). New companies get the draft by trigger.
* App: `pages/building/resident-home.component.ts`, `resident-info.component.ts`, `my-details.component.ts`; Information for residents on the Site tab; Detail changes on People; `shared/privacy-gate.component.ts` in the root (`app.ts`); `/privacy` page; Settings, Privacy notice. `SupabaseApi.buildings()` merges `building_private` for staff. Demo: `core/demo-res20.ts`.
* `.github/workflows/deploy-functions.yml` and `db-update.yml`.

## Added in V19.8

* Migration 0036 `maintenance_wording`: `complaint_rules` writes "Maintenance issue raised", "New maintenance issue at" and "Your maintenance issue". The UI calls complaints maintenance issues; table and function names are unchanged.

## Added in V19.7

* Migration 0035 `portfolio_notice_files`: `can_see_building` lets every staff member (not residents or contractors) see every building in their organisation; `notices.files` (up to 5, paths under `<building id>/`, staff only, trigger `notice_files_check`) and the `v19-notice-files` store. `src/app/shared/mine.ts` (`isMine`) splits My buildings and All buildings in the shell, Portfolio (`scope`) and Notice boards. Accounts tiles open panels (`panel`, `arrearsRows` from `api.demands`); `excel()` adds the Building, Budget detail, Flats sheets and full columns. `api.noticeUpload`, `api.noticeFile`.

## Added in V19.6

* Contractor account redesign in `src/app/pages/contractors/portal.page.ts` (same API calls). New `src/app/shared/when-picker.component.ts` (`app-when`, two way `value` as 'YYYY-MM-DDTHH:mm' local) and `src/app/shared/ico.component.ts` (`app-ico`). No database change.

## Added in V19.5

* Migration 0034 `notification_spots`: trigger `notification_spot` adds `?tab=quotes&spot=<request>` or `?tab=reports&spot=<report>` to notification links; `resident_report_spot` fixes report links after insert. `quote_accept` now moves the linked work to stage 3 (issued) or 2 (awaiting approval), adds a task note, and creates a work when the request had none (returns `task`, `made_work`). The bell navigates and calls `spotlight()`. After accepting, `app-quotes` asks What next and emits `go` (`accounts` with the order id, or `works`); `app-accounts` input `focusPo` opens the order's heading and spotlights the order. Task detail lists works orders.

## Added in V19.4

* Migration 0033 `quote_visits`: `quotes.duration`, `visit_at`, `visit_note`, `visit_ok`; `cx_quote_visit(q, at_, msg)`, `quote_visit_reply(q, ok, msg)`; `cx_quote_submit` gains `takes`. UI in the contractor Quotes tab and the staff Quotes tab.

## Added in V19.3

* Get quotes beside Raise works order in the work detail. The shell listens to `SwUpdate.versionUpdates` and checks every 5 minutes and on focus; on VERSION_READY it asks to reload.

## Added in V19.2: Quotes tab

* `app-quotes` moved from the Accounts tab to its own building tab `quotes`; `?tab=quotes&quote=<work id>` opens the form for that work (input `forTask`). Get quotes on the work detail and on Reports (BR). The component loads contractors itself.

## Added in V19.1: blocks

* Migration 0032 `blocks`: table `blocks` (per building, unique name), `units.block_id`, `assign_block(b, flats, blk)`, `my_block()`, `blocks_ok()`. `key_dates.blocks`, `notices.blocks` and `tasks.blocks` hold block ids; `key_date_tell`, `resident_calendar`, the `notices_read` policy and `resident_works` filter on the resident's block. V19 events shared by schedule are set back to Staff.
* App: `src/app/pages/building/blocks.component.ts` on the People tab; block choice in the calendar, notices and the new work form. Demo: `seedBlocks` in `demo-rmc19.ts` (Saffron Square has Blocks A, B and C).

## Added in V19: RMC accounts and a shared calendar

* Migration 0030 `rmc`: `rmc_access` (per building: company, `perms` jsonb), `rmc_members` (profile, building, position, active), `rmc_comments`; functions `rmc_settings`, `rmc_set_access` and `rmc_member_add`/`rmc_member_active` (CEO or admin only, `is_ceo_level()`), `rmc_portal()` (returns only the sections the access allows), `rmc_thread`, `rmc_comment_add`, `my_rmc()`, `rmc_can()`. An RMC account is a `leaseholder` profile with no flat; `poll_vote` now needs a flat. Trigger `rmc_request_check` on resident_reports.
* `supabase/functions/invite-employee` creates RMC accounts when called with `rmc_building` (CEO or admin). Redeploy it.
* Migration 0031 `calendar_share`: `key_dates` gains `ends`, `details`, `audience` (Staff, All residents, Leaseholders), `blocks` (block ids from V19.1), `po_id` (an accepted works order, once), more kinds; triggers `key_date_rules` and `key_date_tell`; `resident_calendar(b)`.
* App: `src/app/pages/rmc/rmc.page.ts` (route `/rmc`, guard `rmcOnly`; `signedIn` sends RMC accounts there), `pages/building/rmc-settings.component.ts` (Overview), `shared/rmc-thread.component.ts` (work detail), calendar sharing and accepted jobs in `calendar.component.ts`, `pages/building/resident-calendar.component.ts`. Demo: `src/app/core/demo-rmc19.ts` (sign in `saffron.rmc`).
* `supabase/JFM_V19_update.sql` moves a V18.1 database to V19.

## Added in V18.1: flats involved in a work

* Migration 0029 `work_flats`: `work_flats` (task, flat, can_comment) and `work_comments` (one private thread per flat), read and written only through `work_flat_set`, `work_flats_list`, `work_thread`, `work_comment_add`.
* `tasks_read` no longer lets residents read tasks (or their notes, steps and files). Residents get works through `resident_works(b)`, which returns public fields only plus `my_flat` and `can_comment`. `SupabaseApi.tasks()` calls it for leaseholders and tenants.
* App: `src/app/shared/work-flats.component.ts` in the work detail (staff manage flats and reply; residents see their own conversation) and in the report tracker. Demo: `flats181` in `src/app/core/demo-res18.ts`.

## Added in V18: the residents' portal

* Migration 0028 `resident_portal`: `resident_reports` (ref BR1001 onwards, category, location, urgency, photos in the `v18-resident-reports` store, status, response, task_id, history; trigger `resident_report_rules` alerts the team through `building_team_tell` and the resident at each step), `polls` and `poll_votes` with `poll_create`, `poll_vote`, `poll_close`, `poll_list` (results to residents only after voting or closing).
* App: `src/app/pages/building/reports.component.ts` (staff Reports (BR) tab with Already in hand linking, resident Report an issue tab with the tracker), `polls.component.ts` on the notice board. Demo: `src/app/core/demo-res18.ts`.
* `supabase/JFM_V18_update.sql` moves a V17.1 or V17.2 database to V18.

## Added in V17.1: quote requests

* Migration 0027 `quotes`: tables `quote_requests` (ref Q1001 onwards, status Open, Awarded or Cancelled) and `quotes` (one per contractor per request: Invited, Submitted, Declined, Accepted, Not chosen). Row level security through `quote_req_staff` and `quote_req_mine`, so contractors see only their own quotes.
* Functions `quote_request_create`, `quote_invite_more`, `quote_list`, `quote_accept` (raises the purchase order from the quote, with its lines and `quote_ref`), `quote_cancel`, `cx_quotes`, `cx_quote_submit`, `cx_quote_decline`. Both tables are on realtime.
* App: `src/app/pages/building/quotes.component.ts` in the Accounts tab (above Purchase orders); a Quotes tab in `portal.page.ts`. Demo in `demo-cx17.ts` (`quotes17`).
* `supabase/JFM_V17.1_update.sql` moves a V17 database to V17.1. 386 database checks pass.

## Added in V17: the contractor account

* Migration 0026 `contractor_v17`: new columns on purchase_orders (`cx_visit`, `cx_declined`, `cx_photos`, `cx_signoff`, `cx_nudged_at`) and `notifications.emailed_at`. Functions `cx_decline`, `cx_book`, `cx_add_file`, `cx_done`, `cx_compliance`, `cx_reassign` (staff), `cx_checks` (24 hour reminders and 30 day expiry warnings, pg_cron `jfm-contractor-checks` and on open); `cx_progress`, `cx_invoice` and `cx_portal` rebuilt; trigger `cx_invoice_news` tells the contractor about approval, rejection and payment; `push_notify` also calls send-push for contractors with an email.
* `supabase/functions/send-push/index.ts` emails contractors through Resend when RESEND_API_KEY and MAIL_FROM_DOMAIN are set.
* App: `src/app/pages/contractors/portal.page.ts` (route `/contractor`) replaces the old portal; the staff page (`contractors.page.ts`) shows visits, photos, sign off and declined jobs with Send to this contractor; visits on the building calendar. Demo: `src/app/core/demo-cx17.ts`.
* `supabase/JFM_V17_update.sql` moves a V16 database to V17. 366 database checks pass.
