# JFM Platform (V14, Ionic, Angular and Supabase)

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
| `supabase/tests/rls.test.mjs` | 159 checks that each person sees only what they should (`npm run test:db`) |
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

## Set up the database (V14 alpha 15.1: the same Supabase project as V13)

V14 is connected to V13's Supabase project (jfm-platform, `tqghdbizpcllafwxtayv`). It adds its own tables beside V13's and never touches V13's `records` table or V13's storage (`inspection-media`, `accounts-files`); V14's own files use `task-files` and `v14-accounts-files`.

1. In Supabase: SQL Editor, New query, paste all of `supabase/install_v14.sql`, Run. It runs as one step: if anything fails, nothing is changed. It creates every table, rule and function, the demo data, and the demo sign ins (kadri, dana, alex, naim, marc, password jfm2026). No service role key is needed.
2. Optional, for email sending, Add employee, View as and AI drafting: deploy `supabase/functions` with the Supabase CLI and add the secret `ANTHROPIC_API_KEY`.
3. The URL and anon key are already in `src/environments/environment.ts`. `npm run build` builds the live version; `npx ng build --configuration demo` builds the demo version with no database (Plan C, and the preview inside Claude).
4. To rebuild the install file after changing a migration: `node scripts/build-install-sql.mjs`.

Before any real resident data: change the demo passwords, and tighten V13's open demo rules on `records` (V13 lets anyone with the site read and change it).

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
