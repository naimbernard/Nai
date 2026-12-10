# JFM Property Platform: version history

**Current version: V14.1** (9 Dec 2026). V14 is live at nai-jet.vercel.app. V13.13 is the last V13 version: it stays available at nai-jet.vercel.app/v13/.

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

## Where we are (9 Dec 2026)

* V14 is live at nai-jet.vercel.app. It is the task manager (instead of Asana) and the finance system (instead of Blockman), with every change confirmed live and sealed with its exact time.
* V13.13 is at nai-jet.vercel.app/v13/.
* V14 shares the Supabase project with V13. Until install_v14.sql is run in the Supabase SQL editor, V14 runs as the demo.
* All people, buildings and figures are fictional demo data. Change the demo passwords before any real data.

## Where to go next

1. Run install_v14.sql so V14 shares changes live, then test with JFM. Done: everything moved into V14 (Ionic, Angular, Supabase). Done: works, tasks, site inspection, compliance, documents, site, assets, calendar, people, leaseholder record, mail merge, accounts, invoices, orders, contractors, client account, reconciliation, team, assignment, bell, clients, inboxes, Outlook, notices, settings and the phone app. Every V13 feature is now in V14, and every smaller V13 detail followed in alphas 9 to 13. Next: put V14 online (GitHub repository, Supabase London project, Vercel), test with JFM, then switch off V13. New features go into V14 only.
2. Real data: JFM's buildings, flats, leaseholders and bank statements, once the new sign in and security are in place.
3. Accounting still to build: issuing demands, year end accounts, Xero sync.
4. Asana and Blockman are replaced (V14 alpha 15). Next: Cortile, then Re Leased.
5. Pilot with one JFM team, then the PHM rollout.
