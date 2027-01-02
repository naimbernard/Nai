# JFM Property Platform: version history

**Current version: V23.12** (2 Jan 2027). Built and checked, not pushed yet: V23.11 and V23.12 go live together. Needs JFM_V23.12_update.sql (0054 and 0055), one file on top of V23.10. Live now: V23.10, at nai-jet.vercel.app since 1 Jan 2027 (Nai commit a60a01a), together with V23.1 to V23.9. The live database is V23.10 too: JFM_V23.10_update.sql (0049 to 0053) was run on 2 Jan 2027, reported by Naim at 13:41. V13.13 is the last V13 version: it stays available at nai-jet.vercel.app/v13/.

## How versions are numbered

* A whole number (V10, V11) is a major update.
* A point number (V9.1, V9.2) is a smaller update to the same version.
* Every version is saved as its own private page and in the Jfm Management project.
* GitHub (Nai repository) holds the live version. It goes live at nai-jet.vercel.app when you say push.

## Where we came from

### V2: starting prototype (before 15 Nov 2026)
* One page demo with fictional JFM buildings, users switched with a button.
* Levels: site employee, manager, resident.
* Tasks, works tracker, noticeboard, issue reporting, feedback, approvals, permissions page.
* Everything stored in one browser only.

### V3: built for a whole group (15 Nov 2026)
* Structure became PHM Group, then company, then site, so JFM is the first of 297 companies.
* Added a group admin level and a rollout page for every company.
* Integrations page listing Outlook, Asana, Blockman, Re Leased and Cortile (simulated).
* Issue reports could become tasks. Audit log added. Bugs and missing permission checks fixed.

### Research (15 Nov 2026)
* Cortile already offers a resident portal, so the platform should sit above it, not copy it.
* Core idea agreed: update once, and Asana, residents and email all get it.
* Open checks: Blockman has no public API found; Re Leased API depends on the plan.

### V4: one workspace per building (16 Nov 2026)
* Four levels: CEO, property manager, leaseholder, tenant.
* Each building has tabs for Overview, Works, Accounts, Compliance, Legal, People, Documents and Comms.
* Update once form, invoice approval with a £5,000 limit for managers, arrears reminders, Section 20 drafts, Outlook inbox, sync activity log.
* The group rollout view and the site employee level were removed.

### V5: user settings (16 Nov 2026, your own edit)
* User settings page: confirmation pop ups, sound, phone vibration, light or dark theme, reduce motion.
* Message telling people to open the file in a browser if a preview will not run it.

### V6: sign in (16 Nov 2026)
* Username and password screen with a slide to verify human check and a lockout after five wrong tries.
* Greeting after sign in, for example "Hello Morgan! Ready to work?".
* Tenants never see money. Updates and emails mentioning costs can only go to leaseholders.

### V7: master admins (16 Nov 2026)
* Master admin logins for Marc and Naim, with access to every building and approval of any amount.

### V8: shared live database (16 Nov 2026)
* Every change saves to one shared database and appears on everyone's screen straight away.
* Tasks and invoices show when they were last updated and by whom.
* Needs a free Supabase project to switch on. Steps are in SETUP.md. Until then it runs on each device only.

### V9: bell and named approvals (16 Nov 2026)
* A notification bell, visible at all times, with an unread count.
* Invoices over £5,000 are sent to a named approver, who answers Yes or No, then confirms with Are you sure.
* The person who sent it and the approver are both notified of the decision.
* Residents are told when their report is being handled.

### V9.1: positions shown (16 Nov 2026)
* Names in approvals and notifications show the position, for example Dana (CEO) or Naim (Master Admin).
* Version number shown on the sign in screen and in the sidebar.

### V9.2: short notes (16 Nov 2026)
* A note box limited to 140 characters, with a live counter, on every task and every approval.
* Notes can be added when sending for approval and when approving or rejecting, and appear in the notification.
* Everyone who can see a task or approval can read its notes, residents included for tasks shown to them.
* Notes on tasks that tenants can see cannot mention money.
* Adding a note to an approval notifies the requester and the approver.

### V10: separate inboxes and site inspections (16 Nov 2026, major)
* Two kinds of inbox, laid out the same way. The Inbox on the left is the signed in person's own email. Each building has its own Inbox tab with its own address.
* Create task from a building inbox adds it to that building's Works only. From the personal inbox it adds it to My tasks.
* New My tasks page next to Inbox: personal tasks only that person can see, with due dates, done ticks and notes.
* New Site inspection tab in every building with one standard SOP of 25 checks in 8 sections, the same for every building.
* Each check is marked OK, Issue or N/A, with a short note and photos or videos. Saved as you go, with name, position and time on every check.
* Finishing an inspection reads the results and updates that building's works only: issues become tasks (fire safety, leaks and lifts as High), repeat issues update the existing task, and open inspection tasks that now pass are closed.
* Every completed inspection is kept as a record anyone with access to the building can open.
* Photos and videos are shared through Supabase Storage once the live database is on (setup.sql updated). Until then they stay on the device that took them.
* Comms tab merged into the building Inbox tab.

### V10.1: real Outlook connection (16 Nov 2026)
* Brought in from your collaborator's version: a live, read only connection to Microsoft 365 or Outlook, using Microsoft sign in.
* Shown at the top of the personal Inbox as "Your Outlook", with the latest 25 real emails, full email text, and an Open in Outlook link.
* Each real email can become a task in My tasks or in the works of any building the person manages.
* The platform can only read the mailbox. It cannot send, change or delete anything.
* Building inboxes are still simulated.

### V10.2: fix for the blank page (16 Nov 2026)
* Since V7 the page stopped loading in real browsers and showed "This page needs to open in a web browser". A function name clashed with one the browser reserves.
* Renamed it. Every account, page, approval and inspection now tested in real Chrome as well as the simulator.

### V10.3: clearer tasks and sharing check (16 Nov 2026)
* Found why Marc did not see Morgan's Saffron Square updates: the live database was never connected (config.js on the site is empty), so every device keeps its own copy.
* A red bar now tells staff "Not shared yet" whenever the live database is not connected, and "Offline" if the connection drops.
* New task cards for building works and My tasks: a round tick to mark done in one tap, a large title, and due dates in plain words such as "Overdue by 3 days" or "Due tomorrow".
* Building works show open tasks first, with completed ones folded away. Ticking a building task marks it completed in Asana, and tapping again reopens it.
* My tasks are grouped into Overdue, Today, This week and Later, with quick due date buttons (Today, Tomorrow, Next week) and Enter to add.
* Tested in real Chrome with two people signed in at once against a stand in database: updates, ticks, reopening and new tasks reached the other person within a second.

### V10.4: check your work, and history everywhere (16 Nov 2026)
* Important buttons now open a "Check your work. Are you sure?" step that lists exactly what will happen, with Go back or Yes.
* Covers: Update everywhere, marking a building task done or reopening it, Record renewal, approving an invoice, sending an email or draft, changing a legal stage, finishing a site inspection and closing a resident report.
* Each building task shows its full History with who did what, their position and when. Residents see the same history without staff names.
* Compliance items, legal matters and invoices each have their own History.
* New History tab in every building listing every change there, newest first, filterable by area (Asana, Outlook, Legal, Site inspection and so on).
* Tested in real Chrome with two people signed in: every confirmed change and its history reached the other person within a second, and Go back left everything unchanged.

### V10.5: email to tasks, merged from your collaborator (16 Nov 2026)
* "Create tasks from email" on a real Outlook email now opens a draft window that splits the email into separate tasks, each with a title, category, priority and internal note.
* It first asks the AI drafting service on the site (/api/draft-tasks). If that is not set up, it picks tasks out with built in rules, and lists anything that needs no task (such as a thank you).
* Each drafted task can go to any of your buildings' works or to My tasks. Nothing is created until you confirm.
* The test email sent earlier gave four correct tasks (light out, leak as Critical, bin store door as High, budget copy as Low) and correctly skipped the thank you for the gate.

### V10.6: downloads, Excel and PDF (18 Nov 2026)

* Site inspection: Download Excel next to every Full record (each check, status, note, who checked it and when, photos and videos, plus the works it raised, updated or closed). Also one Excel with every inspection side by side.
* Accounts in Excel for every position: building accounts (summary, budget, invoices, arrears) for managers, CEO and admins; all buildings in one workbook from the Portfolio page; leaseholders get their own statement and service charge share. Tenants get no money downloads.
* Compliance register as PDF, per building and for all buildings, with status in colour.
* Documents list as PDF for staff and residents. Residents only see documents they are allowed to see.
* Every file says who downloaded it and when.

### V10.7: JFM brand colours (20 Nov 2026)

* Restyled in the colours of jfm-management.co.uk: charcoal sidebar and sign in panel, lime green buttons, white pages.
* Montserrat for headings, as on the JFM website. Dark mode uses the same charcoal and lime.
* PDF downloads use the same charcoal header with a lime line.
* Fixed the version label, which still said 10.5.

### V10.8: period filter, last 30 days by default (20 Nov 2026)

* A Period drop down (Last 7 days, Last 30 days, Last 90 days, Last 12 months, All time) on Accounts, Works, Inbox, Site inspection, Compliance, Documents and History, on the leaseholder's account and documents, and on the Portfolio page. It starts on Last 30 days and remembers your choice while you move between pages.
* Accounts: invoices are filtered by date, with a count and total for the period. Budget stays the full year and arrears stay today's balance.
* Works and Inbox: open works and new emails always show. Completed works and older emails follow the period.
* Compliance: anything overdue or missing always shows, plus items due within the period.
* Every Excel and PDF download follows the chosen period and says which period it covers.
* Invoices now show their date.

### V10.9: assigning tasks to colleagues (20 Nov 2026)

* Any building task can be assigned to a colleague, with an optional note. The list shows how many assigned tasks each person already has open.
* The colleague gets a pop up in the corner of the screen straight away, like a chat message, plus a bell notification. They can Accept or Decline from the pop up. Declining needs a note.
* Accepted tasks appear under "Assigned to me" in My tasks, even if the building is not theirs, and they can tick them done. The sender is told when it is accepted and when it is finished.
* If declined, the sender gets a pop up with the reason and chooses: send to someone else, take it back, or "Not my job, send to manager".
* Sending to the manager (Dana, CEO, for property managers) flags it Urgent: red in the bell, at the top of the list, and as a red pop up.
* The manager chooses who takes it and must write a note. The new person is notified, and the sender and the person who declined are told who got it.
* Every step is logged on the task with name, position and time, and shows in the building History.
* Tested in Chrome: a pop up reached a colleague on another screen in about 0.2 seconds through the live database.

### V11: teams, purchase orders and smarter assignment (20 Nov 2026, major)

From the client relationship manager's feedback.

**Teams**
* New JFM roles: Assistant (Sarah), Accounts (Olivia) and Credit Control (Tom), alongside property managers and the CEO. Logins: sarah, olivia, tom, password jfm2026.
* Marc and Naim (the creators) are no longer offered as colleagues or approvers. Invoices and orders over £5,000 go to Dana (CEO).

**Adding a task**
* Choose the due date and who is responsible, grouped by team. Choosing someone else sends it to them to accept or decline.

**Tasks to Excel**
* Download tasks from each building's Works tab, or all buildings from the Portfolio page, with responsible person, assignment state and purchase orders.

**Purchase orders**
* Raise a formal purchase order from any task: contractor, work, amount excluding VAT, budget heading and needed by date.
* Up to £5,000 it is issued straight away. Above that it goes to Dana to approve or reject (reason required), with a pop up both ways.
* Issuing emails the order from the building inbox, creates a JFM branded PO PDF (VAT and total, terms, who authorised it) and moves the task to works underway.
* Contractors with expired insurance are blocked. Insurance expiring within 30 days shows a warning.
* Record the contractor's invoice against the order. It goes to Accounts for approval, linked to the PO, and is flagged if more than 10% over.
* Accounts shows committed spend on orders and a purchase order list. The accounts Excel has a Purchase orders sheet.

**Assignment logic**
* A reminder after 24 hours without an answer, and an urgent flag to the line manager after 48 hours.
* Quick decline reasons: Not my building, On leave, Too busy this week, Not my area of work.
* Seen receipts: the sender sees when the pop up was seen.
* Accept with a new date: the sender agrees the new date or keeps the original.
* Away and cover in User settings. People who are away cannot be picked and their cover is shown.
* If an urgent task is still not reassigned after 4 hours, the manager is reminded and the sender is told.
* Hand back an accepted task with a reason.
* A Busy warning on anyone with 5 or more assigned open tasks.

### V11.1: My clients (20 Nov 2026)

* New "My clients" section next to Inbox, for the CEO (and the master admins). Each client, such as a freeholder, residents management company, housing association or RTM company, has its buildings under it.
* Client page: contact, email, phone, address, company number, client since, contract renewal, management fee and relationship manager, plus totals, every building with budget, spent, arrears, works, compliance and last inspection, open works, compliance to fix and purchase orders.
* Edit client details and move buildings between clients, with Check your work and history.
* "Full client pack, Excel" per client and "All clients, Excel": client details, summary, buildings, works, purchase orders, budget, invoices, arrears, compliance, legal, inspections and documents, each with a Client column. Follows the Period filter.
* A badge on My clients shows contracts renewing within 60 days. Each building's Overview shows its client.
* Five example clients across the nine buildings.

### V12: new positions and account switcher (20 Nov 2026, major)

* Staff positions rewritten to three accounts:
  * Key Client Manager, Kadri (login kadri). Sees only the buildings assigned to her.
  * Senior Manager, Alex (login alex, placeholder name). Everything the CEO has: all buildings, My clients, approvals over £5,000.
  * CEO, Dana (login dana).
* Leaseholder and tenant unchanged. Property manager, assistant, accounts and credit control logins removed.
* Buildings are assigned to a key client manager from each building's Overview by the CEO or senior manager, with Check your work. The person gaining or losing the building is notified.
* Escalations: key client manager to senior manager, senior manager to CEO. Approvals over £5,000: CEO or senior manager.
* Account switcher for the creators (Marc and Naim): a bar at the top lets you view the platform as any account and switch back in one tap. Only visible to master admins.

### V12 merged with your collaborator's version (20 Nov 2026)

Your collaborator built three versions in parallel from V10.7, which he numbered V10.8 to V10.10. They are now merged into V12, so V12 has everything from both.

From his versions:
* Interface polish: cards and buttons glow on hover, or nearest the screen's highlight line while scrolling on a phone. Sliding highlights on option bars, tabs and the menu. Hold and slide option bars. Lists slide into place.
* A new sign in slider, a calendar date picker with page flips, and reminders on My tasks.
* New task: duplicate warning if an open task with the same title or reference exists, an optional reference field, and the draft is kept while typing even when live updates arrive.
* Accounts Excel redesigned in JFM colours, laid out like the Accounts page, with formulas, over budget headings in red and a portfolio sheet that links to each building.
* Accounts upload: edit the downloaded Excel and upload it back on the Accounts tab. It is checked, shown on a Check your work screen, and becomes a new version in Accounts history (a timeline on the right), where any version can be downloaded or restored. Needs the accounts-files store from the updated setup.sql.
* An "Allow vibration?" question once per person on phones.
* A developer switch user sheet.

How they fit with V12:
* The new task form keeps his duplicate warning and reference, plus V11's due date and Who is responsible.
* His styled accounts Excel is used for the accounts downloads, with a Purchase orders sheet added. Client packs keep the simple layout.
* His switch user sheet and the DEMO button only show for Marc and Naim, and use the same switching as the creator bar, with "Back to" working from both.
* His references to property managers now use key client managers.
* Tested in Chrome: every account, every page, purchase orders, assignment, pop ups, downloads, clients, accounts upload, and live sync between two people.

### V12.1: resident details and fire list (20 Nov 2026)

* On a building's People tab, tap a flat, leaseholder or tenant to see their details: phone and email (tap to call or email), the leaseholder's correspondence address, how many people live in the flat, whether anyone needs help to leave in a fire and what help, and an emergency contact with relationship and phone.
* Staff can edit the details, with Check your work showing exactly what changes, and every change kept in the flat's history with the date last checked.
* The People tab shows how many people live in the building and how many flats need help in a fire.
* Fire list PDF: flats needing help first, then every flat with who lives there and the emergency contact.
* People Excel with every detail.
* Only JFM staff can see these details. Residents cannot.
* Demo details are filled in for every flat until someone saves real ones.

### V12.2: Team and building assignment (22 Nov 2026)

* New Team section in the menu for the CEO and senior managers (and the master admins).
* Team list: everyone's position, username, buildings, units, open works and whether they are away.
* Add employee: first name and position (Key Client Manager or Senior Manager). They can sign in straight away with the demo password. Employees with no buildings can be removed.
* Assign buildings: one table of all buildings, each with its client and a key client manager drop down. Unassigned buildings are highlighted and counted on the menu.
* Move all buildings: hands every building from one key client manager to another in one step, for leave or a change of role.
* Every change goes through Check your work, is logged in the building History, and the people gaining or losing buildings are notified.

### V12.3: any employee on any building, type to search (22 Nov 2026)

* Employees are no longer only key client managers. Add an employee with any position (type it or pick from suggestions such as Accounts, Credit Control, Maintenance Coordinator, Compliance Officer) and choose whether they see only their assigned buildings or every building.
* Each building has one key client manager who leads it, plus any number of other employees.
* On Team, each building has a box: type part of a name or position and matching employees appear straight away. Press Enter or tap one to add them. People already on the building, or who already see every building, are shown but greyed out.
* Employees on a building show as chips; tap the cross to take someone off. Both steps go through Check your work, notify the person and are logged.
* Find an employee: a search box above the team list.
* Each building's Overview lists who else works on it. Move all buildings works for any employee.

### V12.4: faster, clearer team management (22 Nov 2026)

* Team page rebuilt around two views, switched at the top: By building and By employee.
* By building: one compact row per building with its client, units and open works, the lead (key client manager) and everyone else working on it. Type in "+ Add person" to add anyone.
* By employee: one card per person with their position, username, buildings, units and open works. Type in "+ Add building or client": typing a client adds all of that client's buildings at once.
* Changes save straight away with an Undo button for 6 seconds, instead of a confirm step for every add. Handing over all of someone's buildings and removing an employee still ask Check your work first.
* Keyboard friendly: type, arrow down, Enter. Escape clears.
* One filter box for buildings, clients or people, plus "Only buildings with no lead" or "Only people with no buildings".
* Summary chips show employees, buildings, buildings with no lead and people with no buildings. Gaps are highlighted.
* Hand over: on each person's card, "Hand all to" moves every building to someone else in one step.
* Add employee is one short row: first name, position and what they can see.

### V13: client money accounts and standing order matching (28 Nov 2026, major)

From JFM: each building has its own client money account, leaseholders pay by standing order (JFM's Direct Debit fee is high), and in house accountants prepare year end accounts, which are externally audited.

* New Client account tab in every building: the building's own client money account (bank, account name, sort code, account number, opening balance), editable by staff on that building with Check your work.
* Every flat has its own payment reference, for example JFM SAF 42. Leaseholders see it on their account page under How to pay, with the bank details.
* Import bank statement: upload the CSV from online banking. It reads Date, Description and Amount, or Paid in and Paid out, in most date formats, and skips anything already imported.
* Payments with the flat's reference are matched automatically and the leaseholder's balance and the building's arrears update straight away. A payment with only the leaseholder's surname is suggested for a person to confirm. Anything else goes to Needs review, where staff match it to a flat or mark it as not a leaseholder or a bank charge. Every match can be undone.
* Supplier payments out are matched to approved invoices by supplier and amount, and the invoice is marked paid.
* Bank reconciliation: enter the closing balance from the bank statement and the platform shows the difference and any open items. Every reconciliation is kept.
* Audit pack, Excel, for the in house accountants and the external auditor: summary, bank transactions with who imported and matched each one, leaseholder ledger, supplier invoices with the full approval trail, purchase orders, reconciliations and the change log. Follows the Period filter.
* Payment references, Excel: every flat's reference to send to leaseholders.
* Leaseholder statements now show real payments from the bank, and a balance in credit shows as In credit.
* Direct Debit interest: leaseholders can tap "Yes, I would like Direct Debit". Staff see how many flats asked, to judge whether a lower cost provider is worth setting up.
* Load sample statement adds demo bank transactions so the matching can be shown.
* Tested in Chrome: sample and real format CSV imports, automatic and suggested matches, manual matching, undo, duplicates skipped, reconciliation, audit pack, account details checks, leaseholder view and Direct Debit interest. No errors.

### V13.1: checklists, mentions, files, repeating tasks, cheques (28 Nov 2026)

Closes the gaps against Asana, plus payments that do not come through the bank feed.

* Checklist on every building task: add steps, press Enter for the next one, tick them off. The task card shows "2 of 5 done". Ticks show who did them.
* Mentions: type @ and a colleague's name in a task note and they get a notification and a pop up.
* Files on tasks: add quotes, photos, certificates or letters, up to 10 MB each, and download them again. Shared through the live database once it is connected.
* Repeating tasks: every week, month, 3 months or year, set when creating the task or later. When one is completed, the next is created with the checklist reset.
* Payments entered by hand on the Client account tab, for cheques, cash and anything outside the bank statement: flat, amount, date received, method, cheque number and a note. A cheque number is required. Possible duplicates are flagged.
* Every hand entry records who entered it and when. A different colleague must check it (the person who entered it cannot). Wrong entries or bounced cheques are reversed with a reason, never deleted, and the leaseholder's balance goes back up.
* When the cheque later appears on an imported bank statement, it is linked to the hand entry automatically and not counted twice. Cheques not yet on a statement show in the reconciliation.
* The audit pack has a new sheet, Payments entered by hand, with the full trail.

### V13.2: phone app, phone alerts, notice board (28 Nov 2026)

Closes the main gaps against Cortile.

* JFM can be installed as an app on phones and computers (User settings, Phone app and alerts). It opens full screen from the home screen and opens the last version used when there is no signal. Needs the new files manifest.webmanifest, sw.js and the icons in the Nai repository.
* Phone alerts: turn on in User settings to get an alert for new tasks, approvals, mentions and notices while JFM is open in the background. Alerts when the app is fully closed need a push server, planned with the live database move.
* Notice board on each building's Overview: post a notice to all residents or leaseholders only, pin it, set an end date, and optionally email it. Residents see notices at the top of their home page, get an alert and can mark them read. Staff see how many have read each one. Notices for all residents cannot mention money.

### V13.3: leases and key dates (28 Nov 2026)

Closes the main gaps against Re Leased for a residential portfolio.

* Lease details for every flat: start date, term, end date, years left and ground rent. Edited from the flat's details on the People tab, shown as a Lease left column and in the People Excel.
* Leases under 80 years are flagged in red, with a list on the building's Overview.
* Key dates on each building's Overview: buildings insurance renewal, budget to leaseholders, service charge year end, year end accounts and AGM, plus any date you add (rent review, management agreement renewal, Section 20 deadline and so on).
* Each date can become a task due that day. Marking a yearly date done rolls it to next year.
* Dates due within 14 days appear under Needs attention. The Portfolio page lists key dates in the next 60 days across all buildings.
* Tested in Chrome, together with V13, V13.1 and V13.2: no errors.

### V13.4: tap a budget heading for the detail (28 Nov 2026)

* On Accounts, tap any service charge heading (Cleaning, Lifts, Insurance and so on) to open its detail under the row. Tap again or Close to fold it.
* Shows what is left after purchase orders, a forecast for the year at the current rate of spending (in red if it will go over budget), committed on orders, waiting for approval, and the cost per flat.
* Lists every invoice on that heading with date, supplier, what it was for, amount and status, plus spend brought over from Blockman, and every purchase order on the heading.
* "This heading, Excel" downloads the summary, invoices and orders for that heading.
* Leaseholders can tap a heading on their account page to see spend so far, their share and the approved invoices behind it.

### V13.5: camera on site inspection, confirm before upload (28 Nov 2026)

* Each inspection check now has Take photo and Record video buttons that open the phone's camera straight away, plus From gallery for existing files.
* New photos and videos wait in a preview box marked "not uploaded yet". Remove any with the cross, or Discard all.
* "Confirm upload and move on" uploads them and jumps to the next unchecked item, which flashes so it is easy to see. If the current check has no result yet, it asks for OK, Issue or N/A first.
* Finishing the inspection is blocked while any photos or videos are still waiting to be confirmed.

### V13.6: every Excel in the JFM style (28 Nov 2026)

* Until now only the accounts Excel (your collaborator's V10.9 design) was styled. Every other Excel download was plain.
* Now every Excel download uses the JFM look: charcoal title bar, lime green column headings, light striped rows, borders, frozen headings, money in pounds, and statuses in colour (OK, Paid, Matched in green; Issue, Overdue, Missing in red; Due soon, Awaiting, N/A in amber). Pages fit the width when printed, with a JFM footer and page numbers.
* Covers site inspections, tasks, people, client packs, statements, the audit pack, payment references, budget headings and everything else.
* If the styling can't load (weak signal), the app now says so and downloads a plain Excel, instead of switching silently.
* The installed app keeps a copy of the Excel and PDF tools, so styled downloads also work with a weak signal.

### V13.7: reconciliation that updates itself (28 Nov 2026)

* Bank reconciliations now recalculate whenever anything changes. Importing a statement, matching or undoing a payment, or changing the opening balance updates every reconciliation straight away, with a note showing what it said before.
* The platform balance is worked out as at the statement date, so later transactions do not throw out an earlier reconciliation.
* While typing the closing balance, the app shows the difference before you save it.
* When there is a difference, the app says why: no statement imported yet, a transaction that matches the difference exactly, or what to check.
* Reconciling the same statement date again replaces the earlier entry instead of adding a duplicate, and the change is kept in the history.
* Received in period now includes cheques and cash entered by hand, without counting a cheque twice once it appears on the statement.
* Checked in Chrome that every figure agrees after each kind of input and after a reload: arrears, each leaseholder's statement and balance, client account balance, reconciliations, spent to date and committed on orders.

### V13.8: no future dates for money received (28 Nov 2026)

* Date received on payments entered by hand, and the statement date on bank reconciliations, must be today or earlier. Future days are greyed out in the calendar. If a future date gets in anyway, it is set back to today with a message, and saving is blocked.
* "Today" now comes from the website's server clock if the phone's own clock is wrong by more than 5 minutes, and uses the local calendar day, so it is right in London and India alike.
* Fixed repeating tasks and lease end dates landing a day early in time zones ahead of London, and monthly repeats from the 31st now land on the last day of shorter months.

### V13.9: a clearer reconciliation screen (28 Nov 2026)

* Bank reconciliation now shows three numbered steps, ticked off as they are done: import the bank statement (with the date it is imported up to), clear Needs review (with a button to jump there), enter the closing balance.
* Pending box in amber: every cheque already entered by hand but not yet in the bank, with flat, cheque number, amount, who entered it and whether it has been checked. It says plainly: do not enter these again, they match automatically when they reach the bank, and leave them out of the closing balance.
* While typing the closing balance, the sum is laid out: opening balance, money in, money out, platform balance, bank statement, then the result in plain words, for example "Platform is £154.50 higher than the bank" instead of a minus figure.
* Each statement date shows once, with Bank statement, Platform on that date and the result, coloured green, amber or red. Earlier attempts on the same date fold away under it.
* The statement date starts on the last date imported from the bank.

### V13.10: cleared dates next to approvals (28 Nov 2026)

* Payments entered by hand show who checked them and on what date, and a Cleared column: "Cleared" with the date the money appeared on an imported bank statement, or "Waiting for bank".
* Cash now clears the same way as cheques when the deposit appears on the statement, and shows in the Pending box until then.
* Supplier invoices: an approved invoice shows "Approved, not paid yet" in amber until it is paid. Paid invoices show "Paid" with the date in green, and whether it cleared on the bank statement or was recorded by a named person.
* Mark paid (with a date, today or earlier) for payments made outside an imported statement. If the payment later shows on a statement, it is linked to the invoice, not counted twice.
* The audit pack shows the date each invoice was paid.

### V13.11: email all owners or all tenants in one step (28 Nov 2026)

* The To box on every email (building inbox and personal inbox) now takes names as you type. Type "owners" (or "leaseholders") or "tenants" and pick the list: every owner or tenant of that building is added with their email address. "Residents" or "all" offers both.
* In the personal inbox the lists cover every building you manage, one building at a time or all together.
* A list shows as one green chip, for example "All owners, Saffron Square · 48 people". Tap it to see everyone on it and remove individuals. Remove the whole list with its cross.
* Also type a name, a flat or an email address to add one person. Nobody is added twice.
* If tenants are included and the email mentions money, sending is blocked. The confirm step shows how many people it goes to.
* Arrears reminders and Section 20 drafts fill the To box automatically.

### V14 alpha 1: rebuild on Ionic, Angular and Supabase begins (8 Dec 2026, major)

Ionic, Angular, Supabase and TypeScript are now the standard for every project. V13 stays live until V14 does everything V13 does.

* New database design: proper tables for organisations, people, clients, buildings, who works on which building, flats, budgets, works, checklists, notes, files, notifications and an activity log. Every row belongs to a company, so the same database can later run every PHM company, each seeing only its own data.
* Access rules live in the database itself (row level security), not in the app: key client managers see only their buildings, leaseholders only their own flat, tenants never see money, nobody can promote themselves, and the activity log cannot be edited. 25 automatic checks pass.
* New Ionic Angular app: sign in, Portfolio, each building's Overview, Works, Accounts and History, task detail with progress, checklist, notes and full history, and My tasks. Built for phones first, also runs as iPhone and Android apps through Capacitor.
* Built in demo mode with the same fictional data as V13, used for showing it and as Plan C if the database is down.
* Next: create the new Supabase project in London, then move the client account and reconciliation across.

### V13.12: JFM handwritten feedback (8 Dec 2026)
- Building facts on Overview: last accounts issued, last health and safety assessment, last fire risk assessment, last site inspection (dates editable, never in the future).
- New Site tab: site information (access, key safe, bins, meters, stopcock, alarm panel, assembly point, parking, contacts) and an asset register with service intervals, overdue flags, Serviced button, Create task, Excel.
- New Calendar tab: maintenance calendar (asset services, compliance, key dates, works due, inspections), filters, add planned maintenance.
- Leaseholder record now has Details, Account (full statement with running balance, Excel) and Documents (every letter, email, notice and document issued to them).
- Mail merge letters in People: templates, merge fields, recipients (arrears, all leaseholders, tenants, everyone, chosen flats), preview, one PDF, optional email, each letter saved under the person. Money is blocked for tenants.
- Site inspection records: Download PDF (Excel kept), plus each issue with Assign and Raise works order.
- Upload survey or report (PDF, text or pasted) in Works: issues found become draft tasks to check, report saved under Surveys and reports.
- Notes can carry an attached file. Checklist steps can have an owner (notified) and a due date.
- Previous years: Period menu now includes the last three financial years; Accounts has a Previous years panel with budget, actual and surplus or deficit, Excel.
- Still to get from JFM: a real filled site inspection and a purchase order example to match layouts.

### V13.13: site inspections as PDF only (8 Dec 2026)

* Site inspection downloads are PDF only. Each record has Download PDF, and All inspections is now one PDF: a summary of every inspection in the period, then the issues from each with task, who it is assigned to and works order.

### V14 alpha 2: operations moved to the new app (8 Dec 2026)

From now on everything goes into the Ionic, Angular and Supabase app. V13 is frozen and stays live only until V14 can replace it.

* Building facts, Site tab (site information and asset register), Calendar tab (maintenance calendar), Compliance tab, Site inspection tab and Documents tab, rebuilt in V14.
* Site inspection: the same 25 check SOP, photos or video on issues, issues become works, passed works close, records as PDF only, each issue can be assigned to a colleague.
* Survey or report upload turns each issue into a work after checking. The report is filed under Surveys and reports.
* Works now have a responsible person, checklist steps with an owner and due date (owner notified), notes with a file attached, and files.
* New database tables with access rules for assets, key dates, compliance, inspections and documents. 38 automatic access checks pass. Residents never see the asset register or compliance register. Tenants only see documents meant for all residents.
* Still to move: people and leaseholder record, mail merge, accounts and previous years, invoices and purchase orders, client account and reconciliation, team, assignments, inbox, notices, settings.

### V14 alpha 3: people and letters (8 Dec 2026)

* People tab: every flat with leaseholder, tenant, people living there, lease left and balance, with search and counts of fire help and leases under 80 years. Fire list PDF and People PDF.
* Tap a flat: Details (contacts, who lives there, fire help, emergency contact, lease), Account (statement with running balance) and Documents (every letter and document issued to them). Staff edit details with Check your work.
* Mail merge letters: templates, merge fields, recipients (arrears, all leaseholders, tenants, everyone, chosen flats), preview, one PDF, each letter saved under the person. Letters about money can never go to tenants, blocked by the database itself.
* Leaseholders and tenants see their own letters under Documents.
* 46 automatic access checks pass.

### V14 alpha 4: accounts (8 Dec 2026)

* Accounts tab: budget, spent to date, committed on orders and arrears, this year and the three previous years with surplus or deficit, and a styled Excel download in JFM colours.
* Supplier invoices: entered against a contractor and an order, approved or rejected with a reason, marked paid with a date. Up to £5,000 a manager approves; above that a named CEO or senior manager decides. Approving adds to spent to date once.
* Purchase orders: issued straight away up to £5,000, otherwise approved by the CEO or a senior manager. Expired contractor insurance blocks the order. Order PDF with VAT and terms. Raise works order straight from an inspection issue.
* Contractors list with insurance status.
* The database enforces every one of these rules. 64 automatic checks pass.

### V14 alpha 5: client account (8 Dec 2026)

* Client account tab: the building's client money account, payment references, Excel downloads of references and the audit pack.
* Bank statement import (CSV or sample): matched by reference automatically, surname suggestions to confirm, supplier payments mark invoices paid, bank fees recognised, the rest to Needs review. Never imported twice.
* Cheques and cash by hand: entered by one person, checked by a different colleague, reversed with a reason, never deleted. Linked when they reach the bank so they are never counted twice, shown as Cleared with the date, and listed in a Pending box until then.
* Reconciliation in three steps with a live sum, the result in plain words and the likely reason for any difference.
* Leaseholders see How to pay with the bank details and their reference.
* Balances change only inside the database. 87 automatic checks pass.

### V14 alpha 6: team, assignment, bell, My clients (8 Dec 2026)

* Team page: by building (lead, who works on it, add or take off) and by employee (buildings, units, open works, busy, away and cover, position, add a building or a whole client, hand everything to someone). Add employee sends a sign in invitation.
* Sending work to a colleague with pop ups: accept (or ask for a later date), decline with a reason, back to the sender as urgent, take back or send to a manager, managers choose who takes it with a note, hand back. Seen receipts. People who are away cannot be picked.
* The bell on every page, urgent in red, pop ups in the corner. My tasks shows Assigned to me and Sent to colleagues.
* My clients with each client's buildings and figures, renewal warnings, client pack and all clients in Excel.

### V14 alpha 7: inboxes, notices, residents, settings (8 Dec 2026)

* Building inbox tab and My inbox: read, reply, new email with the To box (owners, tenants, residents, a name, flat or email), Create tasks from email. Emails with tenants on them cannot mention money.
* Your Outlook (read only) on My inbox, with Create tasks to My tasks or any building.
* Notice board: all residents or leaseholders only, pin, end date, read counts. Residents see notices first and mark them read.
* Residents report a problem from their building page; it lands in the building inbox.
* Settings: light, dark or same as device, reduce motion, away and cover, phone.

### V14 alpha 8: the phone app (8 Dec 2026)

* Installable app with offline start (tested with no signal), JFM icon and colours.
* iPhone and Android app projects, with the phone camera on site inspections and phone alerts.
* Alerts when the app is fully closed still need Apple and Firebase push keys.
* Everything V13 did is now in V14. 116 automatic access checks pass.

### V14 alpha 9: statements of account (8 Dec 2026)

* Kadri and other staff download a leaseholder's service charge statement of account as PDF or Excel from the flat's Account tab, or every flat (or arrears only) in one PDF from the People tab.
* Leaseholders download their own from My account.
* Shows demands, every real payment from the bank and by hand, a running balance, the balance due and how to pay with their reference. The closing balance always matches the flat's balance.

### V14 alpha 10: works details (8 Dec 2026)

* @mentions in work notes, repeating works, a reference with a duplicate warning, and who is responsible on a new work.
* Period filter on works, history, inbox, inspection, compliance and documents. Works download as Excel.
* Reminders when an assignment is not answered: 24 hours, then urgent to managers at 48 hours.

### V14 alpha 11: accounts details (9 Dec 2026)

* Tap a budget heading for its full detail and "This heading, Excel". Leaseholders see what their money paid for on each heading.
* Upload the accounts Excel with checks, a list of changes before saving, every version kept, and Restore.
* Direct Debit interest from leaseholders, counted for staff.
* Purchase orders emailed to the contractor from the building inbox when issued. Mail merge letters can also be emailed.
* All buildings accounts and All works Excel on Portfolio. 134 automatic access checks pass.

### V14 alpha 12: overview, portfolio and downloads (9 Dec 2026)

* Key dates and leases under 80 years on each building's Overview. Key dates and compliance to fix on Portfolio, key dates in the next 60 days.
* Compliance PDF for all buildings, documents list PDF, people Excel.
* Notices can be emailed. Renewal badge on My clients. Undo for 6 seconds on Team.

### V14 alpha 13: the last of V13 (9 Dec 2026)

* Sign in slider, lockout after 5 wrong tries, greeting, version label.
* Sound and vibration settings, "Allow vibration?" on phones.
* Master admins view as any account and switch back.
* Hover glow, sliding highlights, lists slide in.
* Site inspection photos wait for Confirm upload and move on, with thumbnails, remove and Discard all.
* My tasks: move the due date and set reminders.
* Legal tab with Section 20 notices, email templates, Update everywhere, residents told when their report is being handled.
* Integrations page, offline bar, server clock check, keyboard friendly Team.
* Everything V13 did, large and small, is now in V14. 143 automatic access checks pass.

### V14 alpha 14: the V13 look, sound and Outlook connect (9 Dec 2026)

* V14 now looks like V13: fonts, colours, sidebar with red counts, Sync activity, page headings with Go to and Sign out, banners, sign in page and welcome, Portfolio layout, building tabs and tiles, work cards, User settings list.
* Sound and pop ups as on V13: chime, buzz and the tick for Email sent, Task created and Task done. Pop-ups can be turned off.
* Outlook connect as on V13, with the same redirect, expired sign in handling, Task created marks, and V13's rules for turning an email into tasks.

### V14 alpha 15: the platform replaces Asana and Blockman (9 Dec 2026)

JFM's Asana and Blockman subscriptions are being removed. The platform is now the task manager and the finance system.

* Every change to works and money is confirmed live by the database itself. A green "Confirmed live" strip shows what changed and the exact date and time to the second, for example Wed 9 Dec 2026, 13:23:17.
* If the database has not confirmed a save within 8 seconds, an amber "Not confirmed live" warning appears. A save is never assumed.
* Sealed change record: every entry is numbered and sealed to the one before it, so nothing can be edited or deleted afterwards, even by the database owner. The CEO and senior managers can press "Check the record now" on Sync activity. Any altered entry is found, with its number.
* Sync activity shows each change with the old and new value (for example Amount £1,200.00 to £1,350.00, Stage Underway to Completed), who made it, the exact time and the record number. Filter by All, Money or Works.
* Work history shows the exact time to the second.
* Check your work added to the money actions that did not have it: entering an invoice, marking paid, saving a contractor, confirming a suggested match, marking a bank line, and importing a statement.
* Personal task history is private to its author, even from the CEO.
* Integrations shows Asana and Blockman as replaced.
* 159 automatic database checks pass.

### V14 alpha 15.1: connected to V13's database (9 Dec 2026)

* V14 now points at the same Supabase project as V13 (jfm-platform). It keeps its own tables beside V13's and does not touch V13's data or files.
* One file, `supabase/install_v14.sql`, sets everything up in one paste in the Supabase SQL editor, including the demo sign ins. If anything fails, nothing changes.
* V14's accounts files use their own store, because V13's store is open to anyone with the site.
* Demo sign ins on the live database: type kadri, dana or alex with password jfm2026.
* The preview inside Claude and Plan C stay in demo mode.

### V14 alpha 15.2: layout polish (9 Dec 2026)

* Period is one neat pill, label and choice together, everywhere it appears.
* The two large red and amber demo boxes are now one short line.
* Drop downs without a box (Responsible, Send to a colleague) now look like fields and are easy to tap. Reference and Repeats sit side by side.
* Search boxes are flat with a thin border, no shadow.
* Room at the bottom of every page on phones, so the round add button no longer covers the last card.
* Tabs fade at the edges when there are more to scroll to.
* Dark mode: red figures, overdue notes and calendar colours are readable.
* Larger tap targets on phones for filter chips and building links.
* Checked with an automatic sweep of every page for Kadri, Dana, a leaseholder and a tenant, on phone and computer, light and dark.

### V14 alpha 15.3: easier to tap on phones (9 Dec 2026)

* Links on Integrations (Open Sync activity, Connect Outlook) are now full size buttons.
* Calendar previous and next month buttons, the remove cross on Team, building links on Portfolio and every tick box are larger.
* The full sweep of every page for Kadri, Dana, a leaseholder and a tenant, on phone and computer, light and dark, now finds no controls too small to tap and nothing running off the screen.

### V14: live (9 Dec 2026, major)

* V14 replaces V13 as the live version at nai-jet.vercel.app, pushed to the Nai repository and built by Vercel.
* V13.13 stays available at nai-jet.vercel.app/v13/ (Plan B), using the same database as before.
* Phones and computers that had V13 installed move to V14 automatically on their next visit.
* If the V14 database setup (install_v14.sql) has not been run yet, V14 opens as the demo and says so, instead of failing (Plan C).

### V14.1: spending breakdown, contracts, approvals, insurance renewals (9 Dec 2026)

* Accounts: tap any budget heading and its breakdown opens right under it: date, invoice number, contractor, works order (number and description), amount and status for every invoice, plus what was brought over from Blockman, adding up exactly to Spent.
* Every invoice now has the supplier's invoice number. The same number from the same supplier cannot be entered twice on a building.
* New Contracts tab on every building: who holds each contract, contact, term, notice period and the date to give notice by, value a year, what has been paid this year, and the compliance items it covers. Add, edit, end with a reason (never deleted), and create a renewal task.
* Compliance shows the contract behind each item, with the contractor and phone, and an Open contract link that goes straight to it.
* New Approvals page in the menu: every invoice and order waiting for a decision across all your buildings, with a count of those waiting for you. Approve or reject from there, with Check your work. Shows what was decided in the last 14 days.
* New Insurance renewals page in the menu: buildings insurance for every building (insurer, policy number, renewal date, premium, broker), Record renewal (also updates compliance) and Renewal task; plus every contractor's own insurance and whether it is in date.
* Calendar: every event can be tapped and opens the right tab with the item highlighted. A work opens straight away.
* Site inspection: Take photo or video and From gallery on every check, including OK and N/A. Photos on checks that pass are kept as evidence on the inspection record.
* The database setup now comes in 4 parts small enough to paste from a phone.
* 161 automatic database checks pass.

### V14.2: works orders from emails, notice boards, contracts downloads (9 Dec 2026)

* Raise works order from any email (building inbox and Outlook), any work, any site inspection check and Accounts. The contractor is picked out of the email automatically.
* The works order now matches JFM's own layout: JFM letterhead and office, numbered from 23501, their quote ref, line items with quantity and price, sub total, VAT and grand total, deadline, special terms, expense account, invoice to, and the note to send invoices in PDF to invoices@jfm-management.co.uk. Check your work before raising, then Download works order, PDF.
* Site inspection report PDF now matches the Battersea Reach layout: a cover with building, date, time and issues found, then four checks a page with the photo beside each.
* Contracts: Contracts PDF and Excel for the building, plus All buildings PDF and Excel. Insurance renewals also downloads as PDF and Excel.
* Insurance renewals are listed most urgent first: red for lapsed or no policy, orange for renewing within 60 days, green for in force, with a colour key. The menu badge follows the same colours.
* New Notice board on every building, and the first tab for residents. Residents raise a complaint (with a check step), follow each step (Received, Acknowledged, In progress, Resolved) with a timeline, acknowledge notices, and see progress only on works the JFM team posts and updates.
* Staff answer complaints with Acknowledge, In progress, Post an update, Create a work, Resolved or Close, each with a note and a check step. Resolving or closing needs a response. Staff see who acknowledged each notice.
* New Notice boards page in the menu for Kadri: post to one building, several or All my buildings, with a check screen listing every building, who sees it and how many households before posting. Each building's board is shown separately under its own labelled band, with a red count of new complaints.
* The database setup is run from GitHub (Actions, Set up V14 database) using the SUPABASE_DB_URL secret, in 12 parts.
* 171 automatic database checks pass.

### V14.3: amend and split invoices, every invoice against a works order, contractor accounts (10 Dec 2026)

**Invoices**
* An invoice waiting for approval can be amended from Invoice approvals or Accounts: supplier, invoice number, date, total, description, works order, approver and headings. A reason is required, and the check screen shows every change as before and after.
* Every amendment is kept on the invoice with who, the exact time, the reason, what changed and the figures before. It cannot be edited or wiped, and also goes into the sealed change record. Once approved, an invoice can no longer be amended.
* Split an invoice across budget headings and service charge schedules (Schedule A Estate, B Block, C Car park, D Commercial units, or type another). Enter amounts or percentages, Split evenly, or put the rest on one part. It cannot be saved unless the parts add up exactly. On approval each part is added to its own heading. The heading breakdown, Accounts (spend by schedule), the Excel and the leaseholder's view all show the parts.
* New rule: every invoice is against a works order. Approve stays switched off until one is linked, and the database refuses an invoice without one. If there was none, raise one retrospectively from the invoice with the reason. It gets the next number, is marked Retrospective (also on its PDF), and is not emailed to the contractor. Over £5,000 the order is approved first.
* Record invoice on every issued works order.

**Invoice approvals** (renamed from Approvals)
* Tap a tile to jump to that list. Tap any invoice or order for its full breakdown: every detail, line items and totals, PDF and Excel, the invoice file if the contractor uploaded one, and Amend, Approve or Reject in the same window.

**Works orders**
* Each order has a service charge schedule as well as its budget heading, shown on the PDF ("Budget Heading & Schedule"), in the email and in approvals. An invoice against the order starts on the same heading and schedule.

**Contractors** (brought into the source from the preview build made earlier today)
* New Contractors page for JFM staff: details, insurance (public and employers liability, professional indemnity), health and safety, certificates with expiry, workers with site cards, works orders, messages, and portal access. The menu badge counts contractors with insurance expired or due within 30 days.
* Contractor accounts (demo sign ins northway, sentinel, brightside, password jfm2026): a contractor sees only their own works orders, accepts them, posts progress with a percentage, uploads their invoice PDF when the job is done (this closes the order and sends the invoice to Invoice approvals with its schedule), keeps their workers list and contact details, and messages JFM. They cannot open any staff page or see any building, flat or other contractor.
* Issuing a works order shows it in the contractor's account straight away and notifies them. JFM is notified of every update, invoice and message.

**Also**
* Documents: more space between the upload fields.
* The database setup is now 15 parts. 203 automatic database checks pass.

### V14.4: service charge schedules, apportionments and unique unit codes (11 Dec 2026)

From Kadri's notes, with JFM's Battersea Reach, Saffron Square and Tamesis Place budgets as the examples.

* Every flat now has a unit code that is unique across JFM, for example SAF-0042. It shows on the People tab (and can be searched), on the flat, on the leaseholder's account and on every statement. A code can be changed, but never to one another flat already has.
* Each building can have numbered service charge schedules (Schedule 1 Estate, Schedule 2 Residential blocks, Schedule 3 Car park…), each with its own headings, expense codes and reserve fund contribution. Accounts shows the budget grouped by schedule with a subtotal for each.
* Each flat pays a percentage of every schedule it belongs to. The leaseholder's account, and the flat's Account tab for staff, show "How your service charge is worked out": each schedule, the percentage, the schedule budget, the part that goes to reserves and their share, with the total for the year, as on MyBlockman. Statements now charge each flat its own share instead of an equal split.
* Schedules and apportionments panel on Accounts: every schedule with its budget, reserve, spend, the number of flats paying and how much of 100% is shared out. Schedules that do not add up to 100% are flagged, as are flats with no share.
* Upload budget: reads the platform template, a development budget with the schedules across the top and an apportionment matrix (the Battersea Reach layout), or a site budget with schedules one under another (the Tamesis Place layout). Matrix columns are matched to schedules by name. A check screen shows every schedule, its budget, reserve, flats and percentage before anything is saved. Flats in the matrix that are not on the platform yet can be added with their unit codes. Spend already recorded is kept.
* Tested with a real large development budget of 65 schedules (totals matched the workbook), read in under 2 seconds and saved in about 4. Repeated unit codes in the matrix were found and given their own codes, so each flat is unique.
* Invoice splits and works orders now offer the building's own schedules. Approving an invoice counts each part on its own schedule's line.
* Download budget template, prefilled with what is set up now.
* 215 automatic database checks pass. The database setup is now 17 parts.

### V14.5: lease schedules as on MyBlockman (11 Dec 2026)

From Kadri's MyBlockman screenshot (unit P11CEF/023).

* The flat's Account tab and the leaseholder's own account now show the lease schedules exactly as MyBlockman does: Name, Method, Frequency, Status, Lease (for example "0.9434% of £177,328.00"), Yearly charge, and Q1 to Q4, with totals.
* Schedules a flat belongs to but is not charged for are shown greyed out as "Unit not charged", as in the screenshot.
* Method can be a percentage, a fixed yearly amount or an equal share. Frequency can be yearly (all in Q1), half yearly (Q1 and Q3) or quarterly.
* New "Edit unit lease schedules" for staff: tick the schedules the flat belongs to, set the method, percentage or fixed amount, frequency and whether it is charged. Check your work lists every change as before and after, and it is kept in the history.
* Statements of account now raise a demand each quarter from the flat's own schedules and frequencies, so they always agree with the breakdown.
* The budget upload asks how often the shares are charged (for every flat, changeable per flat afterwards).
* Unit codes in the MyBlockman style (P11CEF/023) work as they are.
* 222 automatic database checks pass.

### V23.12: documents keep their file, budgets keep their spend (2 Jan 2027)

Two faults found while writing the rule book.

* **Documents keep the file.** Before, only its name was saved. Now a survey, a report or any document (PDF, photo, Word or Excel, up to 25 MB) is stored privately, and Open shows it. The report is stored first, so works are never made from a report that was not kept.
* A scan, or a report with nothing to do in it, can be kept with Only keep the file. Documents listed before this can be given their file with Add the file.
* Change lets staff rename a document, change who can see it, or remove it. The file opens only for people who can see the document: staff, leaseholders, or all residents. Sharing asks first and warns about costs and personal details. Leaseholders and tenants can open what is shared with them.
* The list says how many older documents the period is hiding.
* **A new budget never loses spend.** Spend follows its heading; capitals and spaces do not matter. A heading left out of the file stays with no budget if money was spent on it or an order or invoice is waiting. If its whole schedule was left out, the schedule and its flats' shares stay too.
* Before saving, the screen lists headings with spend that are not in the file. Each can be kept, or joined to the heading it is now called; it then keeps its old name, so its invoices and ledger stay with it.
* The database adds up the spend before and after, and saves nothing if it differs.
* Database: 0055.

### V23.11: Works and Tasks (2 Jan 2027)

Asked for by Natasha: not every work is a works order.

* The Works tab of a building has two sides. **Works**: repairs and jobs that may need a contractor, a quote or a works order. **Tasks**: everyday jobs for the team, such as calls, checks and reminders. Each shows how many are open. Residents still see one list.
* A work shows its works order number, or No order yet.
* The plus button asks Work or Task first. A task has a short form: what, when, who and a note. Only staff see it.
* Anything can be moved between the two from its details. A work with a works order, or quotes being collected, stays under Works. If an order is raised for a task it becomes a work by itself.
* What is already there is sorted once: anything with an order or quotes, and Maintenance, Safety and Cleaning go to Works. Compliance, Finance, Legal and Other go to Tasks, unless residents can see them.
* **Calendar**: every open work and task with a due date is on the building's calendar by itself, moves if its date changes, and comes off when it is completed. Tasks have their own colour and filter.
* **The team is told**: when somebody adds a work or a task, the building's lead and team get "Kadri added to the Saffron Square calendar: ...". Tapping it opens that day. Several added together make one message. The person who added it, a colleague just asked to take it on, auditors and residents do not get it.
* A search that finds nothing on one side says how many it found on the other. Notifications and the calendar open the right side.
* The Excel has a Work or task column. Directors of a resident company see works, not the team's tasks.
* Database: 0054.

### V23.10: contractors can send back a fair price (1 Jan 2027)

* On a works order a contractor can now Accept at the price, Change the price, or Decline. Change the price sends back what they think is fair, as one figure or item by item, with a comment. They can edit it until JFM answers, and until the job has started.
* JFM is told with the comment, and sees it on the order in Accounts, on Works and in its details: Agree or Not agreed, with a reason. Agreeing changes the order and its PDF, accepts the job and tells the contractor. The original order stands until then.
* A higher price over the approval limit goes to the CEO or a senior manager.
* Quotes already sent show what was sent, with Edit my quote, until JFM decides. The comment is in the alert to JFM.
* No reminder goes to the contractor to accept while JFM is the one who has to answer.
* Database: 0053.

### V23.9: accounts Excel: no personal details, and each flat's schedule shares (1 Jan 2027)

* The accounts Excel for a building, and the one for all buildings, no longer hold names, phone numbers, emails or addresses of leaseholders or tenants. Flats, Arrears and Direct Debit use the flat, account number and payment reference.
* Contact details stay on People and in its own Excel, and in the Arrears list used for chasing. No database change.
* The Flats sheet has a column for each service charge schedule with the percentage that flat pays, and a total that confirms each schedule adds up to 100%. A flat on a fixed amount, or not charged, says so.
* Company set up: schedules, budget and each flat's share are now marked as set by the CEO or account manager at launch.

### V23.8: orders and invoices on one sheet (1 Jan 2027)

* The accounts Excel has one Invoices sheet in place of Invoices and Purchase orders: every invoice with the works order it is against, then orders with no invoice yet, marked as such. An order with several invoices counts once, so the totals are right. The same in the Excel for one heading and for all buildings.

### V23.7: attachments with letters (1 Jan 2027)

* Mail merge letters can carry up to 5 files (PDF, photo, Word or Excel, 15 MB in all). Each letter lists them as enclosed, the person can open them with the letter in their account, and they go with the email.
* If tenants are included, a file whose name mentions money is stopped, and staff are reminded to check the rest.
* Database: 0052. The send-email function is updated too and must be put in Supabase when email is connected.

### V23.6: the calendar stays open (1 Jan 2027)

* Tapping an event opens it in a panel beside the calendar. Closing it leaves the calendar on the same month, so every event can be checked one after another. Before, a work moved the page to Works.
* Works open the full work, contractor visits open the works order, and services, compliance, key dates and inspections open their details with a button to go to their own tab.
* Tapping a day lists that day only.

### V23.5: find and download any works order, and the quotes pipeline (1 Jan 2027)

* The Works tab has every works order of the building, with Download PDF and Details, at any time after it was raised. The search box finds one by its number, contractor or job, and a number from another of your buildings is found too.
* Quotes, for contractors and for staff: sort by due date or most recent, and filter by what is still to price, sent and waiting, or in. Each shows how many days are left.

### V23.4: quotes for contracts, from both sides (1 Jan 2027)

* Staff: Get quotes on the Contracts tab (for a new contract, or to renew or replace one) and For a contract on Quotes. Twelve usual services such as cleaning, lifts and fire alarms fill in the heading and what to price. Contractors give a price a year, shown side by side against what is paid now.
* Accepting a quote sets up the contract, ends the old one the day before, moves its compliance items across and creates a task to give notice to the firm being replaced. Over the approval limit the manager recommends one and the CEO or a senior manager approves it.
* Contractors: a Contracts tab with their own contracts, Ask to quote for a service at a building they work at, and Offer a renewal price. JFM can ask for a price or say not now with a reason.
* Contractors are never shown what is paid now or other prices. A contract over 12 months shows a section 20 reminder.
* Database: 0051.

### V23.3: notifications open what they are about (1 Jan 2027)

Reported by Naim: tapping a quote notification left the page on Site.

* Every notification opens the exact quote, order, invoice, report, contract, message or building and highlights it, even if that link was opened before, from the bell, a phone alert or a whole new page. An invoice or order that has been decided since opens in the building's accounts.
* The same for residents' updates and contractors' notifications, which could not be tapped before.
* Accounts keep the year you chose when figures refresh.
* Database: 0050, which also points notifications already sent to the right place.

### V23.2: works orders are always invoiced to the client (1 Jan 2027)

Rule from Naim: Invoice to is always the client name.

* Invoice to on a works order fills itself with the building's client and can no longer be typed over. It also shows on the check screen before the order is raised.
* The database sets it, so it is the same for orders raised from a quote or after an invoice came in. Those were left empty before, and their PDF showed the building's name.
* Existing orders that were empty are filled in. Ones already filled keep what they said.
* If a building has no client linked, its own name is used and the form says so.
* The item description on the form takes the full width when the form is narrow.
* Database: 0049, in JFM_V23.10_update.sql.

### V23.1: alerts for phones, laptops and PCs, each on its own (29 Dec 2026)

From Naim's photo of the contractor screen on a computer, which said "Get new jobs on your phone" and "Not set up".

* Everything about alerts and installing the app now names what the person is using: this phone, this tablet or this computer, with the right steps for it.
* On and off is for each device. Before, turning alerts off on a laptop also stopped them on the phone. Someone who turned them off before is offered them again on each device.
* The panel lists the other devices that get alerts, for example "You also get alerts on: iPhone".
* Until a master admin has switched alerts on for the company, everyone else sees "Waiting for JFM" and that there is nothing for them to do.
* No database change. Alerts still need the send-push function in Supabase and "Set up alerts for everyone" pressed once.

### V23: one set up for every company (29 Dec 2026, major)

Asked for by Naim: the platform is built for JFM and then sold to other companies one by one, so there must be a set way to set it up.

**What was missing**: JFM's name, letterhead, invoice address and £5,000 limit were in the code, about 150 places. Buildings, flats and leaseholders could only be put in by a script.

**Company set up** (menu, CEO and senior managers)
* Eight steps for the company, then the same ten steps for every building. Each ticks itself from the data. Tapping a missing step goes straight to it.
* Each building's Overview shows what it still needs, and who does it, until nothing is missing.
* Company details, logo, payment reference and approval limit are settings. Every letter, PDF, demand, form, email, alert and message uses them. The payment reference cannot change once leaseholders have paid with it.
* Buildings and flats come in from one Excel workbook, with bank accounts and opening balances. Mistakes are listed by row and nothing is saved until all are fixed. Uploading again adds what is new and fills blanks; it never changes what is there.
* A new building gets the standard compliance register, with empty dates to fill in.
* Official forms: answer once on one building, then Copy to other buildings.

**For each new company**
* `scripts/new-company.mjs` makes one file that sets up an empty database: no demo data, its own name in every message, its first people.
* `scripts/brand.mjs` builds its site with its own name, icon and database. The build stops if it is pointed at JFM's database or given the secret key.
* Written down in the project: Company_Setup_Standard.md.

**Checked**: a second, fictional company set up from an empty database to a working building, with nothing of JFM's in it. JFM's own works order is the same as before. On a copy of JFM's database no figure changes.

* Database: 0048, in JFM_V23_update.sql.
* Still to do: sign ins for leaseholders and tenants from inside the platform.
* Pushed live 29 Dec 2026, 23:36 (Nai commit ccde4c2, Vercel success).

### V22.1: the new official forms for service and administration charges (29 Dec 2026)

Built from the regulations Naim supplied (SI 2026/1190). The wording is copied from the law, not written by us, and a script checks it against the document.

**Accounts, Official forms**
* **Set up**: whether the landlord is a social landlord, whether it is a higher-risk building, and which official category each budget heading belongs to. Headings that look like two categories are flagged, because the law does not allow categories to be combined.
* **Future demand notice** (from 1 April 2027): for costs that will be demanded more than 18 months after they were incurred. One PDF for each home with its own share, fixed on the day. The date can be moved once or more with a revised notice, only up to the day it was due. It can be filled from an older invoice.
* **Service charge demand** (from 1 November 2027): service charge and balancing demands to homes switch to the new form by date. The first demand of each accounting period carries the budget by category, with last year beside it. Shops, ground rent and earlier demands keep the present layout.
* **Annual report** (periods ending on or after 1 November 2027): one for each home, filled in once for the building.
* **Statement of account** with the accountant's statement (same date): figures from the ledger, one income and expenditure page for each schedule, balance sheet and notes 1 to 9. "No record" where the platform has nothing. The accountant's part is left for the accountant.
* **Administration charge schedule** (from 1 November 2027): leaseholders can download it once every part is filled in.
* Before its start date a form prints PREVIEW across every page. With answers missing it prints DRAFT.

**Alerts**
* The CEO and the building's manager get an urgent alert 60 days and again 14 days before a future demand date. A demand after that date cannot be recovered.
* From 1 September 2027 the CEO is told each week how many buildings are not set up.

**Other**
* From 1 November 2027 the platform will not email the new demand as plain text. It says to download the form and post it, because email is allowed only where the lease says so or the leaseholder agreed in writing.
* In the statement of account, reserve contributions are what was really demanded, not the budget.
* Database: 0047, now in JFM_V23_update.sql.

**Not included**: social landlords' forms (from 1 November 2028), a register of leaseholders' information requests (new rules from 1 April 2027), and a record of who agreed to email. JFM's solicitor should read one of each form before first use.

### V22: finished year end accounts as a PDF (29 Dec 2026, major)

* Accounts, Year end accounts, Year end accounts PDF: cover, income and expenditure (budget, actual, difference and last year side by side), balance sheet, reserve fund and service charge fund, notes, a page for JFM to sign, and a page for the accountant's own report. The platform does not write the accountant's report.
* It says DRAFT on every page until the accounts are certified, and goes back to draft if the figures change afterwards.
* A heading that moved into a schedule since last year still lines up with last year's figure. Where the platform has nothing for a year it says "No record" instead of showing nil.
* No database change of its own.
* The new official forms followed in V22.1.

### V21.1: VAT on supplier invoices, credit notes, refunds, write offs, payment runs, auditor login (29 Dec 2026)

**VAT put right first**
* Contractors typed their invoice before VAT and that figure was recorded as the amount to pay, so spending was too low and a bank payment would not match. They now enter the amount and the VAT, and JFM records and pays the total. Staff enter the total and the VAT in it.
* Works orders stay before VAT, and the 10% over check compares like with like.
* Invoices already sent by contractors are left as they were, marked VAT not stated. The year end check counts them, and they cannot go into a payment run.

**Credit notes, refunds and write offs** (Accounts)
* Staff raise one with a reason; a different person with accounts access approves it. Over £5,000 goes to the CEO or a senior manager. Nothing changes until then.
* A credit note cannot be more than its demand, a refund more than the flat's credit, or a write off more than the debt. A demand with a credit note cannot be cancelled as well.
* Each posts to the ledger, the flat's balance, the statement of account and the aged report. Reversing keeps both entries.
* Write offs show as a cost but are not shared to the other flats.

**Pay suppliers** (Client account)
* Tick approved invoices, make a run, someone else approves it, download the bank file (CSV) and remittances (PDF), then Mark paid. Every invoice is marked paid and the contractors are told.
* Supplier bank details are entered by one person and checked by another. If they change, they must be checked again, and a waiting run is stopped.
* Bank lines match a whole run, a single invoice or a refund, automatically on import or by hand, and can be undone.
* The bank file needs trying in JFM's own online banking once: each bank asks for slightly different columns.

**Auditor login** (Team, accounts access)
* Reads and downloads the accounts, client account, contracts, compliance and money history of the buildings they are put on. Changes nothing: the database refuses it, not only the screen.
* Sees no residents' contact, household or evacuation details, emails, works, letters or door codes.
* Someone added with the position Auditor is view only from the start.

**Database**: JFM_V22_update.sql. Tested twice on a copy of the V20.4 database: no ledger line, flat balance, budget or invoice changed, and all 9 buildings agree with the ledger.

### V21: year end accounts from the ledger, accruals, accountant access, aged reports (29 Dec 2026, major)

Found while checking whether an accountant could run JFM's accounts on the platform.

**Fixed: what flats are charged at year end**
* Year end figures came from the budget lines, so an accrual or correction posted by the accountant showed in the ledger but not in the year end accounts or the balancing charges. They now come from the ledger, and journals also show on the Accounts tab.
* An invoice paid from the reserve fund no longer counts as service charge spending.
* An invoice belongs to the year of its own date in both the budget and the ledger. Before, the ledger used the day it was approved. One approved after its year is settled counts in the next year.
* A check on Year end accounts says whether the year agrees with the ledger and where the spend comes from (invoices, journals, brought over). Certifying and balancing are blocked while anything disagrees, and balancing is blocked if the figures moved after they were certified.

**New**
* Accrual or prepayment (Accounts, Ledger): choose the year, heading and amount. It is posted on the last day of the year and taken back out the next day.
* Accountant access: the CEO gives it to any member of staff on the Team page. It allows journals, accruals and closing a year, on every building.
* Who owes what, by age: leaseholders and suppliers at 0 to 30, 31 to 60, 61 to 90 and over 90 days, with Excel.
* The accounts pack has an Agreement with ledger sheet.

**Tightened**
* Database functions: visitors who are not signed in can run the public privacy notice only. (Corrected in V21.1: this did not carry over to functions added later, so each update now sets it again.) The checks now run with the same default permissions as the live database.

**Checked**: all database checks, including new ones; the update run twice on a copy of a V20.4 database in use (no ledger entry changed, all buildings agree); 31 screens, no errors.

**Still to come (V21.1)**: view only auditor login, credit notes, refunds and write offs, supplier payment runs. **V22**: one finished set of accounts as PDF with last year's figures, and the new forms required from 1 November 2027.

* Database: migrations 0044 `year_end_ledger` and 0045 `lock_functions`. SQL: `JFM_V21_update.sql`, for V20.4 or later. It includes V20.10, so that file is not needed.
* Pushed live with V20.10, 29 Dec 2026, 21:32 (Nai commit d3b3416, Vercel success).

### V20.10: alerts with the screen off, and proof that they arrive (27 Dec 2026)
* Asked for: alerts like Microsoft Teams, arriving with the screen off and JFM closed. The parts existed since V15 but had never been proven on a real device, the live set up was never confirmed, and the contractor banner promised closed alerts whether or not they were set up.
* Every alert is now sent as high priority, so a phone wakes for it. Urgent ones vibrate longer and, on a computer, stay until dealt with.
* After signing in, everyone (staff, residents, contractors, RMC directors) is offered "Turn on alerts" once, with Later. On iPhone it explains Add to Home Screen first.
* User settings, Phone app and alerts (and the contractor Menu) shows the true state of this device: On, Off, Blocked, Failing or Not set up. "Send me a test alert" waits 10 seconds so the screen can be locked, takes the same route as a real alert, and reports whether it was delivered or why not.
* Failed alerts are recorded. Master admins see how many people and devices have alerts and how many are failing.
* A device that drops off the list is put back by itself the next time JFM is opened.
* Fixed: the app's icon files were missing since V14 went live, so installing JFM could fail and alerts had no logo. The browser tab shows the JFM icon instead of the Angular one.
* Fixed: a device could get the same alert twice while JFM was open in the background.
* Checked: all database checks, the send-push function run for real against a stand in phone service (delivered, device gone, refused), and an alert shown with no JFM window open. Still to prove: a real phone on the live site.
* Needs JFM_V21_update.sql (it includes this version), the new send-push function, and Set up alerts for everyone pressed once by a master admin.

### V20.9: contractors with several buildings, contractor menu, dark mode fixes (27 Dec 2026)
* Contractors who work on several buildings now see a row of building cards at the top: "All buildings" plus each building with its open jobs, quotes to price and unpaid invoices. Tapping a building shows only that building's jobs, quotes, finished jobs, invoices and totals, with "Show all buildings" to go back. Every job and quote card still shows its building.
* The faint Sign out button in the contractor portal is replaced by a clear "Menu" button with Appearance (Device, Light, Dark), Phone alerts, Your company and insurance, Privacy notice and Sign out.
* Site inspection: the monthly banner is now green (done) or amber (due) in dark mode instead of white.
* Some colours that were used but never defined are now set for light and dark mode.
* Contractor Quotes tab holds only quotes still in play. Once an accepted quote's works order arrives, it shows in Jobs, then in Finished when closed, and no longer in Quotes as well. An accepted quote whose order still waits for JFM's approval stays in Quotes until the order is issued. Quotes not chosen or cancelled fold away under "Earlier quotes not taken forward".
* Every count badge (bell, side menu, building tabs, contractor tabs) is a true circle with the number in the exact centre.
* Team: proper spacing between the counts, the By building / By employee switch and the search box; the chosen half of the switch is readable in dark mode; the Add person list opens above the cards below it instead of behind them.
* Integrations: Asana, Cortile, Re Leased and Blockman removed, because the platform replaces them. Outlook, email sending and the Claude drafting service stay. Sync activity no longer mentions Asana and Blockman.
* No database change.
* Pushed live 27 Dec 2026, 15:00 (Nai commit 476d72b, Vercel success). No SQL needed.

### V20.8: no grey saving message (26 Dec 2026)
* The grey "Saving… Waiting for the database to confirm" strip no longer appears when something is changed (for example in Works). Changes show at once; the green "Confirmed live" strip still follows, and the amber warning still appears if a save is not confirmed within 8 seconds.
* No database change.
* Pushed live 26 Dec 2026, 22:52 (Nai commit e1e1e9e, Vercel success).

### V20.7: fix for the page reloading over and over (26 Dec 2026)
* Reported with a video: after V20.6 the site kept reloading between "JFM Platform is loading" and the sign in page.
* Cause: since V20.5, when the browser's background worker failed to download a new version, the app reloaded the page to fetch it; if the download kept failing, it reloaded again and again. A version that could not be fetched could also loop.
* Fix: a failed download no longer reloads the page; only the version check decides. A reload for the same new version happens at most once; the second time the old worker and its stored copies are cleared first; after that it stops and shows "Close this browser window and open JFM again". Tested: with a version that never arrives, the page loaded three times in total and then stopped with the message.
* The background worker no longer stores its own file or version.json.
* No database change.
* Pushed live 26 Dec 2026, 18:36 (Nai commit 84791e2, Vercel success).

### V20.6: as close to instant as the network allows (26 Dec 2026)
* **Your own actions show at once.** Ticking a work done or reopening it, moving its stage, ticking a checklist step and adding a note appear the moment you tap, before the server answers. The server confirms in the background; if it refuses, the change is undone with "Not saved" and the reason. The work moves when Yes is tapped, not after the window has closed. Measured: about 25 ms from tapping Yes to the work moving (previously about 185 ms plus the server round trip).
* **Other people's changes show from the live message itself.** Works, steps and notes are applied from the change as it arrives, with no second request; the full reload that follows only confirms them. Changes are gathered for 0.03 seconds instead of 0.12.
* **New versions within seconds.** The first person to open a new version announces it over the live connection, and every other open screen checks and updates within a second or two. version.json is also checked every 30 seconds (was 60).
* Wording for clients: "real time: updates appear on every screen in under a second". Not "zero latency", which cannot be shown.
* No database change. All screens checked as staff, the CEO, a leaseholder and a contractor: no errors.
* Pushed live 26 Dec 2026, 18:27 (Nai commit d66fb5e, Vercel success). No SQL needed.

### V20.5: no more old versions or missed updates (26 Dec 2026)
Reported: sometimes the site showed an older version or did not update until refreshed. Cookies were not the cause; caching and the service worker were.

* **Two service workers were fighting.** Angular's worker (updates and offline start) and the alerts worker (sw.js) both claimed the whole site, so each replaced the other in turn; whoever had turned on alerts could be left on an older version, and alerts could stop. Now there is one: sw.js loads Angular's worker and adds the alerts.
* **A version check nothing can cache.** Every build writes version.json, which the browser, Vercel and the service worker never keep. Every screen, sign in included, checks it every minute, when you come back to the tab and when the signal returns. A newer version loads at once if nobody is typing or in a window; otherwise a green bar says a new version is live and it loads the moment you finish. Anything saved stays.
* **No caching of the page itself.** Every page address, index.html, the workers, ngsw.json and version.json are sent with no-store. Versioned script files keep their normal caching, so the site stays fast.
* **If the live connection drops or cannot start,** every open screen refreshes itself every 20 seconds until it is back, and once more when it returns.
* No database change. Tested on the production build: one worker active with Angular's update engine running normally; a new version loaded within seconds; while typing it waited, showed the bar, and loaded when typing stopped.
* Pushed live 26 Dec 2026, 15:57 (Nai commit 85fb9b2, Vercel success). No SQL needed.

### V20.4: everything live, no refresh needed (23 Dec 2026)
Reported: All buildings in the side menu, and some options elsewhere, only appeared after a refresh. Then a full check of how every screen loads and updates, for 100 people working at once.

**What was wrong**
* Some screens listened for changes that never arrived: maintenance issues, contracts, legal matters, detail changes from residents, budget figures, people's details and clients were not sent live, so those screens only caught up on a refresh.
* A screen asked twice in quick succession could show the older answer if it arrived last, dropping items or tabs.
* The side menu loaded once and did not reload if the account had not finished loading.
* Every change anywhere made every open building page reload in full, and the side menu recount (about 60 requests) ran on almost any change. With many people working this slows everyone down.
* An open tab could keep the previous version until the new version prompt.

**What changed**
* Every table a screen shows now sends live changes (57 tables), still limited by who may see each row.
* Changes are gathered for about 0.1 second and sent once per table with the buildings they touched. A building page reloads only for its own building and the tables it shows; a work's detail only for that work; the side menu recounts only for the tables its red counts use.
* No screen can overlap its own loading: asked again while loading, it loads once more when done, so the newest answer always wins.
* The side menu follows the signed in account and retries an empty answer. A building that comes back missing is asked for again before the page says so.
* After sleep, a lost connection or 30 seconds away, every open screen catches up by itself.
* Opening or refreshing JFM always fetches the newest version; a new version found in the first 20 seconds is taken straight away without asking.
* Demo (Plan C): changes in another tab now show within about 15 ms of arriving.

**Checked**
* All database checks pass. A change made in one tab showed on the other tab's building page 14 ms after the change arrived. A sweep of 31 screens as staff, the CEO, a leaseholder and a contractor found no errors.
* Database: migration 0042 `live_everywhere`. SQL: `JFM_V20.4_update.sql`, for a database on V20.3. Safe to run again.
* Pushed live 23 Dec 2026, 17:45 (Nai commit 198baa7, Vercel success). Live database updated to V20.4, 23 Dec 2026, 18:27.

### V20.3: open any works order, and polls for leaseholders only (22 Dec 2026)
From JFM's feedback.
* **Any works order opens, closed ones too.** On a building's Accounts tab every order now has **Details and files** (with a count of files), and its title can be tapped. The same from the Works orders list on a work. It opens the full order: details, line items and totals, the contractor's progress, visit, sign off on site and when the job was done, the contractor's photos and certificates (tap to open), every invoice against the order with its status and file, and the progress updates. PDF and Excel as before.
* **Polls are for leaseholders only.** Tenants no longer see polls, are not told about them and cannot vote. Every poll, including earlier ones, is now leaseholders only. The Who can vote choice is gone; the form says leaseholders only, one vote each. Because only leaseholders see polls, a poll can now mention money.
* Database: migration 0041 `polls_leaseholders`. SQL: `JFM_V20.3_update.sql`, for a database on V19.7 or later (it includes V19.8 to V20.2, and is safe after the V20.1 or V20.2 file).
* Pushed live 22 Dec 2026, 16:48 (Nai commit 4ce602d, Vercel success). Live database updated to V20.3 (with V19.8 to V20.2), 22 Dec 2026, 16:50.

### V20.2: budget alerts when an invoice is approved (22 Dec 2026)
* Approving an invoice now tells the building team what it did to the budget, in one line: for example "Invoice BRI-3223 (Brightside Cleaning) approved at Blue Lion Place. £1,260.00 added to Cleaning and grounds: £8,400.00 of £12,000.00 used (70%)." A split invoice lists each heading.
* The first approval that takes a heading past 80% of its budget says "Now over 80% of its budget" in that line.
* The approval that takes a heading over 100% also sends an urgent alert, "Over budget at Blue Lion Place: Cleaning and grounds is £400.00 over budget (103% of £12,000.00)", to the building team and the CEO and senior managers.
* The person who approved it is not told about their own approval. Tapping an alert opens the building's Accounts tab. Residents and contractors never get these alerts. Payments send no staff alert.
* Database: migration 0040 `budget_alerts`. SQL: `JFM_V20.2_update.sql`, for a database on V19.7 or later (it includes V19.8, V20 and V20.1, and is safe after the V20.1 file).
* Pushed live 22 Dec 2026, 16:15 (Nai commit 405173c, Vercel success). The live database needs JFM_V20.2_update.sql.

### V20.1: contractors say when an invoice is paid (22 Dec 2026)
* Contractors press one big green button, "I've been paid", on each invoice waiting for payment. The paid date is today unless they change it.
* An approved invoice is marked paid at once and JFM is told. An invoice still waiting for approval is noted as paid by the contractor, and JFM gets an urgent alert to approve it.
* A green "Been paid?" banner on the contractor's home screen takes them straight to the button. The Invoices tab shows how many are waiting.
* Insurance on the contractor's Your company tab now shows the cover as money (£5,000,000), with the expiry beside it.
* Database: migration 0039 `cx_paid`. SQL: `JFM_V20.1_update.sql`, for a database on V19.7 or later (it includes V19.8 and V20).
* Pushed live with V20, 22 Dec 2026, 13:55 (Nai commit ab3aeb2, Vercel success). The live database needs JFM_V20.1_update.sql.

### V20: the residents' portal, data protection, and fuller downloads (22 Dec 2026, major)

**Residents' portal**
* **Home** is now the first tab for leaseholders and tenants: a greeting with their flat and building team, then **Needs your attention** (notices to read, polls to vote in, money to pay with how to pay, consultations running now, updates on their repair reports, and a yearly prompt to check their details), then big buttons for everything: Report a repair, Notice board, My account (leaseholders), Calendar, Building information, My details, Documents and Works. Built for phones first.
* **Building information**: the building team writes what residents should know on the Site tab (Information for residents): in an emergency, out of hours, concierge, fire assembly point, bins and recycling, parking, moving in or out, useful numbers. Fill from site information copies bins, parking, the assembly point and the out of hours contacts across. Door codes, key safe and alarm codes are refused.
* **My details**: residents see the details JFM holds for them (phone, email, address, who lives there, PEEP and an emergency contact) and ask for changes, or confirm they are right. Leaseholders and tenants each see and change only their own.
* The building team gets **Detail changes from residents** at the top of the People tab, with each change shown before and after. Approve updates the flat; Reject needs a reason. The resident is told either way, and a PEEP change reaches the team as urgent.

**Privacy fix: staff only site details**
* A building's door codes and key safe (Access and entry), alarm panel, meter and stopcock locations and staff notes are now kept where only staff can read them. Until now a resident could read them through the database, even though the app never showed them. Staff still see everything on the Site tab, and contractors still get the access details for a job they are doing.

**Data protection**
* Everyone (residents, contractors, RMC directors and staff) reads and accepts the **privacy notice** on first sign in, and again whenever the CEO makes a real change to it. Staff also accept short **rules for staff**, now that everyone working can open every building.
* The CEO or a master admin edits the notice in Settings, Privacy notice, sees how many people have accepted it, and marks it checked when JFM's data protection lead has approved it. Until then it shows as a draft.
* The notice is also open to anyone from the sign in page.
* The text put in is a draft for JFM to check; see the Data protection pack in the project for the retention schedule and the rest.

**Contractors: clearer next step**
* On a job being worked on, the Next step box now lists what is still needed to finish, ticked off as it is done: Book the visit, Progress posted, a photo of the finished work, Job done. Each has a link straight to it. Job done turns green when it is ready.

**Downloads with every detail**
* Works Excel: days until due, who can see it, the description residents see, the internal note, where it came from, every works order with contractor, status and visit, who created and last updated it, and when it was completed.
* People Excel: details last checked, whether the leaseholder and tenant confirmed them, any change waiting, and the block.
* Compliance: a new Excel with interval, days until due, the contract and its status, the contractor's contact details and insurance, and value a year; the PDF adds interval, contract and contractor phone.
* Asset register PDF: make and model, installed, warranty and notes. Documents list: who added each document and when, and whether a file is attached.
* All buildings accounts: invoice numbers, descriptions, fund and days waiting, every invoice, open orders, and arrears with account numbers, references and contacts. Client account audit pack: account numbers, contacts and Direct Debit.

**Live set up (new)**
* GitHub Actions, **Deploy the Supabase functions**: deploys invite-employee, view-as, send-email, draft-tasks and send-push, and sets the email settings, with one secret, SUPABASE_ACCESS_TOKEN (plus RESEND_API_KEY and MAIL_FROM_DOMAIN for emails).
* GitHub Actions, **Update the database**: runs an update file (for example JFM_V20_update.sql) on the live database instead of pasting it.
* Backups: from Supabase, never as GitHub files, because the Nai repository is public.

**Behind it**
* Migrations 0037 `resident_portal_v20` and 0038 `privacy`. All automatic database checks pass, including new checks that residents cannot read codes, change others' details, approve their own changes or change the notice. `JFM_V20_update.sql` moves a V19.8 database to V20 and is safe to run twice. The clean setup file has its clearing step back (it had been dropped since V19.5). Browser tested as staff, a leaseholder, a tenant, a contractor and the CEO, on computer and phone.

### V19.8: maintenance issues, not complaints (21 Dec 2026)

* Residents no longer see the word complaint. On their notice board it is now **Raise a maintenance issue**, **Your maintenance issues**, and the alerts read "Your maintenance issue ... is now in progress". The building team sees **Maintenance issues from residents**, and alerts read "New maintenance issue at Beta Road".
* Earlier issues keep the words they were sent with. Nothing else changes.
* Migration 0036 `maintenance_wording`. All automatic database checks pass. `JFM_V19.8_update.sql` is safe to run twice.
* Pushed live 21 Dec 2026, 16:48 (Nai commit 6d2384e, Vercel success). The live database needs JFM_V19.8_update.sql.

### V19.7: the whole portfolio for everyone working, clickable Accounts tiles, notice attachments, fuller downloads (21 Dec 2026)

**Every building for everyone working**
* Every member of staff can now open, and work on, every building in the company, in case they are asked to cover it. Until now a key client manager or account manager saw only the buildings they lead or are put on.
* Side menu: **My buildings** (the ones you lead or are put on) first, then **All buildings** with the count, folded away for people who have their own and open for everyone else, with Find a building once there are more than 8.
* Portfolio: **My buildings | All buildings** switch at the top (remembered). The CEO and senior managers start on All.
* Notice boards page: your buildings first, with Show all buildings.
* Unchanged: who leads a building, who is told about it, and who approves over £5,000. Residents still see only their own building; contractors none.

**Accounts tiles open their detail**
* Every tile on a building's Accounts tab can be tapped:
  * **Arrears**: every flat that owes, with its account number (unit code), payment reference (with Copy), leaseholder, phone and email, unpaid since (the due date of the oldest unpaid demand) and days overdue, the amount, Open account (the flat's full account and statement), and Arrears, Excel.
  * **Spent to date**: every approved and paid invoice this year. **Committed on orders**: every open works order (tap to see it in Purchase orders). **Annual budget**: by heading with what is left and % used. **Reserve fund**: this year's contributions. **Asked for Direct Debit**: who asked, with Open account.

**Notice attachments**
* Staff can attach up to 5 files (PDF, photo, Word or Excel, 10 MB each) to a notice, on the building's notice board and on the Notice boards page (each building gets its own copy). Residents who can see the notice open the files from it. Leaseholders and tenants cannot attach anything to the notice board; the database refuses it.

**Everything issued to a flat in its Documents**
* People, a flat, Documents now lists everything issued to that flat, newest first: service charge demands, ground rent notices, balancing charges and credits, rent demands (each with its reference, amount, due date, emailed and any cancellation), arrears and other letters (marked Arrears or Letter), and the building documents the leaseholder and tenant can see. Each demand and letter has its PDF.
* A Statement of account, today, PDF or Excel, sits at the top. Filter by All, Demands, Letters or Building documents.

**PEEP required**
* "Needs help to leave in a fire" is now **PEEP required** (Personal Emergency Evacuation Plan), and "What help is needed" is **PEEP details**, on the flat's details, the People tab, the fire list PDF, the People Excel (sheet now called PEEP list) and the change history.

**Downloads with every detail (Accounts first)**
* Download accounts, Excel now also has: a Building sheet (address, year, lead, bank, sort code and account number, who downloaded it and when), Budget detail (schedule, code, group, reserve, committed on open orders, left after orders, % used, per flat), Invoices with invoice number, fund, works order and job, portal and file, who entered, approved and when, reason, paid on and the amendment trail, Purchase orders with work, schedule, items, VAT and total, quote ref, contractor progress, who authorised and when, invoices against it and what is left to invoice, Arrears with account numbers, references, contacts, address and days overdue, every Flat, and Direct Debit with contacts. The Budget sheet is unchanged so the workbook can still be uploaded back.

**Behind it**
* Migration 0035 `portfolio_notice_files`. All automatic database checks pass (tests updated for the new rule). `JFM_V19.7_update.sql` holds everything since V19.4 (V19.5 and V19.7; V19.6 had no database change), and is safe to run twice on V19.4 or V19.5. Browser tested.
* Pushed live with V19.6, 21 Dec 2026, 02:12 (Nai commit 424fcf7, Vercel success). The live database needs JFM_V19.7_update.sql.

### V19.6: the contractor account, clearer (21 Dec 2026)

Same steps and rules as before, laid out so a contractor can see what to do at a glance.

* **Choosing a visit time:** the small browser calendar is replaced by a row of days to tap (Today, Tomorrow, then the next two weeks, with Another date) and a grid of times from 07:00 to 18:00 (with Other time). Past times today are crossed out. A line underneath says the choice in words, for example "Tuesday 22 December at 10:00". Used for booking a job visit and for proposing a visit before quoting.
* **Home:** a greeting with what is waiting ("1 new job to accept, 1 quote to price"), and four tiles with icons and a line under each: New jobs, Quotes to price, Next visit, Waiting for payment. Tapping a tile opens the first item.
* **Tabs** with icons and counts (red when something needs doing).
* **Jobs:** each card shows its status first, the job in bold, then the building, needed by date (red when close) and visit. Opened, it shows a numbered progress line (New to Paid), then a **Next step** box that says what to do, for example "Book the visit". The four actions are large buttons: Book visit, Update progress, Add photos, Job done.
* **Update progress:** tap On site, In progress or Waiting for parts, and set how much is done with a slider or 25%, 50%, 75%, 90%.
* **Photos:** tap what they show (Before, After, Certificate, Other), then one large Take a photo or choose files button.
* **Quotes:** three clear choices: Send my price, Visit first, or Cannot quote. The price is one large £ box (or broken into items with a running total), then can start from, how long it takes and valid until. Files show their name once attached.
* **Invoices** as a list that fits a phone. Documents in Your company: tap the type, then add files.
* No database change. Browser tested on computer and phone: booking a visit, posting progress, proposing a visit and sending a quote.

### V19.5: tap a notification to go to it, and accepting a quote updates the work (21 Dec 2026)

* Tapping a notification in the bell now opens the exact item and outlines it for a few seconds: a quote opens the building's Quotes tab on that request, a resident report (BR) opens Reports on that report. Old notifications are fixed too.
* Accepting a quote now updates the work it was for: the work moves to Underway when the works order is issued (Arranging while it waits for approval), and a note is added, for example "Quote Q1001 accepted: Northway Lifts, £500.00 + VAT. Works order 23601 issued."
* A quote request with no work gets one created when a quote is accepted, linked to the works order.
* After accepting, JFM asks **What next?**: **Open in Accounts** goes to the Accounts tab, opens the budget heading the order is on (where it now counts as committed spend) and outlines the works order; **Open the work** opens the work.
* The Accept check now says what happens to the work. The work's detail lists its works orders (contractor, amount, which quote, status and visit date).
* Migration 0034 `notification_spots`. All automatic database checks pass. `JFM_V19.5_update.sql` is safe to run twice. Browser tested.
* Pushed live 21 Dec 2026, 01:29 (Nai commit 8b90f03, Vercel success). The live database needs JFM_V19.5_update.sql.

### V19.4: visit before quoting, and how long the job takes (21 Dec 2026)

* On a quote request the contractor can now either send a price, or say **Need to see it first?** and propose a date and time to visit, with a note.
* JFM is told and sees "Wants to visit first" on the quote with **Confirm visit** (with an optional note, for example where the key is) or **Ask for another time** (says what would suit). The contractor is told either way.
* After the visit the contractor sends the price as usual. The quote now also has **How long the job takes** (for example 2 days) next to Can start from. JFM's alert reads, for example, "£640.00 + VAT, can start 28 Dec, takes 1 day", and both show on the quote.
* Migration 0033 `quote_visits`. 495 automatic database checks pass. `JFM_V19.4_update.sql` is safe to run twice. Browser tested from both sides.
* Pushed live with V19.3, 21 Dec 2026, 01:08 (Nai commit 21d2056, Vercel success). Live database updated to V19.4 (with V18.1 to V19.2), 21 Dec 2026, 01:12.

### V19.3: Get quotes beside Raise works order, and new versions load straight away (21 Dec 2026)

* On every open work, **Get quotes** now sits next to **Raise works order**, with a line explaining when to use each. Get quotes opens the building's Quotes tab with the form filled in for that work.
* After V19.2 went live, a computer that already had JFM open kept the old version until it was reloaded twice, so the Quotes tab and button did not show. JFM now checks for a new version every 5 minutes and when you come back to it, and asks "A new version of JFM is ready", with Reload now.
* No database change.

### V19.2: quotes easy to find (21 Dec 2026)

* Quote requests were hard to find, near the bottom of the Accounts tab. Every building now has a **Quotes** tab, next to Works.
* **Get quotes** on every open work: it opens the Quotes tab with the request already filled in for that work (job, what to price, linked to the work).
* **Get quotes** on a resident report once it has a work, in Reports (BR).
* The Accounts tab points to the Quotes tab.
* No database change.
* Pushed live with V19.1, 21 Dec 2026, 00:48 (Nai commit 1481a68, Vercel success). The live database needs JFM_V19.1_update.sql (after V18.1 and V19).

### V19.1: blocks, separate from schedules (20 Dec 2026)

From Kadri: a building must be set up block by block. A lease may allow only one schedule while there are five blocks, and works in one block should reach only that block, even if everyone pays for it.

* Every building has its own list of blocks (People, Blocks): add, rename, remove. Put flats in a block in bulk: find flats by number or a range (1-20), tick all shown, choose the block, save. A summary shows how many flats are in each block and how many are in none.
* Blocks have nothing to do with service charge schedules: who pays for what is unchanged.
* Choose blocks when you share:
  * Calendar events (V19 used schedules for this; it now uses blocks).
  * Notice board posts. Emails for the notice go only to those blocks, and the read count counts only them.
  * Works shared with residents (New work, Who can see it: Staff and residents, then Which blocks).
* Only residents of the chosen blocks see it and are told. Leave blocks empty for the whole building.
* Any calendar event shared by schedule in V19 is taken back to staff only, so nobody sees what they should not.
* Migration 0032 `blocks`. 485 automatic database checks pass. `JFM_V19.1_update.sql` moves a V19 database to V19.1 and is safe to run twice. Browser tested.

### V19: RMC accounts and a shared calendar (20 Dec 2026, major)

**RMC accounts (resident management companies)**
* Most of JFM's clients are RMCs. On request, the CEO (only the CEO, or a master admin) can give a building's RMC its own accounts: directors or the company secretary. Building, Overview, Resident management company (RMC): Add RMC account (name, email, position); they get an invitation by email.
* Access is set per building by the CEO, with the usual UK RMC level as the default:
  * On by default: Works (title, stage, due date, public description), Comment on works, Request a job, Compliance (register, insurance, site inspections), Budget and spend by heading with the reserve fund, Resident reports (anonymised).
  * Off by default: Supplier invoices (last 12 months), Arrears total (a total and how many flats, never who).
  * Never: residents' personal details, individual balances, staff notes, bank details, other buildings.
* The RMC has its own portal: the building, their property manager's contact details, tiles (works in progress, compliance, budget spent, open reports), and a tab for each area they are allowed.
* Comment on works: a conversation between the RMC and the team on each work. Staff see it in the work's detail and reply there. Both sides are told.
* Request a job: it lands in the building's Reports (BR) with the director's name and position, and the RMC follows it.
* Managers see the RMC set up on the building but cannot change it. The CEO can switch an account off at any time. The RMC is told when their access changes. RMC accounts do not vote in residents' polls.

**Calendar events residents can see**
* Building, Calendar: Add an event with a type (key date, planned maintenance, section 20 consultation, works, access needed, meeting, other), a start date and an optional end date for a period (Set the end 30 days after the start for a section 20 consultation), and a note for residents.
* Who can see it: Staff only (the default), All residents, or Leaseholders only, for the whole building or chosen blocks (the building's service charge schedules). Residents are told when it is first shared. Events for all residents cannot mention money.
* Accepted contractor jobs: once the contractor has accepted a job, the manager can Add booked date from the calendar (it starts on the visit date if the contractor booked one), and share it with residents or a block. A job goes on once and is then edited.
* Residents get a Calendar tab: anything happening now with the days left and a progress bar (for example a consultation period), then what is coming by month, with the works due that they can see.

**Behind it**
* Migrations 0030 `rmc` and 0031 `calendar_share`. 474 automatic database checks pass. `JFM_V19_update.sql` moves a V18.1 database to V19 and is safe to run twice. Browser tested as the CEO, a manager, an RMC director, a leaseholder and a tenant.
* Pushed live with V18.1, 20 Dec 2026, 16:25 (Nai commit 102428f, Vercel success). The live database needs JFM_V18.1_update.sql then JFM_V19_update.sql.
* The invite-employee function has an RMC branch: redeploy it in Supabase (Edge Functions, invite-employee) so the CEO can add RMC accounts on the live site.

### V18.1: flats involved in a work, and residents' privacy (20 Dec 2026)

**Flats involved**
* On any work, staff can link the flats it directly involves (Flats involved, in the work's detail). The residents of those flats follow the work even when it is staff only, and nobody else does.
* Can comment: the manager chooses per flat. Each flat has its own private conversation with the team; the team replies in the same thread. Residents are told when they are linked and when the team replies; the building team is told when a resident comments.
* Turn comments off, or remove a flat, at any time. Comments close when the work is complete.
* Already in hand now asks who can follow the work: Only this flat (private, the default) or All residents, and whether the work directly involves their flat so they can comment. The resident's tracker shows the work's progress and their conversation.

**Residents' privacy (fixes a gap on the live site)**
* Until now a resident who could see a shared work could also read its internal note, staff notes, checklist and files through the database, even though the app never showed them.
* Residents now get works only through `resident_works()`: title, stage, due date and the public description. Internal notes, costs, staff notes, checklists, files and assignment are never sent to them.

**Behind it**
* Migration 0029 `work_flats`. 434 automatic database checks pass. `JFM_V18.1_update.sql` moves a V18 database to V18.1 and is safe to run twice. Browser tested on computer and phone.

### V18: the residents' portal (20 Dec 2026, major)

**Report an issue (residents)**
* A new tab for leaseholders and tenants: Report an issue. They choose what it is (leak, lights, lift, doors and keys, heating, bins, cleaning, damage, pests, other), where, a few words, details, Urgent if it is a risk, and up to 4 photos from the phone's camera.
* Each report gets a reference, BR1001 onwards.
* Your reports: each shows as Reported until the team accepts it, then a progress tracker: Reported, Accepted, In progress, Fixed, with a progress bar, the latest update, the linked work and its stage, and every update with who and when. They are told at every step.

**Reports (BR) (staff)**
* A new tab on every building, Reports (BR), with an i that explains on hover: Maintenance reported by residents. A red count shows new reports.
* Each report shows who reported it and their flat (for example Priya Patel, flat 42, leaseholder), what, where, photos, and the tracker.
* Accept, In progress or Post an update, Create a work, Fixed (needs what was done), Mark urgent, Close.
* Already in hand: when the problem is already being dealt with, link the report to the work underway instead of raising a new one. The resident is told and follows that work's progress. If the work was internal, it is shared with residents (its stage and public description only).
* New reports alert the building's lead and team at once, with who reported it; urgent ones also alert the CEO and senior managers, in red.

**Polls (notice board)**
* Staff add a poll to a building: question, more detail, 2 to 6 answers, all residents or leaseholders only, closing date (up to 90 days). Residents are told straight away.
* Residents vote with one tap and can change their vote until it closes. They see the results once they have voted.
* Staff see results and turnout at any time, and can close a poll early. Polls for all residents cannot mention money.

**Behind it**
* Migration 0028 `resident_portal`. Residents see only their own reports and never anyone else's vote.
* 415 automatic database checks pass. `JFM_V18_update.sql` moves a V17.1 or V17.2 database to V18 and is safe to run twice. Browser tested on computer and phone.
* Pushed live with V17.2, 20 Dec 2026, 13:08 (Nai commit 5efaed9, Vercel success). The live database needs JFM_V18_update.sql.

### V17.2: spacing around Period (19 Dec 2026)

* History tab: the Period box sat squashed inside the top of the list. It now sits in its own heading row (History, the number of changes, then Period) with room above and below, on computer and phone.
* Building inbox: room above and below the Period box.
* No database change.

### V17.1: quote requests (19 Dec 2026)

From Kadri's note that Re-Leased raises jobs and quotes: the platform now asks contractors for quotes, not only works orders. Numbered 17.1 because V17 is already live.

**For JFM (building, Accounts, Quote requests)**
* Ask for quotes: the job, what to price, budget heading, schedule, the date quotes are due and when the job is needed. Tick the contractors to ask. A contractor with expired insurance cannot be asked.
* Each contractor gets an alert (and an email once email is connected).
* Quotes arrive side by side, cheapest first and marked Cheapest, with their items, notes, start date, how long the quote is valid and the quote PDF.
* Accept one: the works order is raised from it with the quote's items and reference (Q1001 and so on). Up to the £5,000 limit it is issued straight away, above that it goes to the CEO or a senior manager. The winner is told; the others are thanked and told they were not chosen.
* Ask another contractor while the request is open, or cancel it with a reason (everyone still asked is told).
* An expired quote cannot be accepted. Closed requests are kept and can be shown.

**For contractors (their account, Quotes tab)**
* A banner and a count when there is something to price.
* Send a price, as one figure or broken into items, with valid until, can start from, notes and a PDF. They can send a new quote while the request is open.
* Or Cannot quote, with a reason: JFM is told straight away so they can ask someone else.
* They see Sent, Accepted or Not chosen.

**Behind it**
* Migration 0027 `quotes`. Contractors only ever see their own quotes, never anyone else's price.
* 386 automatic database checks pass. `JFM_V17.1_update.sql` moves a V17 database to V17.1 and is safe to run twice.
* Pushed live 19 Dec 2026, 11:52 (Nai commit 26171d0, Vercel success). Live database updated to V17.1, 19 Dec 2026, 11:54.

### V17: the contractor account, to the standard of the rest (18 Dec 2026, major)

Contractors sign in to their own account (for example northway, password jfm2026, in the demo). It is rebuilt in the platform's own style, with Check your work before anything is sent.

**Alerts**
* Every new works order, message, reminder, invoice decision and payment reaches the contractor in their account straight away, with a bell and a count.
* "Turn on alerts" in their account: alerts on their phone or computer even when the page is closed.
* By email too, once email is connected (the same Resend settings the building inboxes use). Without it, nothing else changes.

**The job, step by step**
* A new job shows first: Accept, or Decline with a reason. A declined job goes straight back to JFM as urgent, and staff send it to another contractor in one tap (Contractors, Works orders, Send to this contractor). The new contractor is told at once.
* Book the visit: date, time and who is coming. JFM is told, and the visit shows on the building's Calendar.
* Update progress: on site, in progress, waiting for parts, with a note.
* Add photos and files: before, after, certificates or reports, from the phone's camera.
* Job done: needs at least one photo of the finished work and who signed it off on site (for example the concierge).
* Send the invoice with the PDF. If it is more than 10% over the order, the contractor is warned first and JFM is told, as urgent.
* A step bar on every job: New, Accepted, Visit booked, On site, Job done, Invoiced, Approved, Paid.

**On every job**
* The building's address with Open in Maps, the access details (key safe, entry), parking and site contacts from the Site tab, and the JFM contact with their phone.
* The order's items and total, their quote reference and terms, and Download works order, PDF.
* The full history of the job.

**Money**
* Invoices tab: every invoice with its status: With JFM for approval, Approved (payment follows), Not approved (with the reason), or Paid with the date. The contractor is told at each change.
* The same invoice number cannot be sent twice.

**Their own compliance**
* Your company tab: contact details, insurance (insurer, policy, public and employers liability cover and expiry), certificates with expiry, documents (insurance certificate, accreditations, RAMS, health and safety policy), and their workers with site card expiry. JFM is told what changed.
* Warnings 30 days before, and on the day, that insurance, a certificate or a worker's site card expires: to the contractor and to the CEO and senior managers, each once.

**For JFM**
* A job not accepted within 24 hours: a reminder to the contractor and a note to JFM.
* Contractors, Works orders shows the booked visit, a declined job with its reason, photos, and the sign off. Insurance shows the contractor's own documents and when they last updated them.
* Adding a contractor asks for the name in the platform's own dialog.
* The reminders and warnings run every morning, and whenever staff or a contractor open the app.

**Live database and email**
* Run supabase/JFM_V17_update.sql once (after V16). Tested twice on a copy of the V16 database.
* For emails to contractors: in Supabase, set the RESEND_API_KEY and MAIL_FROM_DOMAIN secrets (and SITE_URL if the site moves), and redeploy send-push with the new supabase/functions/send-push/index.ts.
* Pushed live with V16.1, 18 Dec 2026, 23:05 (Nai commit a0eaf8a, Vercel success). Live database updated to V17, 18 Dec 2026, 23:07.
* 366 automatic database checks pass, plus a browser test of the whole job from accepting to the invoice, the staff view and the calendar, on computer and phone.

### V16.1: spacing on Demands (18 Dec 2026)

* Demands: the heading no longer runs into the landlord's name box; there is room above every outlined box (landlord details, new demands, ground rent notices) and between them, on computer and phone.
* The same room above the boxes in the Ledger (transfer, journal, filters), and below every section heading on a building's tabs.
* Ground rent: the date due box is labelled "Date due" (it was cut off), with the 30 to 60 days rule in the note under it.

### V16: a double entry ledger for every building (16 Dec 2026, major)

Checked against what block management accounting needs: a double entry ledger per building with the service charge, reserve fund and ground rent kept separate.

**The ledger**
* Every building has its own double entry ledger. Each entry is numbered, dated, balances to the penny in each fund, and can never be changed or deleted. A correction is a new entry, so the full trail stays.
* Three funds are kept apart in every entry: Service charge, Reserve fund and Ground rent (commercial rent goes with ground rent). Each fund has its own balance sheet and its own income and expenditure.
* The platform posts the entries itself, from what staff already do:
  * Service charge demands are split between the service charge and the reserve fund, using each schedule's reserve fund contribution.
  * Balancing charges and credits, ground rent and commercial rent (with VAT kept separately) are posted to their own accounts.
  * An approved invoice is posted to expenditure and owed to the supplier; paying it clears the supplier.
  * Bank lines and cheques or cash entered by hand are posted when they come in. Money received is split across the funds the flat owes, in proportion; anything over is a credit on the service charge.
  * A cancelled demand, an undone match or a bounced cheque is reversed in the ledger, never removed.
* Invoices can now be paid from the service charge or the reserve fund (Paid from, on the invoice). It can only be changed while the invoice waits for approval.
* A chart of 17 accounts: client bank account, payments not yet banked, supplier payments not yet on the statement, leaseholder debtors, supplier creditors, VAT on rent, bank lines to identify, fund brought forward, transfers between funds, service charge, reserve fund contributions, ground rent, commercial rent, balancing charges, other income, expenditure by budget heading, and bank charges.

**On the Accounts tab: Ledger**
* Three checks at the top, always live: debits equal credits in every fund; the ledger's bank balance equals the client account; every flat's balance equals the ledger. If anything ever differs, it says which flats, and the CEO, a senior manager or a master admin can bring the ledger into line with an adjustment kept in the history.
* A card for each fund: what is in the bank, owed by leaseholders, owed to suppliers, the fund balance, then brought forward, transfers, income, expenditure and the surplus or deficit for the year. Filter by fund.
* Trial balance at the year end, and the journal with every entry and its lines, filtered by fund, account or flat.
* Transfer between funds, for example the year's contribution into the reserve fund (staff on the building).
* Manual journal for accruals, prepayments and corrections (CEO, senior manager or master admin). It must balance in each fund, and the bank and leaseholder debtors cannot be journalled.
* Close the year (CEO, senior manager or master admin): each fund's income and expenditure is carried into its balance brought forward, so the reserve fund carries forward year to year. Nothing can then be posted in the closed year; anything late goes into the next year.
* Download ledger, Excel: trial balance, balance sheet of each fund, income and expenditure, and every entry in the year, for the accountant and the auditor.

**Ground rent notices**
* Accounts, Demands, Ground rent notices: choose the period, preview each flat's ground rent from its lease (whole months as twelfths), then issue. Each notice is posted to the flat's balance and to the ground rent fund.
* The notice follows section 166 of the Commonhold and Leasehold Reform Act 2002: the landlord's name and address, the period, and a date due between 30 and 60 days after the notice (the platform refuses anything else).
* The prescribed notes are pasted once by the CEO, a senior manager or a master admin in Settings, Demands, and print on their own page. The platform never writes them itself.

**Leaseholders**
* "What you owe, by fund" under How your service charge is worked out: service charge, reserve fund and ground rent. Staff see the same on each flat.

**Live database**
* Run supabase/JFM_V16_update.sql once (after JFM_V15.3_update.sql). It brings every building's existing figures into the ledger as opening balances: the client account's opening balance (the building's reserve, up to that balance, goes to the reserve fund), every demand, invoice, bank line and payment, then an opening balance for each flat so the ledger agrees with today's balances. Safe to run again: it only posts what is missing. Tested twice on a copy of the V15.3 database: every building balanced and agreed with the bank and every flat.
* Fresh installs: supabase/JFM_clean_setup.sql (now 25 parts).
* Pushed live with V15.2 and V15.3, 18 Dec 2026, 17:38 (Nai commit a6e8ce6, Vercel success). The live database needs JFM_V15_update.sql, JFM_V15.3_update.sql and JFM_V16_update.sql, in that order.
* 336 automatic database checks pass, plus a browser test of the ledger, transfers, journals, ground rent notices, closing a year and the leaseholder's view.

### V15.3: one site inspection a month for every building (15 Dec 2026)

* Every building is inspected once a month, as standard across the board.
* At the start of each month every building gets a work, "Monthly site inspection: December 2026", owned by its lead and due on the last day of the month. It is created when staff open the app (and every morning where the database runs scheduled jobs), and never twice for the same building and month.
* Finishing a site inspection completes that month's work by itself. A month that is missed shows as an overdue work on Portfolio's Needs attention.
* Site inspection tab: a banner shows this month's status ("due by 31 Dec 2026, 16 days left" or "done 15 Dec by Kadri, next due in January") and flags the month before if it was missed.
* Portfolio: a tile "Inspected this month: 3 of 9". In the last week of the month every building not yet inspected is listed under Needs attention, opening straight on its Site inspection tab.
* Includes V15.2 (rebuilt after a workspace reset).
* 294 automatic database checks pass. Live database: run supabase/JFM_V15.3_update.sql once (it includes V15.2).

### V15.2: urgent set up reminder for the CEO (14 Dec 2026)

* Until the Summary of tenants' rights and obligations is entered, the CEO gets an urgent red pop up (and a phone alert if alerts are on): "Action needed before any demand can be issued". Do it now opens Settings straight at Demands: summary of rights. Later hides it until next time; it keeps coming back until the summary is saved, then clears itself for everyone.
* Others do not get it; leaseholders never trigger it.
* Live database: included in supabase/JFM_V15.3_update.sql.

### V15.1: documents on insurance, contractors by distance, clearer works order items (13 Dec 2026)

* Insurance renewals: each building's card lists the documents uploaded to its insurance renewal task. Tap one to open it. Upload policy document adds a new one (it creates the renewal task if there is none), and Open renewal task opens the task.
* Contractors is no longer in the main menu. Each building's Accounts tab has Contractors with a search (name or trade), a trade filter, and Nearest first: each contractor shows how many miles they are from the building, from the building's postcode (its address on the Site tab) and the contractor's base postcode (new field on the contractor). Distances use postcodes.io, free UK open data, and are remembered on the device. All contractors is one tap away from there.
* Raise works order: every item is now its own numbered box with labels (Item and description, Quantity, Price each, Line total), empty boxes show an example, the price starts empty instead of 0, and + Add another item is clear. Checked on a phone in dark mode.
* Live check, 13 Dec 2026: the View as bar works on the live site (seen viewing as Kadri on a phone).
* Pushed live with V15, 14 Dec 2026, 11:53 (Nai commit 0aa3525, Vercel success). The live database needs JFM_V15_update.sql.

### V15: closing the gaps with Blockman, Cortile and Re-Leased (13 Dec 2026)

A major version: everything still missing before Blockman, Cortile and Re-Leased can be switched off, apart from the Xero sync (decided later).

**Issuing demands (Blockman)**
* Accounts, Demands: choose the quarter, the date of demand and the due date, Preview each flat's demand (its share of each schedule for the quarter, from its lease schedules), then Issue. Each demand is posted to the flat's balance and kept in the history. A quarter cannot be demanded twice.
* Every demand carries the landlord's name and address (Landlord and Tenant Act 1987, section 47) and the address for notices (section 48). Staff enter them per building. Residential demands also carry the Summary of tenants' rights and obligations on its own page: the CEO, a senior manager or a master admin pastes the exact wording once in Settings, Demands. The platform will not issue a residential demand without these, because a demand without them can be withheld.
* PDF of one demand or the whole run; Email to leaseholders from the building inbox (the full demand, how to pay, the landlord details and the summary); flats with no email address are listed to post.
* A wrong demand is cancelled with a reason, never deleted; the balance goes back down and that flat can be demanded again.
* Statements now show exactly what was demanded once demands are issued for the year. Leaseholders see My demands and download each one.

**Year end accounts (Blockman)**
* Accounts, Year end accounts: for each year, budget against actual for every schedule (reserve contributions count as spent as budgeted), the deficit or surplus, and each flat's balancing charge or credit from its lease schedules.
* Download accounts pack, Excel: summary, income and expenditure, balancing per flat, demands, receipts and the audit trail, for the accountant and auditor.
* Record the certified accounts (accountant and date), then Issue balancing: charges and credits become demands on each balance, once only. A warning shows if the year ended more than 18 months ago (section 20B).

**Alerts when JFM is closed (Cortile)**
* Phone and computer alerts now arrive even when JFM is closed (Web Push), and tapping one opens JFM. On iPhone, JFM must be added to the Home Screen first.
* Needs the send-push function on Supabase; a master admin then taps Set up alerts when JFM is closed in Settings, once. No keys to copy: the function makes its own and keeps them in the database.

**Commercial leases (Re-Leased)**
* Accounts, Commercial leases: tenant company, term, yearly rent, quarterly (quarter days) or monthly, VAT at 20% if the landlord has opted to tax, rent review date and basis, break date and notice, deposit.
* Coming up: lease ends within a year, rent reviews within six months, and the last day to serve break notice.
* Rent demands for a quarter day or the 1st of the month, with VAT shown separately, posted to the unit's balance and listed under Demands. Commercial units get no residential summary of rights.

* 284 automatic database checks pass, plus browser tests of every new screen and all earlier ones.
* Live database: run supabase/JFM_V15_update.sql once. Fresh installs: supabase/JFM_clean_setup.sql (now 21 parts).

### V14.7: View as switch at the top (12 Dec 2026)

* Master admins (Naim, Marc) get a bar at the top of every page: View as Me, CEO, Kadri, Account manager, Tenant. One tap shows the platform exactly as that person sees it, with their access; the button you are on is lit. Me takes you back.
* You can hop straight from one person to another without going back to yourself first. Every switch is written to the change record.
* New demo person: Jordan Hale, Account Manager, on Saffron Square and Spline Place (sign in: jordan).
* Live site needs two things in Supabase: the view-as function (Edge Functions, deploy, name view-as, paste supabase/functions/view-as/index.ts), and supabase/JFM_V14.7_account_manager.sql run once in the SQL editor. Without the function, the bar says switching is not set up yet.
* The clean setup file is now supabase/JFM_clean_setup.sql.
* Pushed live 12 Dec 2026, 18:49 (Nai commit 7ca203c, Vercel success).
* view-as function deployed and account manager added to the live database, 12 Dec 2026, 18:52.

### V14.6.1: pages blank on the live site (12 Dec 2026)

* Fixed: on the live site, Site inspection and several other building tabs showed nothing, while Works and Invoice approvals worked. Each page opened its own live update link under the same name; Supabase hands back the one already running, and it refuses new listeners once started, so those pages failed to draw. The preview never showed it because the demo has no live updates.
* Now the whole app shares one live update link and tells each page which table changed. Same for your own activity feed.
* Pushed live 12 Dec 2026, 16:33 (Nai commit 9d240de, Vercel success).

### V14.6: each building's own service charge year (11 Dec 2026)

Pushed live 12 Dec 2026, 12:43 (Nai commit 68cf0b9, Vercel success). Includes V14.4 and V14.5.
Live database set up to V14.6 on 12 Dec 2026, 16:21, with the clean setup file (supabase/JFM_V14.6_clean_setup.sql), which clears a half finished V14 setup first. Setup files can now run again safely.

Kadri confirmed the year end varies by building, set by the terms of the lease.

* Every building has its own service charge year end (the last day of any month). Battersea Reach and Tamesis Place run January to December. In the demo, Spline Place now runs January to December too.
* Accounts shows "Service charge year: 1 Jan 2026 to 31 Dec 2026, set by the lease", with Change year end. Changing it moves the budget years with it: the current budget becomes the year ending on the new date, and each earlier year the one before. Check your work first, and it is kept in the history.
* Everything follows the building's own year: budgets and the year chips, spend to date, approving invoices, the leaseholder's breakdown and spend, contracts paid this year, client packs, all buildings accounts and statements.
* Statements and quarters: Q1 starts on the first day of the building's year (for a December year end: January, April, July, October).
* Budget upload: reads the year from the file. If the file's year ends in a different month, it offers to change the building's year end first. You choose whether the budget is for this year or next year, and a budget titled for a later year (Battersea Reach 2027) goes into next year by default.
* 228 automatic database checks pass. The database setup is now 18 parts.

## Where we are (16 Dec 2026)

* V23 is live at nai-jet.vercel.app (pushed 29 Dec 2026), with its own live database. It is the task manager (instead of Asana) and the finance system (instead of Blockman), with every change confirmed live and sealed with its exact time.
* V13.13 is at nai-jet.vercel.app/v13/.
* Asana and Blockman: replaced in the platform (V15 added issuing demands and year end accounts; V16 the double entry ledger with separate funds and ground rent). Cortile: replaced, including alerts when the app is closed (V15). Re-Leased: replaced for flats and commercial leases (V15). Still to do: the Xero sync, real JFM data and the pilot.
* All people, buildings and figures are still fictional demo data. Change the demo passwords before any real data.

## Features to come (agreed 25 Dec 2026, not yet scheduled)

Gaps left against the competition, in the order to build them once JFM is live:

1. **Xero sync**: two way link between each building's ledger and Xero. Until then, export the ledger to Xero as a file.
2. **Online payments**: leaseholders pay demands by card or Direct Debit from the app or the demand email. Quick route first: a hosted payment page (for example GoCardless or Stripe) linked from each demand, matched back to the flat automatically.
3. **Live bank feeds (Open Banking)**: transactions come in by themselves instead of uploading a statement file; matching stays the same.
4. **Parcels and amenity booking**: concierge logs a parcel and the resident is told; residents book shared rooms or spaces.
5. **App store apps**: publish the iPhone and Android versions (the projects already exist).

Before any of these, the go live steps: email connected on JFM's domain, demo passwords changed, real data imported from Blockman, the repository made private, and a pilot on one building.

## Where to go next

1. Run install_v14.sql so V14 shares changes live, then test with JFM. Done: everything moved into V14 (Ionic, Angular, Supabase). Done: works, tasks, site inspection, compliance, documents, site, assets, calendar, people, leaseholder record, mail merge, accounts, invoices, orders, contractors, client account, reconciliation, team, assignment, bell, clients, inboxes, Outlook, notices, settings and the phone app. Every V13 feature is now in V14, and every smaller V13 detail followed in alphas 9 to 13. Next: put V14 online (GitHub repository, Supabase London project, Vercel), test with JFM, then switch off V13. New features go into V14 only.
2. Real data: JFM's buildings, flats, leaseholders and bank statements, once the new sign in and security are in place.
3. Accounting: issuing demands and year end accounts built in V15; the double entry ledger with separate funds in V16. Xero sync still to decide.
4. Asana and Blockman are replaced (V14 alpha 15, V15). Cortile and Re-Leased gaps closed in V15.
5. Pilot with one JFM team, then the PHM rollout.
6. Company sign up form (at the end of the build): every new company answers it, and the platform is set up from the answers. Things known so far to vary by company or building:
   * Service charge year end per building, from the lease (built in V14.6).
   * Service charge schedules, apportionment method (percentage, fixed, equal) and demand frequency (yearly, half yearly, quarterly).
   * Unit code format (for example SAF-0042, 70605/536, P11CEF/023).
   * Approval limit for invoices and works orders (£5,000 at JFM) and who approves above it.
   * Positions and who sees which buildings; client money account per building; Direct Debit or standing order.
   * Which systems are being replaced (Asana, Blockman, Re-Leased, Cortile) and which stay connected (Outlook).
   * Branding and letterhead for works orders, statements and letters.
   * Site inspection frequency: monthly is the standard (V15.3); a company could choose a different standard at sign up.
   * Contractor rules: how long a contractor has to accept a job (24 hours at JFM), how much over the order an invoice can be before it is flagged (10%), and whether a finished job needs photos and a sign off.
   * Which funds each building keeps (service charge, reserve fund, ground rent), how much of the opening bank balance is reserve, and how money received is split between funds (in proportion at JFM).
   * The building's blocks and which flats are in each (separate from schedules).
   * Which RMC access is offered by default, and whether managers (not only the CEO) may add RMC accounts.
   * Release rule: anything a company must set up before going live (summary of rights first) reaches its CEO as an urgent pop up that opens the exact setting (built in V15.2).
