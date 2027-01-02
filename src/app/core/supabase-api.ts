import { PurchaseOrder, Doc } from './models';
import { VERSION } from '../version';
import { emailDraft } from '../shared/email-draft';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { DataApi } from './api';
import { LedgerEntry, LedgerStatus, TrialRow, GroundRentRow, UnitFunds, Fund, CommercialLease, YearEndFigures, YearEndAccount, YearEndCheck, SetupStatus, BuildingForm, FutureItem, FutureNotice, Adjustment, ContractorBank, PaymentRun, Demand, DemandRow, DemandSettings, Apportionment, ChargeLine, Schedule, Activity, BankAccount, Building, Client, Contractor, Invoice, Email, Notice, NoticeRead, StaffLink, BudgetLine, BuildingFacts, NewTask, Profile, Table, Task, TaskFile, TaskNote, TaskStep, Unit , AccFigs, AccountsVersion, LedgerCheck, Complaint, Spend, ResidentReport, Poll, isStaff } from './models';

const yeNum = (f: any): YearEndFigures | null => f ? ({ year_end: f.year_end, schedules: (f.schedules ?? []).map((x: any) => ({ ...x, budget: +x.budget, reserve: +x.reserve, actual: +x.actual, variance: +x.variance })), flats: (f.flats ?? []).map((x: any) => ({ ...x, amount: +x.amount, lines: (x.lines ?? []).map((l: any) => ({ ...l, amount: +l.amount })) })) }) : null;

/** The real thing: Supabase sign in, tables protected by row level security, live updates. */
export class SupabaseApi extends DataApi {
  readonly demo = false;
  private sb: SupabaseClient;
  private me: Profile | null = null;

  constructor(url: string, anonKey: string) {
    super();
    // "Keep me signed in": the session lives in localStorage; otherwise only until the browser is closed.
    const keep = () => localStorage.getItem('jfm_keep') === '1', box = () => keep() ? localStorage : sessionStorage;
    const storage = { getItem: (k: string) => sessionStorage.getItem(k) ?? localStorage.getItem(k), setItem: (k: string, v: string) => box().setItem(k, v), removeItem: (k: string) => { sessionStorage.removeItem(k); localStorage.removeItem(k); } };
    this.sb = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true, storage } });
  }

  private async must<T>(q: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return data as T;
  }

  private async loadProfile(id: string): Promise<Profile> {
    this.me = await this.must<Profile>(this.sb.from('profiles').select('*').eq('id', id).single());
    if (this.me.role === 'leaseholder' && !this.me.unit_id) { const r = await this.sb.rpc('my_rmc'); this.me = { ...this.me, rmc: (r.data as string) ?? null }; }
    return this.me;
  }

  async resetPassword(email: string) { const r = await this.sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/login' }); if (r.error) throw r.error; }
  async signIn(email: string, password: string, keep = false) {
    if (keep) localStorage.setItem('jfm_keep', '1'); else localStorage.removeItem('jfm_keep');
    if (!email.includes('@')) email = email.toLowerCase() + '@jfm.example'; // demo sign ins: kadri, dana, alex
    const { data, error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error || !data.user) throw new Error('Wrong email or password.');
    return this.loadProfile(data.user.id);
  }
  async restore() {
    const { data } = await this.sb.auth.getSession();
    return data.session ? this.loadProfile(data.session.user.id).catch(() => null) : null;
  }
  async signOut() { sessionStorage.removeItem('jfm_view_from'); await this.sb.auth.signOut(); this.me = null; }
  async viewAs(profileId: string) {
    const { data } = await this.sb.auth.getSession(); if (!data.session) throw new Error('Sign in first.');
    let from = this.viewingFrom() ? JSON.parse(sessionStorage.getItem('jfm_view_from')!) : { id: this.me!.id, access_token: data.session.access_token, refresh_token: data.session.refresh_token };
    if (this.viewingFrom()) { // already viewing someone: ask as the admin again, not as them
      const back = await this.sb.auth.setSession({ access_token: from.access_token, refresh_token: from.refresh_token });
      if (back.error || !back.data.session) { sessionStorage.removeItem('jfm_view_from'); await this.signOut(); throw new Error('Please sign in again.'); }
      from = { id: from.id, access_token: back.data.session.access_token, refresh_token: back.data.session.refresh_token };
      sessionStorage.setItem('jfm_view_from', JSON.stringify(from));
    }
    const fail = async (m: string) => { if (this.viewingFrom()) { sessionStorage.removeItem('jfm_view_from'); this.me = await this.loadProfile(from.id).catch(() => this.me); } throw new Error(m); };
    const r = await this.sb.functions.invoke('view-as', { body: { target: profileId } });
    if (r.error && /404|not found|Failed to send/i.test(String(r.error?.message ?? ''))) return fail('Switching needs the view-as function on Supabase. It is not set up yet.');
    if (r.error || !r.data?.token_hash) return fail((await r.error?.context?.json?.().catch(() => null))?.message ?? r.data?.message ?? 'Could not switch account.');
    const v = await this.sb.auth.verifyOtp({ token_hash: r.data.token_hash, type: 'magiclink' }); if (v.error || !v.data.user) return fail('Could not switch account.');
    sessionStorage.setItem('jfm_view_from', JSON.stringify(from)); return this.loadProfile(v.data.user.id);
  }
  async backToMe() {
    const f = sessionStorage.getItem('jfm_view_from'); if (!f) return this.me!;
    const from = JSON.parse(f); const r = await this.sb.auth.setSession({ access_token: from.access_token, refresh_token: from.refresh_token });
    sessionStorage.removeItem('jfm_view_from'); if (r.error || !r.data.user) { await this.signOut(); throw new Error('Please sign in again.'); }
    return this.loadProfile(r.data.user.id);
  }
  async draftTasks(subject: string, body: string, ctx: { from?: string; buildings?: { id: string; name: string }[] } = {}) {
    try {
      const r = await this.sb.functions.invoke('draft-tasks', { body: { subject, body } });
      const hay = (subject + ' ' + body).toLowerCase(), b = ctx.buildings?.find(x => hay.includes(x.name.toLowerCase()));
      if (!r.error && Array.isArray(r.data?.tasks) && r.data.tasks.length) return { tasks: r.data.tasks.map((t: any) => ({ on: true, ...t, ...(b ? { dest: b.id } : {}) })), notTasks: r.data.notTasks ?? [], ai: true };
    } catch { /* fall back to the rules */ }
    return { ...emailDraft(subject, body, ctx), ai: false };
  }
  viewingFrom() { try { return JSON.parse(sessionStorage.getItem('jfm_view_from') || 'null')?.id ?? null; } catch { return null; } }

  people() { return this.must<Profile[]>(this.sb.from('profiles').select('*').order('short_name')); }
  /** V20: staff get the staff only site details (door codes, alarm panel, meters, notes) merged back in. */
  async buildings() {
    const B = await this.must<Building[]>(this.sb.from('buildings').select('*').order('name'));
    if (isStaff(this.me)) { const { data } = await this.sb.from('building_private').select('building_id, site'); for (const p of data ?? []) { const b = B.find(x => x.id === (p as any).building_id); if (b) b.site = { ...(b.site ?? {}), ...((p as any).site ?? {}) }; } }
    return B;
  }
  async privacyGet() { return this.must<any>(this.sb.rpc('privacy_get')); }
  async privacyAccept(v: number) { await this.must(this.sb.rpc('privacy_accept', { v })); }
  async privacySet(txt: string, ask_again: boolean, final: boolean) { await this.must(this.sb.rpc('privacy_set', { txt, ask_again, final })); }
  async privacyPublic() { const { data } = await this.sb.rpc('privacy_public'); return (data as string) ?? null; }
  async setResidentInfo(b: string, info: Record<string, string>) { await this.must(this.sb.rpc('set_resident_info', { b, info })); }
  async myDetails() { return this.must<any>(this.sb.rpc('my_details')); }
  async detailRequest(changes: Record<string, any>, note: string) { await this.must(this.sb.rpc('detail_request', { changes, msg: note || null })); }
  async detailDecide(req: string, ok: boolean, why: string) { await this.must(this.sb.rpc('detail_decide', { req, ok, why: why || null })); }
  async detailConfirm() { await this.must(this.sb.rpc('detail_confirm')); }
  async detailRequests(b: string) { return this.must<any[]>(this.sb.from('detail_requests').select('*').eq('building_id', b).order('created_at', { ascending: false })); }
  async units(b: string): Promise<Unit[]> {
    if (this.me?.finance === 'auditor') return (await this.must<Unit[]>(this.sb.rpc('units_for_audit', { b }))).sort((a, z) => +a.unit - +z.unit || a.unit.localeCompare(z.unit));
    return this.all<Unit>(q => q.from('units').select('*').eq('building_id', b).order('id')).then(u => u.sort((a, z) => +a.unit - +z.unit || a.unit.localeCompare(z.unit))); }
  updateUnit(id: string, patch: Partial<Unit>) { return this.must<Unit>(this.sb.from('units').update(patch).eq('id', id).select().single()); }
  budget(b: string) { return this.must<BudgetLine[]>(this.sb.from('budget_lines').select('*').eq('building_id', b).order('year_end', { ascending: false }).order('heading')); }
  tasks(o: { buildingId?: string; personal?: boolean; assigned?: boolean }) {
    /* V18.1: residents get works through resident_works(), which leaves out everything internal. */
    if (this.me && ['leaseholder', 'tenant'].includes(this.me.role)) {
      if (!o.buildingId || o.personal || o.assigned) return Promise.resolve([] as Task[]);
      return this.must<Task[]>(this.sb.rpc('resident_works', { b: o.buildingId })).then(r => r ?? []);
    }
    let q = this.sb.from('tasks').select('*').order('due', { ascending: true, nullsFirst: false });
    if (o.buildingId) q = q.eq('building_id', o.buildingId);
    if (o.personal) q = q.is('building_id', null).eq('owner_id', this.me?.id ?? '');
    if (o.assigned) q = q.eq('assign->>to', this.me?.id ?? '');
    return this.must<Task[]>(q);
  }
  /** V23.11: if the database does not have the update yet, the work is still saved, without its kind. */
  private async withKind<T>(row: any, go: (r: any) => Promise<T>): Promise<T> {
    try { return await go(row); } catch (e: any) { if (!('kind' in row) || !/'?kind'? column|column .*kind/i.test(e?.message ?? '')) throw e;
      const { kind, ...rest } = row; if (!Object.keys(rest).length) throw new Error('Run the latest database update first, then it can be moved.'); return go(rest); }
  }
  async createTask(t: NewTask) { const r = await this.withKind(t, r => this.must<Task>(this.sb.from('tasks').insert(r).select().single())); this.added(r); return r; }
  async calendarTell(ids: string[]) { await this.must(this.sb.rpc('calendar_tell', { ids })); }
  updateTask(id: string, patch: Partial<Task>) { return this.withKind(patch, r => this.must<Task>(this.sb.from('tasks').update(r).eq('id', id).select().single())); }
  steps(taskId: string) { return this.must<TaskStep[]>(this.sb.from('task_steps').select('*').eq('task_id', taskId).order('position')); }
  addStep(task_id: string, body: string, position: number, extra: { owner_id?: string | null; due?: string | null } = {}) { return this.must<TaskStep>(this.sb.from('task_steps').insert({ task_id, body, position, ...extra }).select().single()); }
  async setStep(id: string, done: boolean) {
    await this.must(this.sb.from('task_steps').update({ done, done_by: done ? this.me?.id : null, done_at: done ? new Date().toISOString() : null }).eq('id', id));
  }
  async deleteStep(id: string) { await this.must(this.sb.from('task_steps').delete().eq('id', id)); }
  notes(taskId: string) { return this.must<TaskNote[]>(this.sb.from('task_notes').select('*').eq('task_id', taskId).order('created_at')); }
  addNote(task_id: string, body: string, file_id: string | null = null) { return this.must<TaskNote>(this.sb.from('task_notes').insert({ task_id, body, file_id }).select().single()); }
  files(taskId: string) { return this.must<TaskFile[]>(this.sb.from('task_files').select('*').eq('task_id', taskId).order('created_at')); }
  async addFile(task_id: string, file: File) {
    if (file.size > 10 * 1024 * 1024) throw new Error('Files can be up to 10 MB.');
    const path = `${this.me?.org_id}/${task_id}/${Date.now()}-${file.name.replace(/[^A-Za-z0-9.]+/g, '_')}`;
    const up = await this.sb.storage.from('task-files').upload(path, file, { contentType: file.type || 'application/octet-stream' });
    if (up.error) throw new Error(up.error.message);
    return this.must<TaskFile>(this.sb.from('task_files').insert({ task_id, name: file.name, size_bytes: file.size, storage_path: path }).select().single());
  }
  async fileUrl(f: TaskFile) { const { data } = await this.sb.storage.from('task-files').createSignedUrl(f.storage_path, 600); return data?.signedUrl ?? null; }
  async notify(to_id: string, body: string, task_id: string | null = null, urgent = false, link: string | null = null) { await this.must(this.sb.from('notifications').insert({ to_id, body, task_id, urgent, link })); }
  notices() { return this.must<Notice[]>(this.sb.from('notifications').select('*').eq('to_id', this.me?.id ?? '').order('created_at', { ascending: false }).limit(60)); }
  async markRead(ids: string[]) { if (ids.length) await this.must(this.sb.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids)); }
  staffLinks() { return this.must<StaffLink[]>(this.sb.from('building_staff').select('building_id, profile_id')); }
  async setStaff(building_id: string, profile_id: string, on: boolean) {
    await this.must(on ? this.sb.from('building_staff').upsert({ building_id, profile_id }) : this.sb.from('building_staff').delete().eq('building_id', building_id).eq('profile_id', profile_id));
  }
  updateBuilding(id: string, patch: Partial<Building>) { return this.must<Building>(this.sb.from('buildings').update(patch).eq('id', id).select().single()); }
  updateProfile(id: string, patch: Partial<Profile>) { return this.must<Profile>(this.sb.from('profiles').update(patch).eq('id', id).select().single()); }
  async addEmployee(p: { full_name: string; short_name: string; email: string; title: string; role: Profile['role']; sees_all: boolean }) {
    const { data, error } = await this.sb.functions.invoke('invite-employee', { body: p });
    if (error) throw new Error(error.message); return data as Profile;
  }
  emails(b: string | null) {
    let q = this.sb.from('emails').select('*').order('created_at', { ascending: false }).limit(200);
    q = b ? q.eq('building_id', b) : q.eq('owner_id', this.me?.id ?? '');
    return this.must<Email[]>(q);
  }
  async sendEmail(e: Partial<Email>) {
    const row = { ...e, dir: 'out', status: 'Queued', owner_id: e.building_id ? null : this.me?.id };
    const r = await this.must<Email>(this.sb.from('emails').insert(row).select().single());
    this.sb.functions.invoke('send-email', { body: { id: r.id } }).catch(() => undefined);   // sends now if email is connected, otherwise stays Queued
    return r;
  }
  async markEmail(id: string, patch: Partial<Pick<Email, 'read_at' | 'task_ids'>>) { await this.must(this.sb.from('emails').update(patch).eq('id', id)); }
  async report(building_id: string, subject: string, body: string) { await this.must(this.sb.from('emails').insert({ building_id, dir: 'in', subject, body, status: 'Received' })); }
  noticeReads(b: string) { return this.must<NoticeRead[]>(this.sb.from('notice_reads').select('notice_id, profile_id, read_at, notices!inner(building_id)').eq('notices.building_id', b)); }
  async readNotice(notice_id: string) { await this.must(this.sb.from('notice_reads').upsert({ notice_id, profile_id: this.me?.id })); }
  clients() { return this.must<Client[]>(this.sb.from('clients').select('*').order('name')); }
  saveClient(c: Partial<Client>) { const { id, ...row } = c; return this.must<Client>(id ? this.sb.from('clients').update(row).eq('id', id).select().single() : this.sb.from('clients').insert(row).select().single()); }
  bankAccount(b: string) { return this.must<BankAccount | null>(this.sb.from('bank_accounts').select('*').eq('building_id', b).maybeSingle()); }
  saveBankAccount(a: BankAccount) { const { org_id, ...row } = a as any; return this.must<BankAccount>(this.sb.from('bank_accounts').upsert(row).select().single()); }
  contractors() { return this.must<Contractor[]>(this.sb.from('contractors').select('*').order('name')); }
  saveContractor(c: Partial<Contractor>) {
    const { id, ...row } = c;
    return this.must<Contractor>(id ? this.sb.from('contractors').update(row).eq('id', id).select().single() : this.sb.from('contractors').insert(row).select().single());
  }
  list<T>(table: Table, buildingId: string) { return this.must<T[]>(this.sb.from(table).select('*').eq('building_id', buildingId)); }
  insert<T>(table: Table, row: Partial<T>) { return this.must<T>(this.sb.from(table).insert(row as any).select().single()); }
  update<T>(table: Table, id: string, patch: Partial<T>) { return this.must<T>(this.sb.from(table).update(patch as any).eq('id', id).select().single()); }
  async remove(table: Table, id: string) { await this.must(this.sb.from(table).delete().eq('id', id)); }
  setBuildingInfo(b: string, new_site: Record<string, string> | null = null, new_facts: BuildingFacts | null = null) {
    return this.must<Building>(this.sb.rpc('set_building_info', { b, new_site, new_facts }).single());
  }
  accountsVersions(b: string) { return this.must<AccountsVersion[]>(this.sb.from('accounts_versions').select('*').eq('building_id', b).order('n', { ascending: false })); }
  async applyAccounts(b: string, figs: AccFigs, changes: string[], file: File | null = null, restoredFrom: number | null = null) {
    let path: string | null = null;
    if (file) { path = `${this.me?.org_id}/${b}/${Date.now()}_${file.name.replace(/[^\w.]+/g, '_')}`; const up = await this.sb.storage.from('v14-accounts-files').upload(path, file); if (up.error) path = null; }
    return this.must<number>(this.sb.rpc('apply_accounts', { b, new_figs: figs, change_list: changes, file_name: file?.name ?? null, file_path: path, restored_from: restoredFrom }));
  }
  buildingSpend(b: string) { return this.must<Spend[]>(this.sb.rpc('building_spend', { b })); }
  async wantDirectDebit(yes: boolean) { await this.must(this.sb.rpc('want_direct_debit', { yes })); }
  activity(o: { buildingId?: string; rowId?: string; limit?: number }) {
    let q = this.sb.from('activity').select('*').order('at', { ascending: false }).limit(o.limit ?? 50);
    if (o.buildingId) q = q.eq('building_id', o.buildingId);
    if (o.rowId) q = q.eq('row_id', o.rowId);
    return this.must<Activity[]>(q);
  }
  raiseComplaint(c: Pick<Complaint, 'category' | 'subject' | 'details'>) { return this.must<Complaint>(this.sb.from('complaints').insert({ ...c, building_id: this.me?.building_id }).select().single()); }
  private mineCbs = new Set<(a: Activity) => void>();
  private mine: { id: string; ch: ReturnType<SupabaseClient['channel']> } | null = null;
  onMyActivity(cb: (a: Activity) => void) {
    const id = this.me?.id; if (!id) return () => undefined;
    this.mineCbs.add(cb);
    if (this.mine?.id !== id) {
      if (this.mine) this.sb.removeChannel(this.mine.ch);
      const ch = this.sb.channel('jfm-mine-' + id).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'activity', filter: `actor_id=eq.${id}` }, p => this.mineCbs.forEach(f => f(p.new as Activity)));
      ch.subscribe(); this.mine = { id, ch };
    }
    return () => { this.mineCbs.delete(cb); };
  }
  /** Reads every row, a thousand at a time, so a development with 1,400 flats is never cut short. */
  private async all<T>(make: (sb: any) => any): Promise<T[]> {
    const out: T[] = [];
    for (let from = 0; ; from += 1000) { const rows = await this.must<T[]>(make(this.sb).range(from, from + 999)); out.push(...rows); if (rows.length < 1000) return out; }
  }
  schedules(b: string) { return this.must<Schedule[]>(this.sb.from('schedules').select('*').eq('building_id', b).order('no')); }
  apportionments(b: string) { return this.all<Apportionment>(q => q.from('apportionments').select('building_id,unit_id,schedule_id,pct').eq('building_id', b).order('unit_id').order('schedule_id')); }
  unitCharge(u: string, ye: string) { return this.must<ChargeLine[]>(this.sb.rpc('unit_charge', { u, ye })).then(r => r.map(x => ({ ...x, pct: +x.pct, budget: +x.budget, reserve: +x.reserve, share: +x.share, fixed: x.fixed == null ? null : +x.fixed, q1: +x.q1, q2: +x.q2, q3: +x.q3, q4: +x.q4 }))); }
  demands(b: string) { return this.must<Demand[]>(this.sb.from('demands').select('*').eq('building_id', b).order('issue_date', { ascending: false })).then(r => r.map(d => ({ ...d, amount: +d.amount, lines: (d.lines ?? []).map((l: any) => ({ ...l, amount: +l.amount })) }))); }
  demandPreview(b: string, ye: string, q: number) { return this.must<DemandRow[]>(this.sb.rpc('demand_preview', { b, ye, q })).then(r => r.map(x => ({ ...x, amount: +x.amount, lines: (x.lines ?? []).map((l: any) => ({ ...l, amount: +l.amount })) }))); }
  issueDemands(b: string, ye: string, q: number, issued: string, due: string) { return this.must<{ issued: number; total: number }>(this.sb.rpc('issue_demands', { b, ye, q, issued, due })).then(r => ({ issued: +r.issued, total: +r.total })); }
  async cancelDemand(d: string, reason: string) { await this.must(this.sb.rpc('cancel_demand', { d, reason })); }
  demandsEmailed(ids: string[]) { return this.must<number>(this.sb.rpc('demands_emailed', { ids })); }
  demandSettings() { return this.must<DemandSettings>(this.sb.rpc('demand_settings')).then(r => r ?? { summary: null, by: null, at: null, org: '' }); }
  ledgerTrial(b: string, dfrom: string, dto: string) { return this.must<TrialRow[]>(this.sb.rpc('ledger_trial', { b, dfrom, dto })).then(r => r.map(x => ({ ...x, opening: +x.opening, debit: +x.debit, credit: +x.credit, closing: +x.closing }))); }
  ledgerJournal(b: string, o: { fund?: Fund | null; account?: string | null; unitId?: string | null; limit?: number; beforeNo?: number | null } = {}) {
    return this.must<LedgerEntry[]>(this.sb.rpc('ledger_journal', { b, f: o.fund ?? null, acct: o.account ?? null, u: o.unitId ?? null, lim: o.limit ?? 100, before_no: o.beforeNo ?? null }))
      .then(r => (r ?? []).map(e => ({ ...e, no: +e.no, lines: (e.lines ?? []).map((l: any) => ({ ...l, amount: +l.amount })) })));
  }
  ledgerStatus(b: string) { return this.must<any>(this.sb.rpc('ledger_check', { b })).then(r => r && ({ ...r, bank_ledger: +r.bank_ledger, bank_platform: +r.bank_platform, entries: +r.entries,
    funds: r.funds.map((f: any) => ({ ...f, debits: +f.debits, credits: +f.credits })), units: r.units.map((u: any) => ({ ...u, balance: +u.balance, ledger: +u.ledger })) }) as LedgerStatus | null); }
  async ledgerTransfer(b: string, f_from: Fund, f_to: Fund, amt: number, d: string, memo: string) { await this.must(this.sb.rpc('ledger_transfer', { b, f_from, f_to, amt, d, memo })); }
  async ledgerJournalPost(b: string, d: string, memo: string, lines: any[]) { await this.must(this.sb.rpc('ledger_journal_post', { b, d, memo, lines })); }
  async ledgerCloseYear(b: string, ye: string) { await this.must(this.sb.rpc('ledger_close_year', { b, ye })); }
  ledgerAlign(b: string) { return this.must<number>(this.sb.rpc('ledger_align', { b })); }
  unitFunds(u: string) { return this.must<any>(this.sb.rpc('unit_funds', { u })).then(r => r ? { SC: +r.SC, RF: +r.RF, GR: +r.GR } as UnitFunds : null); }
  groundRentPreview(b: string, pfrom: string, pto: string) { return this.must<GroundRentRow[]>(this.sb.rpc('ground_rent_preview', { b, pfrom, pto })).then(r => r.map(x => ({ ...x, ground_rent: +x.ground_rent, amount: +x.amount }))); }
  issueGroundRent(b: string, pfrom: string, pto: string, issued: string, due: string) { return this.must<any>(this.sb.rpc('issue_ground_rent', { b, pfrom, pto, issued, due })).then(r => ({ issued: +r.issued, total: +r.total })); }
  async setGroundRentNotes(t: string) { await this.must(this.sb.rpc('set_ground_rent_notes', { t })); }
  inspectionCheck() { return this.must<number>(this.sb.rpc('inspection_check')); }
  setupCheck() { return this.must<number>(this.sb.rpc('setup_check')); }
  commercialLeases(b: string) { return this.must<CommercialLease[]>(this.sb.from('commercial_leases').select('*').eq('building_id', b)).then(r => r.map(x => ({ ...x, rent: +x.rent, deposit: x.deposit == null ? null : +x.deposit }))); }
  saveCommercialLease(u: string, l: Partial<CommercialLease>) { return this.must<string>(this.sb.rpc('save_commercial_lease', { u, l })); }
  issueRentDemands(b: string, rent_day: string, due: string) { return this.must<any>(this.sb.rpc('issue_rent_demands', { b, rent_day, due })).then(r => ({ issued: +r.issued, total: +r.total })); }
  pushPublicKey() { return this.must<string | null>(this.sb.rpc('push_public_key')); }
  async savePush(ep: string, key: string, au: string, dev: string) { await this.must(this.sb.rpc('save_push_subscription', { ep, key, au, dev })); }
  async dropPush(ep: string) { await this.must(this.sb.rpc('drop_push_subscription', { ep })); }
  pushStatus() { return this.must<any>(this.sb.rpc('push_status')); }
  async pushTest(ep: string, wait: number) { await this.must(this.sb.rpc('push_test', { ep, wait })); }
  async setupPush() {
    const r = await this.sb.functions.invoke('send-push', { body: { setup: true } });
    if (r.error) { const m = (await (r.error as any)?.context?.json?.().catch(() => null))?.message; throw new Error(m ?? (/404|not found|Failed to send/i.test(String(r.error.message)) ? 'Alerts need the send-push function on Supabase. It is not set up yet.' : 'Could not set up alerts.')); }
    return r.data as { public_key: string; already?: boolean };
  }
  yearEndFigures(b: string, ye: string) { return this.must<any>(this.sb.rpc('year_end_figures', { b, ye })).then(yeNum); }
  yearEndCheck(b: string, ye: string) { return this.must<any>(this.sb.rpc('year_end_check', { b, ye })).then(r => r && ({ ...r, brought: +r.brought, invoices: +r.invoices, journals: +r.journals, total: +r.total }) as YearEndCheck | null); }
  async ledgerAccrual(b: string, ye: string, kind: string, h: string, sched: string | null, amt: number, memo: string) { await this.must(this.sb.rpc('ledger_accrual', { b, ye, kind, h, sched, amt, memo })); }
  async setFinance(p: string, kind: 'accountant' | 'auditor' | null) { await this.must(this.sb.rpc('set_finance', { p, kind })); }
  adjustments(b: string) { return this.must<Adjustment[]>(this.sb.from('adjustments').select('*').eq('building_id', b).order('raised_at', { ascending: false })); }
  adjustRaise(u: string, kind: string, amt: number, why: string, dem: string | null) { return this.must<string>(this.sb.rpc('adjust_raise', { u, kind, amt, why, dem })); }
  async adjustDecide(a: string, yes: boolean, why = '') { await this.must(this.sb.rpc('adjust_decide', { a, yes, why })); }
  async adjustReverse(a: string, why: string) { await this.must(this.sb.rpc('adjust_reverse', { a, why })); }
  companyInfo() { return this.must<any>(this.sb.rpc('company_info')); }
  async companySave(d: Record<string, any>) { await this.must(this.sb.rpc('company_save', { d })); }
  setupStatus() { return this.must<SetupStatus | null>(this.sb.rpc('setup_status')); }
  setupImport(data: any) { return this.must<any>(this.sb.rpc('setup_import', { data })); }
  setupCopy(src: string, dst: string[]) { return this.must<number>(this.sb.rpc('setup_copy', { src, dst })); }
  forms(b: string) { return this.must<BuildingForm[]>(this.sb.from('building_forms').select('*').eq('building_id', b)); }
  async saveForm(b: string, k: string, ky: string, d: Record<string, any>) { await this.must(this.sb.rpc('save_building_form', { b, k, ky, d })); }
  futureNotices(b: string) { return this.must<FutureNotice[]>(this.sb.from('future_notices').select('*').eq('building_id', b).order('given_at', { ascending: false })); }
  futureShares(b: string, items: FutureItem[]) { return this.must<Record<string, number[]>>(this.sb.rpc('future_shares_preview', { b, items })); }
  futureGive(b: string, items: FutureItem[], why: string, extra: string, issued: string, orig: string | null) { return this.must<string>(this.sb.rpc('future_notice_give', { b, items, why, extra, issued, orig })); }
  async futureVoid(id_: string, why: string) { await this.must(this.sb.rpc('future_notice_void', { id_, why })); }
  contractorBank() { return this.must<ContractorBank[]>(this.sb.from('contractor_bank').select('*')); }
  async setContractorBank(c: string, name_: string, sort_: string, no_: string) { await this.must(this.sb.rpc('set_contractor_bank', { c, name_, sort_, no_ })); }
  async checkContractorBank(c: string, how: string) { await this.must(this.sb.rpc('check_contractor_bank', { c, how })); }
  paymentRuns(b: string) { return this.must<PaymentRun[]>(this.sb.from('payment_runs').select('*').eq('building_id', b).order('created_at', { ascending: false })); }
  runCreate(b: string, invs: string[], pay: string) { return this.must<string>(this.sb.rpc('run_create', { b, invs, pay })); }
  async runDecide(r: string, yes: boolean, why = '') { await this.must(this.sb.rpc('run_decide', { r, yes, why })); }
  async runPaid(r: string, d: string) { await this.must(this.sb.rpc('run_paid', { r, d })); }
  async runCancel(r: string, why: string) { await this.must(this.sb.rpc('run_cancel', { r, why })); }
  yearEndAccounts(b: string) { return this.must<YearEndAccount[]>(this.sb.from('year_end_accounts').select('*').eq('building_id', b).order('year_end', { ascending: false })).then(r => r.map(y => ({ ...y, figures: yeNum(y.figures)! }))); }
  async certifyYearEnd(b: string, ye: string, accountant: string, certified: string) { await this.must(this.sb.rpc('certify_year_end', { b, ye, accountant, certified })); }
  issueBalancing(b: string, ye: string, issued: string, due: string) { return this.must<any>(this.sb.rpc('issue_balancing', { b, ye, issued, due })).then(r => ({ issued: +r.issued, charged: +r.charged, credited: +r.credited })); }
  async setLandlord(b: string, l_name: string, l_address: string, n_address: string) { await this.must(this.sb.rpc('set_landlord', { b, l_name, l_address, n_address })); }
  async setDemandSummary(t: string) { await this.must(this.sb.rpc('set_demand_summary', { t })); }
  setYearEnd(b: string, m: number) { return this.must<string>(this.sb.rpc('set_year_end', { b, m })); }
  saveUnitSchedules(u: string, rows: any[]) { return this.must<number>(this.sb.rpc('save_unit_schedules', { u, rows })); }
  async importBudget(b: string, ye: string, sched: any[], lines: any[], apps: any[], newUnits: any[], frequency: string = 'Quarterly') {
    const r = await this.must<any>(this.sb.rpc('import_budget', { b, ye, sched, lines, apps, new_units: newUnits }));
    await this.must(this.sb.rpc('import_frequency', { b, freq: frequency })); return r;
  }
  /* V14.3: contractor records and the contractor's own account, all through database functions that check who is asking. */
  cxAll() { return this.must<any>(this.sb.rpc('cx_all')); }
  async cxSave(cid: string, patch: any) {
    const cur = await this.must<Contractor>(this.sb.from('contractors').select('*').eq('id', cid).single());
    const row: any = {}; for (const k of ['name', 'trade', 'email', 'phone']) if (patch[k] != null) row[k] = String(patch[k]).trim();
    row.details = { ...(cur.details ?? {}), ...(patch.details ?? {}) }; if (patch.workers) row.workers = patch.workers;
    if (row.details.ins?.pl_expiry) row.insurance_expiry = row.details.ins.pl_expiry;
    return this.must<Contractor>(this.sb.from('contractors').update(row).eq('id', cid).select().single());
  }
  cxAdd(name: string, trade: string) { return this.must<Contractor>(this.sb.from('contractors').insert({ name: String(name ?? '').trim(), trade: String(trade ?? '').trim() }).select().single()); }
  async cxLogin(cid: string, login: string, full: string) {
    const c = await this.must<Contractor>(this.sb.from('contractors').select('*').eq('id', cid).single());
    if (!c.email) throw new Error('Add the contractor\'s email under Details first. The invitation to sign in goes there.');
    const f = String(full ?? '').trim() || c.name;
    const { data, error } = await this.sb.functions.invoke('invite-employee', { body: { full_name: f, short_name: f.split(' ')[0], email: c.email, title: `Contractor, ${c.name}`, role: 'contractor', contractor_id: cid, sees_all: false } });
    if (error) throw new Error((data as any)?.message ?? 'The invitation could not be sent.');
    return c.email;
  }
  cxStaffMsg(cid: string, body: string) { return this.must<any>(this.sb.rpc('cx_staff_msg', { cid, body })); }
  async cxInvoiceFile(id: string) {
    const v = await this.must<Invoice>(this.sb.from('invoices').select('file_path').eq('id', id).single());
    if (!v.file_path) return null; const { data } = await this.sb.storage.from('v14-contractor-invoices').createSignedUrl(v.file_path, 600); return data?.signedUrl ?? null;
  }
  cxPortal() { return this.must<any>(this.sb.rpc('cx_portal')); }
  cxPaid(inv: string, d?: string | null) { return this.must<any>(this.sb.rpc('cx_paid', { inv, d: d || null })); }
  async cxSeen() { await this.must(this.sb.rpc('cx_seen')); }
  cxProgress(po: string, st: string, note: string, pct: number | string) { return this.must<any>(this.sb.rpc('cx_progress', { po, st, note, pct: Math.round(+pct || 0) })); }
  async cxInvoice(po: string, f: { inv_no: string; date: string; amount: number | string; vat?: number | null; note?: string; file_name: string; file?: File | null }) {
    let fpath: string | null = null;
    if (f.file) {
      fpath = `${this.me?.contractor_id}/${Date.now()}_${f.file_name.replace(/[^\w.]+/g, '_')}`;
      const up = await this.sb.storage.from('v14-contractor-invoices').upload(fpath, f.file, { contentType: f.file.type || 'application/pdf' });
      if (up.error) throw new Error(up.error.message);
    }
    return this.must<any>(this.sb.rpc('cx_invoice', { po, no: f.inv_no, d: f.date, amt: +f.amount, note: f.note ?? '', fname: f.file_name, fpath, vat: f.vat ?? null }));
  }
  cxMsg(body: string) { return this.must<any>(this.sb.rpc('cx_msg', { body })); }
  cxWorkers(list: any[], contact?: any) { return this.must<Contractor>(this.sb.rpc('cx_workers', { list, contact: contact ?? {} })); }
  /* V17: the contractor job flow. Files go to the contractor's own folder first; the database checks the folder. */
  private async cxUpload(sub: string, file: File) {
    const path = `${this.me?.contractor_id}/${sub}/${Date.now()}_${file.name.replace(/[^\w.]+/g, '_').slice(-80)}`;
    const up = await this.sb.storage.from('v14-contractor-invoices').upload(path, file, { contentType: file.type || 'application/octet-stream' });
    if (up.error) throw new Error(up.error.message); return path;
  }
  cxOffer(po: string, f: any) { return this.must<any>(this.sb.rpc('cx_offer', { po, amt: f.amount, items: f.lines ?? [], msg: f.note })); }
  offerReply(po: string, ok: boolean, msg: string) { return this.must<any>(this.sb.rpc('po_offer_reply', { po, ok, msg })); }
  cxDecline(po: string, why: string) { return this.must<any>(this.sb.rpc('cx_decline', { po, why })); }
  cxBook(po: string, at: string, note: string) { return this.must<any>(this.sb.rpc('cx_book', { po, at: new Date(at).toISOString(), note })); }
  async cxAddFile(po: string, kind: string, file: File) { const fpath = await this.cxUpload(`jobs/${po}`, file); return this.must<any>(this.sb.rpc('cx_add_file', { po, kind, fname: file.name, fpath })); }
  cxDone(po: string, signed: string, note: string) { return this.must<any>(this.sb.rpc('cx_done', { po, signed, note })); }
  async cxCompliance(ins: any | null, certs: any[] | null, files: { kind: string; file: File }[]) {
    const docs = []; for (const f of files ?? []) docs.push({ kind: f.kind, name: f.file.name, path: await this.cxUpload('docs', f.file) });
    return this.must<Contractor>(this.sb.rpc('cx_compliance', { ins, certs, docs }));
  }
  cxReassign(po: string, cid: string) { return this.must<any>(this.sb.rpc('cx_reassign', { po, cid })); }
  cxChecks() { return this.must<number>(this.sb.rpc('cx_checks')).catch(() => 0); }
  assignBlock(b: string, flats: string[], blk: string | null) { return this.must<number>(this.sb.rpc('assign_block', { b, flats, blk })); }
  residentCalendar(b: string) { return this.must<any[]>(this.sb.rpc('resident_calendar', { b })).then(r => r ?? []); }
  rmcSettings(b: string) { return this.must<any>(this.sb.rpc('rmc_settings', { b })); }
  async rmcSetAccess(b: string, co: string, p: Record<string, boolean>) { await this.must(this.sb.rpc('rmc_set_access', { b, co, p })); }
  async rmcAdd(b: string, p: { full_name: string; short_name: string; email: string; position: string }) {
    const { error } = await this.sb.functions.invoke('invite-employee', { body: { ...p, rmc_building: b, role: 'leaseholder', title: `${p.position}, RMC` } });
    if (error) throw new Error(error.message);
  }
  async rmcActive(pid: string, on: boolean) { await this.must(this.sb.rpc('rmc_member_active', { pid, on_: on })); }
  rmcPortal() { return this.must<any>(this.sb.rpc('rmc_portal')); }
  rmcThread(t: string) { return this.must<any[]>(this.sb.rpc('rmc_thread', { t })).then(r => r ?? []); }
  async rmcComment(t: string, msg: string) { await this.must(this.sb.rpc('rmc_comment_add', { t, msg })); }
  workFlats(t: string) { return this.must<any[]>(this.sb.rpc('work_flats_list', { t })).then(r => r ?? []); }
  async workFlatSet(t: string, u: string, link: boolean, comment: boolean) { await this.must(this.sb.rpc('work_flat_set', { t, u, link, comment })); }
  workThread(t: string, u: string) { return this.must<any[]>(this.sb.rpc('work_thread', { t, u })).then(r => r ?? []); }
  async workComment(t: string, u: string, msg: string) { await this.must(this.sb.rpc('work_comment_add', { t, u, msg })); }
  reports(b: string) { return this.must<ResidentReport[]>(this.sb.from('resident_reports').select('*').eq('building_id', b).order('created_at', { ascending: false })); }
  async reportRaise(f: any, photos: File[]) {
    const uid = this.me?.id; if (!uid) throw new Error('Sign in again.');
    if (photos.length > 4) throw new Error('Up to 4 photos.');
    const up: { name: string; path: string }[] = [];
    for (const ph of photos) {
      if (ph.size > 10e6) throw new Error(`${ph.name} is over 10 MB.`);
      const path = `${uid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${ph.name.replace(/[^\w.]+/g, '_').slice(-60)}`;
      const { error } = await this.sb.storage.from('v18-resident-reports').upload(path, ph, { contentType: ph.type || 'image/jpeg' });
      if (error) throw new Error('A photo could not be uploaded. Try again, or send the report without it.');
      up.push({ name: ph.name, path });
    }
    return this.must<ResidentReport>(this.sb.from('resident_reports').insert({ ...f, photos: up, building_id: this.me?.building_id }).select().single());
  }
  reportMove(id: string, patch: any) { return this.must<ResidentReport>(this.sb.from('resident_reports').update(patch).eq('id', id).select().single()); }
  noticeUpload(b: string, f: File) { return this.keepFile('v19-notice-files', b, f); }
  letterUpload(b: string, f: File) { return this.keepFile('v23-letter-files', b, f); }
  async letterFile(path: string) { const { data } = await this.sb.storage.from('v23-letter-files').createSignedUrl(path, 600); return data?.signedUrl ?? null; }
  async addDocument(d: any, file: File | null) {
    if (!file) return this.insert<Doc>('documents', d);
    const up = await this.keepFile('v23-documents', d.building_id, file, 25);
    try { return await this.insert<Doc>('documents', { ...d, storage_path: up.path, size_bytes: file.size }); }
    catch (e) { await this.sb.storage.from('v23-documents').remove([up.path]).catch(() => undefined); throw e; }
  }
  async attachDocument(d: Doc, file: File) {
    const up = await this.keepFile('v23-documents', d.building_id, file, 25);
    try { return await this.update<Doc>('documents', d.id, { storage_path: up.path, size_bytes: file.size }); }
    catch (e) { await this.sb.storage.from('v23-documents').remove([up.path]).catch(() => undefined); throw e; }
  }
  async documentUrl(d: Doc) { if (!d.storage_path) return null; const { data } = await this.sb.storage.from('v23-documents').createSignedUrl(d.storage_path, 600); return data?.signedUrl ?? null; }
  async removeDocument(d: Doc) { await this.remove('documents', d.id); if (d.storage_path) await this.sb.storage.from('v23-documents').remove([d.storage_path]).catch(() => undefined); }
  private async keepFile(bucket: string, b: string, f: File, mb = 10) {
    if (f.size > mb * 1048576) throw new Error(`${f.name} is over ${mb} MB.`);
    const path = `${b}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${f.name.replace(/[^\w.]+/g, '_').slice(-60)}`;
    const { error } = await this.sb.storage.from(bucket).upload(path, f, { contentType: f.type || 'application/octet-stream' });
    if (error) throw new Error(`${f.name} could not be uploaded. Try again.`);
    return { name: f.name, path, size: f.size, type: f.type };
  }
  async noticeFile(path: string) { const { data } = await this.sb.storage.from('v19-notice-files').createSignedUrl(path, 600); return data?.signedUrl ?? null; }
  async reportPhoto(path: string) { const { data } = await this.sb.storage.from('v18-resident-reports').createSignedUrl(path, 600); return data?.signedUrl ?? null; }
  polls(b: string) { return this.must<Poll[]>(this.sb.rpc('poll_list', { b })).then(r => r ?? []); }
  async pollCreate(b: string, f: any) { await this.must(this.sb.rpc('poll_create', { b, q: f.question, more: f.details || null, opts: f.options, aud: f.audience, closes: f.closes_on })); }
  async pollVote(p: string, choice: number) { await this.must(this.sb.rpc('poll_vote', { p, pick: choice })); }
  async pollClose(p: string) { await this.must(this.sb.rpc('poll_close', { p })); }
  quoteList(b: string) { return this.must<any[]>(this.sb.rpc('quote_list', { b })).then(r => r ?? []); }
  quoteRequest(b: string, f: any) { return this.must<any>(this.sb.rpc('quote_request_create', { b, title: f.title, scope: f.scope, heading: f.heading, sched: f.schedule ?? null, needed: f.needed_by || null, due: f.due_by, cons: f.contractors, task: f.task_id ?? null })); }
  quoteInviteMore(req: string, cons: string[]) { return this.must<number>(this.sb.rpc('quote_invite_more', { req, cons })); }
  quoteAccept(q: string) { return this.must<any>(this.sb.rpc('quote_accept', { q })); }
  async quoteCancel(req: string, why: string) { await this.must(this.sb.rpc('quote_cancel', { req, why })); }
  findOrders(ref: string) { return this.must<PurchaseOrder[]>(this.sb.from('purchase_orders').select('*').ilike('ref', '%' + ref.replace(/[^A-Za-z0-9-]/g, '') + '%').order('created_at', { ascending: false }).limit(10)); }
  contractQuote(b: string, f: any) { return this.must<any>(this.sb.rpc('contract_quote_create', { b, f })); }
  quoteAsks(b: string) { return this.must<any[]>(this.sb.rpc('quote_ask_list', { b })).then(r => r ?? []); }
  async quoteAskDecline(ask: string, why: string) { await this.must(this.sb.rpc('quote_ask_decline', { ask, why })); }
  cxContracts() { return this.must<any>(this.sb.rpc('cx_contracts')); }
  cxQuoteAsk(f: any) { return this.must<any>(this.sb.rpc('cx_quote_ask', { b: f.building_id, service: f.service, msg: f.note ?? '', contract: f.contract_id ?? null, price: f.price ?? null })); }
  cxQuotes() { return this.must<any[]>(this.sb.rpc('cx_quotes')).then(r => r ?? []); }
  async cxQuoteSubmit(q: string, f: any) {
    const fpath = f.file ? await this.cxUpload('quotes', f.file) : null;
    return this.must<any>(this.sb.rpc('cx_quote_submit', { q, amt: f.amount, items: f.lines ?? [], msg: f.note ?? '', valid: f.valid_until || null, start_on: f.start_by || null, fname: f.file?.name ?? null, fpath, takes: f.takes || null }));
  }
  cxQuoteVisit(q: string, at: string, note: string) { return this.must<any>(this.sb.rpc('cx_quote_visit', { q, at_: new Date(at).toISOString(), msg: note })); }
  async quoteVisitReply(q: string, ok: boolean, msg: string) { await this.must(this.sb.rpc('quote_visit_reply', { q, ok, msg })); }
  cxQuoteDecline(q: string, why: string) { return this.must<any>(this.sb.rpc('cx_quote_decline', { q, why })); }
  async cxFile(path: string) { const { data } = await this.sb.storage.from('v14-contractor-invoices').createSignedUrl(path, 600); return data?.signedUrl ?? null; }
  async verifyLedger() { const r = await this.must<LedgerCheck[]>(this.sb.rpc('verify_ledger')); return r[0] ?? { entries: 0, intact: true, broken_at: null, last_at: null }; }
  /** One live channel for the whole app. Supabase returns the same channel for the same name, and a channel
   * cannot take new listeners once it has started, so every page shares this one and gets told which table changed. */
  private liveCbs = new Set<(table: string, info?: { b: string[] | null; ids: string[]; rows?: any[] }) => void>();
  private live: ReturnType<SupabaseClient['channel']> | null = null;
  /** Changes arriving together (one save can touch several rows and tables) are sent on once per table, about 30 ms later. */
  private pend = new Map<string, { b: Set<string> | null; ids: Set<string>; rows: any[] }>(); private flushT: any = null;
  private static readonly LIVE = ['tasks', 'task_steps', 'task_notes', 'task_files', 'buildings', 'building_staff', 'building_private', 'units', 'blocks', 'assets', 'key_dates',
    'compliance', 'inspections', 'documents', 'letters', 'invoices', 'purchase_orders', 'contractors', 'contracts', 'budget_lines', 'schedules', 'apportionments',
    'accounts_versions', 'bank_accounts', 'bank_tx', 'manual_payments', 'reconciliations', 'demands', 'commercial_leases', 'year_end_accounts', 'notifications',
    'profiles', 'clients', 'emails', 'notices', 'notice_reads', 'complaints', 'legal_matters', 'detail_requests', 'quotes', 'quote_requests', 'quote_asks', 'resident_reports',
    'polls', 'poll_votes', 'cx_msgs', 'rmc_access', 'rmc_members', 'rmc_comments', 'work_flats', 'work_comments', 'privacy_notice', 'adjustments', 'payment_runs', 'building_forms', 'future_notices'];
  onChange(cb: (table: string, info?: { b: string[] | null; ids: string[]; rows?: any[] }) => void) {
    this.liveCbs.add(cb);
    if (!this.live) {
      const ch = this.sb.channel('jfm-live');
      for (const table of SupabaseApi.LIVE) {
        ch.on('postgres_changes', { event: '*', schema: 'public', table }, (p: any) => {
          const row = { ...(p.old ?? {}), ...(p.new ?? {}) } as any;
          const e = this.pend.get(table) ?? { b: new Set<string>(), ids: new Set<string>(), rows: [] as any[] };
          if (e.rows.length < 200) e.rows.push(p.eventType === 'DELETE' ? { ...(p.old ?? {}), _deleted: true } : { ...(p.new ?? {}) });
          if (e.b) { if (row.building_id) e.b.add(row.building_id); else if (table !== 'buildings' || !row.id) e.b = null; else e.b.add(row.id); }
          for (const k of ['id', 'task_id', 'po_id', 'poll_id', 'unit_id']) if (row[k]) e.ids.add(String(row[k]));
          this.pend.set(table, e);
          this.flushT ??= setTimeout(() => this.flush(), 30);
        });
      }
      /* V20.5: if the live connection drops or cannot start (firewall, sleep, token change), every screen is refreshed
         every 20 seconds until it is back, and once more the moment it returns, so nothing is ever left out of date. */
      ch.subscribe(st => {
        if (st === 'SUBSCRIBED') { if (this.wasLive || this.pollT) this.liveCbs.forEach(f => f('all')); this.wasLive = true; clearInterval(this.pollT); this.pollT = null; this.liveOk = true; }
        else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') { this.liveOk = false; this.pollT ??= setInterval(() => this.liveCbs.forEach(f => f('all')), 20_000); }
      });
      setTimeout(() => { if (!this.liveOk) this.pollT ??= setInterval(() => this.liveCbs.forEach(f => f('all')), 20_000); }, 15_000);
      this.live = ch;
      // Back from sleep or a dropped connection: catch up on anything missed.
      addEventListener('online', () => this.liveCbs.forEach(f => f('all')));
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - this.hiddenAt > 30_000) this.liveCbs.forEach(f => f('all')); if (document.visibilityState === 'hidden') this.hiddenAt = Date.now(); });
    }
    return () => { this.liveCbs.delete(cb); };
  }
  override onRelease(cb: (version: string) => void) {
    try {
      const ch = this.sb.channel('jfm-release', { config: { broadcast: { self: false } } });
      ch.on('broadcast', { event: 'version' }, (m: any) => { const v = m?.payload?.v; if (typeof v === 'string' && v.length < 20) cb(v); });
      ch.subscribe(st => { if (st === 'SUBSCRIBED') ch.send({ type: 'broadcast', event: 'version', payload: { v: VERSION } }).catch(() => 0); });
    } catch { /* version.json checks still run */ }
  }
  private wasLive = false; private hiddenAt = Date.now(); private liveOk = false; private pollT: any = null;
  private flush() {
    this.flushT = null; const all = [...this.pend]; this.pend.clear();
    for (const [table, e] of all) { const info = { b: e.b ? [...e.b] : null, ids: [...e.ids], rows: e.rows }; this.liveCbs.forEach(f => { try { f(table, info); } catch { /* one screen never stops the others */ } }); }
  }
}
