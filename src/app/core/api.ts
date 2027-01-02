import { PurchaseOrder, Doc } from './models';
import { DraftTask } from '../shared/survey';
import { emailDraft } from '../shared/email-draft';
import { LedgerEntry, LedgerStatus, TrialRow, GroundRentRow, UnitFunds, Fund, CommercialLease, YearEndFigures, YearEndAccount, YearEndCheck, SetupStatus, BuildingForm, FutureItem, FutureNotice, Adjustment, ContractorBank, PaymentRun, Demand, DemandRow, DemandSettings, Apportionment, ChargeLine, Frequency, Schedule, Activity, BankAccount, Building, Client, Contractor, Email, Notice, NoticeRead, StaffLink, BudgetLine, BuildingFacts, NewTask, Profile, Table, Task, TaskFile, TaskNote, TaskStep, Unit , AccFigs, AccountsVersion, Spend, LedgerCheck, Complaint, ResidentReport, Poll } from './models';

/** Everything the app reads or writes goes through this. Two versions: the real Supabase one and an in memory demo. */
export abstract class DataApi {
  /** V20.6: the newest version is announced to every open screen the moment anyone opens it, so all update within
   *  seconds of a release. Each screen still confirms against version.json before reloading. */
  onRelease(_cb: (version: string) => void): void { /* demo: version.json checks only */ }

  abstract readonly demo: boolean;
  abstract signIn(email: string, password: string, keep?: boolean): Promise<Profile>;
  abstract resetPassword(email: string): Promise<void>;
  abstract restore(): Promise<Profile | null>;
  /** Master admins only: see the platform as another account, with its own access rules. */
  abstract viewAs(profileId: string): Promise<Profile>;
  /** Back to the master admin's own account. */
  abstract backToMe(): Promise<Profile>;
  /** The master admin's id while viewing as someone else, otherwise null. */
  abstract viewingFrom(): string | null;
  /** Splits an email into draft works: Claude where it is set up, otherwise the built in rules. Nothing is created. */
  abstract draftTasks(subject: string, body: string, ctx?: { from?: string; buildings?: { id: string; name: string }[] }): Promise<{ tasks: DraftTask[]; notTasks: string[]; ai: boolean }>;
  abstract signOut(): Promise<void>;
  abstract people(): Promise<Profile[]>;
  abstract buildings(): Promise<Building[]>;
  abstract units(buildingId: string): Promise<Unit[]>;
  abstract budget(buildingId: string): Promise<BudgetLine[]>;
  /** Staff on the building: names, lease and contact details of a flat. */
  abstract updateUnit(id: string, patch: Partial<Unit>): Promise<Unit>;
  abstract tasks(opts: { buildingId?: string; personal?: boolean; assigned?: boolean }): Promise<Task[]>;
  abstract createTask(t: NewTask): Promise<Task>;
  /** V23.11: tells the building's team what was just put on its calendar. */
  abstract calendarTell(ids: string[]): Promise<void>;
  /** Called by createTask. Waits a moment, so several added together (from a report or an email) make one message, and a colleague
      asked to take it on is not told twice. Sent at once if the app is closed or put away. */
  private calIds: string[] = []; private calT?: ReturnType<typeof setTimeout>; private calOn = false;
  protected added(t: Task) {
    if (!t.building_id || !t.due) return;
    const send = () => { clearTimeout(this.calT); const ids = this.calIds; this.calIds = []; if (ids.length) this.calendarTell(ids).catch(() => undefined); };
    if (!this.calOn && typeof document !== 'undefined') { this.calOn = true; document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') send(); }); }
    this.calIds.push(t.id); clearTimeout(this.calT); this.calT = setTimeout(send, 2500);
  }
  abstract updateTask(id: string, patch: Partial<Task>): Promise<Task>;
  abstract steps(taskId: string): Promise<TaskStep[]>;
  abstract addStep(taskId: string, body: string, position: number, extra?: { owner_id?: string | null; due?: string | null }): Promise<TaskStep>;
  abstract setStep(id: string, done: boolean): Promise<void>;
  abstract deleteStep(id: string): Promise<void>;
  abstract notes(taskId: string): Promise<TaskNote[]>;
  abstract addNote(taskId: string, body: string, fileId?: string | null): Promise<TaskNote>;
  abstract files(taskId: string): Promise<TaskFile[]>;
  /** Saves a file against a task (10 MB limit). */
  abstract addFile(taskId: string, file: File): Promise<TaskFile>;
  abstract fileUrl(f: TaskFile): Promise<string | null>;
  /** Sends a bell notification to a colleague. */
  abstract notify(toId: string, body: string, taskId?: string | null, urgent?: boolean, link?: string | null): Promise<void>;
  /** My bell: newest first. */
  abstract notices(): Promise<Notice[]>;
  abstract markRead(ids: string[]): Promise<void>;
  /** Team (CEO, senior managers): who works where. */
  abstract staffLinks(): Promise<StaffLink[]>;
  abstract setStaff(buildingId: string, profileId: string, on: boolean): Promise<void>;
  abstract updateBuilding(id: string, patch: Partial<Building>): Promise<Building>;
  abstract updateProfile(id: string, patch: Partial<Profile>): Promise<Profile>;
  /** Creates the person and emails them a sign in invitation (live database: the invite-employee function). */
  abstract addEmployee(p: { full_name: string; short_name: string; email: string; title: string; role: Profile['role']; sees_all: boolean }): Promise<Profile>;
  abstract clients(): Promise<Client[]>;
  /** A building inbox, or my own inbox when buildingId is null. */
  abstract emails(buildingId: string | null): Promise<Email[]>;
  /** Sends from a building inbox or my own. Goes out through the send-email function on the live database. */
  abstract sendEmail(e: Partial<Email>): Promise<Email>;
  abstract markEmail(id: string, patch: Partial<Pick<Email, 'read_at' | 'task_ids'>>): Promise<void>;
  /** A resident reports an issue: it arrives in their building inbox. */
  abstract report(buildingId: string, subject: string, body: string): Promise<void>;
  abstract noticeReads(buildingId: string): Promise<NoticeRead[]>;
  abstract readNotice(noticeId: string): Promise<void>;
  /** V19.7: staff upload a file for a notice on a building; anyone who can see the notice can open it. */
  abstract noticeUpload(buildingId: string, file: File): Promise<import('./models').NoticeFile>;
  abstract noticeFile(path: string): Promise<string | null>;
  /** V23.7: attachments sent with letters and their emails. */
  abstract letterUpload(buildingId: string, file: File): Promise<import('./models').NoticeFile>;
  abstract letterFile(path: string): Promise<string | null>;
  /** V23.12: a building document with its file, up to 25 MB. Nothing is listed unless the file was stored. */
  abstract addDocument(d: Pick<Doc, 'building_id' | 'name' | 'category' | 'visibility' | 'date'>, file: File | null): Promise<Doc>;
  /** Adds the file to a document that was listed without one. */
  abstract attachDocument(d: Doc, file: File): Promise<Doc>;
  abstract documentUrl(d: Doc): Promise<string | null>;
  abstract removeDocument(d: Doc): Promise<void>;
  /** A resident raises a complaint for their own building. */
  abstract raiseComplaint(c: Pick<Complaint, 'category' | 'subject' | 'details'>): Promise<Complaint>;
  abstract saveClient(c: Partial<Client>): Promise<Client>;
  /** Building-level records: assets, key dates, compliance, inspections, documents. Same access rules as the database. */
  abstract list<T>(table: Table, buildingId: string): Promise<T[]>;
  /** Contractors are shared by the whole company. */
  abstract contractors(): Promise<Contractor[]>;
  /** The building's client money account (staff, and leaseholders to pay into). */
  abstract bankAccount(buildingId: string): Promise<BankAccount | null>;
  abstract saveBankAccount(a: BankAccount): Promise<BankAccount>;
  abstract saveContractor(c: Partial<Contractor>): Promise<Contractor>;
  abstract insert<T>(table: Table, row: Partial<T>): Promise<T>;
  abstract update<T>(table: Table, id: string, patch: Partial<T>): Promise<T>;
  abstract remove(table: Table, id: string): Promise<void>;
  /** Staff on a building can change its site information and facts, nothing else. */
  /* V20: data protection */
  abstract privacyGet(): Promise<any>;
  abstract privacyAccept(version: number): Promise<void>;
  abstract privacySet(body: string, askAgain: boolean, final: boolean): Promise<void>;
  abstract privacyPublic(): Promise<string | null>;
  /* V20: residents' portal */
  abstract setResidentInfo(buildingId: string, info: Record<string, string>): Promise<void>;
  abstract myDetails(): Promise<any>;
  abstract detailRequest(changes: Record<string, any>, note: string): Promise<void>;
  abstract detailDecide(id: string, ok: boolean, why: string): Promise<void>;
  abstract detailConfirm(): Promise<void>;
  abstract detailRequests(buildingId: string): Promise<import('./models').DetailRequest[]>;
  abstract setBuildingInfo(buildingId: string, site?: Record<string, string> | null, facts?: BuildingFacts | null): Promise<Building>;
  /** Accounts uploads: every version kept, staff only. */
  abstract accountsVersions(buildingId: string): Promise<AccountsVersion[]>;
  /** Applies new figures for this year in one step and returns the new version number. */
  abstract applyAccounts(buildingId: string, figs: AccFigs, changes: string[], file?: File | null, restoredFrom?: number | null): Promise<number>;
  /** Approved invoices this year, for leaseholders. */
  abstract buildingSpend(buildingId: string): Promise<Spend[]>;
  abstract wantDirectDebit(yes: boolean): Promise<void>;
  abstract activity(opts: { buildingId?: string; rowId?: string; limit?: number }): Promise<Activity[]>;
  /** Calls back whenever anything changes, from this device or anyone else's. Returns an unsubscribe function. */
  /** Live changes, batched: the table and, when known, the buildings and row ids it touched (null = could be any). */
  abstract onChange(cb: (table: string, info?: { b: string[] | null; ids: string[]; rows?: any[] }) => void): () => void;
  /** The database confirming back each change you make, with its exact time. */
  abstract onMyActivity(cb: (a: Activity) => void): () => void;
  /** Checks the sealed change record for your company (CEO and senior managers). */
  abstract verifyLedger(): Promise<LedgerCheck>;
  /* V14.4: service charge schedules, apportionments and the budget upload. */
  abstract schedules(buildingId: string): Promise<Schedule[]>;
  abstract apportionments(buildingId: string): Promise<Apportionment[]>;
  abstract unitCharge(unitId: string, yearEnd: string): Promise<ChargeLine[]>;
  abstract importBudget(buildingId: string, yearEnd: string, sched: { no: number; name: string }[], lines: { no: number; heading: string; code?: string | null; grp?: string | null; budget: number; reserve?: boolean }[],
    apps: { unit_code: string; no: number; pct: number }[], newUnits: { unit_code: string; unit: string; unit_type?: string | null; area_sqft?: number | null }[], frequency?: Frequency): Promise<{ schedules: number; lines: number; apportionments: number; units: number; kept?: { no: number | null; heading: string; spent: number }[] }>;
  /** V15: demands. preview shows a quarter's run; issue posts it to every flat not yet demanded. */
  abstract demands(buildingId: string): Promise<Demand[]>;
  abstract demandPreview(buildingId: string, yearEnd: string, quarter: number): Promise<DemandRow[]>;
  abstract issueDemands(buildingId: string, yearEnd: string, quarter: number, issued: string, due: string): Promise<{ issued: number; total: number }>;
  abstract cancelDemand(id: string, reason: string): Promise<void>;
  abstract demandsEmailed(ids: string[]): Promise<number>;
  abstract demandSettings(): Promise<DemandSettings>;
  abstract setDemandSummary(text: string): Promise<void>;
  /** V15.2: urgent set up reminders for the CEO (summary of rights not entered). Returns how many were sent. */
  abstract setupCheck(): Promise<number>;
  /** V15.3: creates this month's inspection work for buildings not yet inspected (one inspection a month is the standard). */
  abstract inspectionCheck(): Promise<number>;
  /** V16: the double entry ledger for each building. */
  abstract ledgerTrial(buildingId: string, from: string, to: string): Promise<TrialRow[]>;
  abstract ledgerJournal(buildingId: string, o?: { fund?: Fund | null; account?: string | null; unitId?: string | null; limit?: number; beforeNo?: number | null }): Promise<LedgerEntry[]>;
  abstract ledgerStatus(buildingId: string): Promise<LedgerStatus | null>;
  abstract ledgerTransfer(buildingId: string, from: Fund, to: Fund, amount: number, date: string, memo: string): Promise<void>;
  abstract ledgerJournalPost(buildingId: string, date: string, memo: string, lines: { account: string; fund: Fund; heading?: string | null; schedule?: string | null; amount: number }[]): Promise<void>;
  abstract ledgerCloseYear(buildingId: string, yearEnd: string): Promise<void>;
  abstract ledgerAlign(buildingId: string): Promise<number>;
  abstract unitFunds(unitId: string): Promise<UnitFunds | null>;
  /** V16: ground rent notices (s166). */
  abstract groundRentPreview(buildingId: string, from: string, to: string): Promise<GroundRentRow[]>;
  abstract issueGroundRent(buildingId: string, from: string, to: string, issued: string, due: string): Promise<{ issued: number; total: number }>;
  abstract setGroundRentNotes(text: string): Promise<void>;
  /** V15.3: commercial leases and rent demands. */
  abstract commercialLeases(buildingId: string): Promise<CommercialLease[]>;
  abstract saveCommercialLease(unitId: string, l: Partial<CommercialLease>): Promise<string>;
  abstract issueRentDemands(buildingId: string, rentDay: string, due: string): Promise<{ issued: number; total: number }>;
  /** V15.2: alerts when JFM is closed. The public key is null until a master admin has set alerts up. */
  abstract pushPublicKey(): Promise<string | null>;
  abstract savePush(endpoint: string, p256dh: string, auth: string, device: string): Promise<void>;
  abstract dropPush(endpoint: string): Promise<void>;
  abstract setupPush(): Promise<{ public_key: string; already?: boolean }>;
  /** V20.10: whether alerts are set up, this person's devices, and (master admins) the totals. */
  abstract pushStatus(): Promise<PushStatus | null>;
  /** V20.10: a test alert to this device, sent by the server after `wait` seconds. */
  abstract pushTest(endpoint: string, wait: number): Promise<void>;
  /** V15.1: year end accounts. */
  abstract yearEndFigures(buildingId: string, yearEnd: string): Promise<YearEndFigures | null>;
  /** V21: whether the year agrees with the ledger, a cost that belongs to a finished year, and accountant access. */
  abstract yearEndCheck(buildingId: string, yearEnd: string): Promise<YearEndCheck | null>;
  abstract ledgerAccrual(buildingId: string, yearEnd: string, kind: 'Accrual' | 'Prepayment', heading: string, schedule: string | null, amount: number, memo: string): Promise<void>;
  abstract setFinance(profileId: string, kind: 'accountant' | 'auditor' | null): Promise<void>;
  /** V21.1: credit notes, refunds and write offs; supplier bank details; payment runs. */
  abstract adjustments(buildingId: string): Promise<Adjustment[]>;
  abstract adjustRaise(unitId: string, kind: Adjustment['kind'], amount: number, why: string, demandId: string | null): Promise<string>;
  abstract adjustDecide(id: string, yes: boolean, why?: string): Promise<void>;
  abstract adjustReverse(id: string, why: string): Promise<void>;
  /** V23: the company's own details, and the one set up every company follows. */
  abstract companyInfo(): Promise<any>;
  abstract companySave(d: Record<string, any>): Promise<void>;
  abstract setupStatus(): Promise<SetupStatus | null>;
  abstract setupImport(data: { buildings: Record<string, any>[]; flats: Record<string, any>[] }): Promise<{ buildings: number; flats: number; buildings_updated: number; flats_updated: number; balances: number }>;
  abstract setupCopy(from: string, to: string[]): Promise<number>;
  /** V22.1: the official forms (SI 2026/1190). */
  abstract forms(buildingId: string): Promise<BuildingForm[]>;
  abstract saveForm(buildingId: string, kind: BuildingForm['kind'], key: string, data: Record<string, any>): Promise<void>;
  abstract futureNotices(buildingId: string): Promise<FutureNotice[]>;
  abstract futureShares(buildingId: string, items: FutureItem[]): Promise<Record<string, number[]>>;
  abstract futureGive(buildingId: string, items: FutureItem[], why: string, extra: string, issued: string, originalId: string | null): Promise<string>;
  abstract futureVoid(id: string, why: string): Promise<void>;
  abstract contractorBank(): Promise<ContractorBank[]>;
  abstract setContractorBank(contractorId: string, name: string, sort: string, no: string): Promise<void>;
  abstract checkContractorBank(contractorId: string, how: string): Promise<void>;
  abstract paymentRuns(buildingId: string): Promise<PaymentRun[]>;
  abstract runCreate(buildingId: string, invoiceIds: string[], payOn: string): Promise<string>;
  abstract runDecide(id: string, yes: boolean, why?: string): Promise<void>;
  abstract runPaid(id: string, on: string): Promise<void>;
  abstract runCancel(id: string, why: string): Promise<void>;
  abstract yearEndAccounts(buildingId: string): Promise<YearEndAccount[]>;
  abstract certifyYearEnd(buildingId: string, yearEnd: string, accountant: string, certified: string): Promise<void>;
  abstract issueBalancing(buildingId: string, yearEnd: string, issued: string, due: string): Promise<{ issued: number; charged: number; credited: number }>;
  abstract setLandlord(buildingId: string, name: string, address: string, notices: string): Promise<void>;
  /** V14.6: sets the month the building's service charge year ends; budget years move with it. Returns the new current year end. */
  abstract setYearEnd(buildingId: string, month: number): Promise<string>;
  /** V14.5: "Edit unit lease schedules": a flat's schedules, method, percentage or fixed amount, frequency and whether charged. */
  abstract saveUnitSchedules(unitId: string, rows: { schedule_id: string; method: string; pct: number; fixed: number | null; frequency: Frequency; charged: boolean }[]): Promise<number>;
  /* V14.3: contractor records (staff) and the contractor's own account. */
  abstract cxAll(): Promise<any>;
  abstract cxSave(contractorId: string, patch: any): Promise<Contractor>;
  abstract cxAdd(name: string, trade: string): Promise<Contractor>;
  abstract cxLogin(contractorId: string, login: string, fullName: string): Promise<string>;
  abstract cxStaffMsg(contractorId: string, body: string): Promise<any>;
  abstract cxInvoiceFile(invoiceId: string): Promise<string | null>;
  abstract cxPortal(): Promise<any>;
  /** V20.1: the contractor says an invoice is paid. Approved ones are marked paid; others wait for approval. */
  abstract cxPaid(invoiceId: string, paidOn?: string | null): Promise<any>;
  abstract cxSeen(): Promise<void>;
  abstract cxProgress(orderId: string, status: string, note: string, pct: number | string): Promise<any>;
  abstract cxInvoice(orderId: string, f: { inv_no: string; date: string; amount: number | string; vat?: number | null; note?: string; file_name: string; file_data?: string | null; file?: File | null }): Promise<any>;
  abstract cxMsg(body: string): Promise<any>;
  abstract cxWorkers(list: any[], contact?: any): Promise<Contractor>;
  /** V17: the contractor job flow. */
  abstract cxDecline(po: string, why: string): Promise<any>;
  /** V23.10: the contractor sends the job back with their own price and a comment; JFM answers. */
  abstract cxOffer(po: string, f: { amount: number; lines: { d: string; qty: number; price: number }[]; note: string }): Promise<any>;
  abstract offerReply(po: string, ok: boolean, msg: string): Promise<any>;
  abstract cxBook(po: string, at: string, note: string): Promise<any>;
  abstract cxAddFile(po: string, kind: 'before' | 'after' | 'certificate' | 'other', file: File): Promise<any>;
  abstract cxDone(po: string, signed: string, note: string): Promise<any>;
  abstract cxCompliance(ins: any | null, certs: any[] | null, files: { kind: string; file: File }[]): Promise<Contractor>;
  abstract cxReassign(po: string, contractorId: string): Promise<any>;
  abstract cxChecks(): Promise<number>;
  /** A job photo or compliance document: a link to open it (or the demo's data), or null if it was not kept. */
  abstract cxFile(path: string): Promise<string | null>;
  /** V19.1: put flats in a block (null takes them out). Returns how many changed. */
  abstract assignBlock(buildingId: string, unitIds: string[], blockId: string | null): Promise<number>;
  /** V19: a resident's calendar: events shared with them and the due dates of works they can see. */
  abstract residentCalendar(buildingId: string): Promise<any[]>;
  /** V19: RMC accounts. */
  abstract rmcSettings(buildingId: string): Promise<any>;
  abstract rmcSetAccess(buildingId: string, company: string, perms: Record<string, boolean>): Promise<void>;
  abstract rmcAdd(buildingId: string, p: { full_name: string; short_name: string; email: string; position: string }): Promise<void>;
  abstract rmcActive(profileId: string, on: boolean): Promise<void>;
  abstract rmcPortal(): Promise<any>;
  abstract rmcThread(taskId: string): Promise<any[]>;
  abstract rmcComment(taskId: string, body: string): Promise<void>;
  /** V18.1: flats involved in a work, and each flat's private thread. */
  abstract workFlats(taskId: string): Promise<any[]>;
  abstract workFlatSet(taskId: string, unitId: string, link: boolean, comment: boolean): Promise<void>;
  abstract workThread(taskId: string, unitId: string): Promise<any[]>;
  abstract workComment(taskId: string, unitId: string, body: string): Promise<void>;
  /** V18: maintenance reports (BR) and polls. */
  abstract reports(buildingId: string): Promise<ResidentReport[]>;
  abstract reportRaise(f: { category: string; location: string; urgency: 'Normal' | 'Urgent'; subject: string; details: string }, photos: File[]): Promise<ResidentReport>;
  abstract reportMove(id: string, patch: Partial<Pick<ResidentReport, 'status' | 'response' | 'task_id' | 'urgency'>>): Promise<ResidentReport>;
  abstract reportPhoto(path: string): Promise<string | null>;
  abstract polls(buildingId: string): Promise<Poll[]>;
  abstract pollCreate(buildingId: string, f: { question: string; details: string; options: string[]; audience: string; closes_on: string }): Promise<void>;
  abstract pollVote(pollId: string, choice: number): Promise<void>;
  abstract pollClose(pollId: string): Promise<void>;
  /** V17.1: quote requests. */
  abstract quoteList(buildingId: string): Promise<any[]>;
  abstract quoteRequest(buildingId: string, f: { title: string; scope: string; heading: string; schedule?: string | null; needed_by?: string | null; due_by: string; contractors: string[]; task_id?: string | null }): Promise<any>;
  abstract quoteInviteMore(requestId: string, contractors: string[]): Promise<number>;
  abstract quoteAccept(quoteId: string): Promise<any>;
  abstract quoteCancel(requestId: string, why: string): Promise<void>;
  /** V23.5: works orders by number, across every building you can see. */
  abstract findOrders(ref: string): Promise<PurchaseOrder[]>;
  /** V23.4: quotes for contracts, and what contractors ask for themselves. */
  abstract contractQuote(buildingId: string, f: { service: string; scope: string; heading: string; start: string; months: number; visits: string; renewal: string; notice_days: number; due_by: string; contractors: string[]; contract_id?: string | null; ask_id?: string | null }): Promise<any>;
  abstract quoteAsks(buildingId: string): Promise<any[]>;
  abstract quoteAskDecline(id: string, why: string): Promise<void>;
  abstract cxContracts(): Promise<{ contracts: any[]; buildings: { id: string; name: string }[]; asks: any[] }>;
  abstract cxQuoteAsk(f: { building_id: string; service: string; note: string; contract_id?: string | null; price?: number | null }): Promise<any>;
  abstract cxQuotes(): Promise<any[]>;
  abstract cxQuoteSubmit(quoteId: string, f: { amount: number; lines: { d: string; qty: number; price: number }[]; note: string; valid_until: string | null; start_by: string | null; file: File | null; takes?: string | null }): Promise<any>;
  /** V19.4: the contractor needs to see it first: propose a visit; JFM confirms or asks for another time. */
  abstract cxQuoteVisit(quoteId: string, at: string, note: string): Promise<any>;
  abstract quoteVisitReply(quoteId: string, ok: boolean, msg: string): Promise<void>;
  abstract cxQuoteDecline(quoteId: string, why: string): Promise<any>;
}

export interface PushStatus { ready: boolean; devices: { endpoint: string; device: string | null; since: string; ok_at: string | null; error: string | null }[]; all: { people: number; devices: number; failing: number; last_ok: string | null } | null; }
