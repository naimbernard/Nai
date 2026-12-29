# One Block by Mavorra: how every company is set up

The same steps, in the same order, for every company. JFM follows them too. Nothing depends on a named person: each step belongs to a role.

## Part 1. Mavorra: a new site for the company

Each company has its own database and its own site, built from the same code.

1. **Agree who owns the accounts.** The company owns and pays for its Supabase and Vercel accounts. Mavorra is added as a named administrator.
2. **Make its database.** New Supabase project, London region. In Authentication, Users, add the CEO and the Mavorra administrator with their real emails.
3. **Make its set up file.** `node scripts/new-company.mjs --name "Acme Block Management" --short ACME --person "ceo|Ann Lee|ann@acme.co.uk|CEO" --person "admin|Naim Bernard|...|Master Admin"`. Run the file it makes in the SQL Editor. It holds no demo data and refuses to run on a database that is already set up.
4. **Make its site.** New Vercel project from the same repository, with COMPANY_SHORT, COMPANY_NAME, SUPABASE_URL and SUPABASE_ANON_KEY (the public key only). The build stops if the database is JFM's or the key is the secret one.
5. **Deploy the functions.** invite-employee, view-as, send-email, draft-tasks and send-push. Set COMPANY_SHORT as a function secret, and the email settings for the company's own domain.
6. **Check it.** Sign in as the CEO. The name, icon and messages must all be the company's.

Later updates: run the update file through `node scripts/new-company.mjs --update <file> --name ... --short ...` so the messages carry the company's name.

## Part 2. The company's CEO: Company set up (in the menu)

| Step | Needed for |
|---|---|
| 1. Company details | Every letter, works order, demand and official form. Also the payment reference and the amount above which the CEO approves |
| 2. Logo | Works orders |
| 3. Team | Building managers, accounts |
| 4. Buildings and flats | One Excel workbook: buildings, flats, leaseholders, bank accounts, opening balances |
| 5. Summary of tenants' rights | Residential demands. The company pastes the official text; Mavorra does not write it |
| 6. Ground rent notes | Only if any flat pays ground rent |
| 7. Privacy notice checked | Before real residents use it |
| 8. Phone alerts | Alerts with the screen off |

## Part 3. Every building: the same ten steps

| Step | Who |
|---|---|
| Address | Building manager |
| Manager | CEO |
| Flats and leaseholders | Building manager |
| Landlord | Building manager |
| Client bank account | Accounts |
| This year's budget | Accounts |
| Shares add up to 100% | Accounts |
| Compliance dates | Building manager |
| Information for residents | Building manager |
| Official forms | Building manager |

Official forms are answered once, on one building, then copied to the rest with one button. Only the higher-risk question is asked for each building.

The platform ticks each step from the data. Nobody ticks anything by hand.

## Part 4. Ready to go live when

* Every company step and every building step is ticked.
* The three totals on the workbook check screen (owed, in credit, in the bank) match the old system on the same day.
* Each building's Ledger shows its checks in green.
* One building has been used for a full month before the rest.

## Not covered yet

* Residents' sign ins: staff, contractors and RMC directors can be invited from the platform; leaseholders and tenants cannot yet.
* Colours are the same for every company.
* The contract: who owns the accounts, who is responsible for a breach, and what happens at the end.
