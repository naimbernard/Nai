/** V23.3: as notification_go() in the database: where tapping a notification takes this person. */
export function demoGo(S: any, me: any, n: any, l: string | null): string | null {
  const msg: string = n.body ?? '', low = msg.toLowerCase(), role = me?.role;
  if (n.task_id || !role) return l;
  if (role === 'contractor') return l ?? '/contractor';
  if (l && (l.includes('spot=') || l.startsWith('/settings') || l.startsWith('/setup') || l.startsWith('/rmc'))) return l;
  const all = (t: string): any[] => S[t] ?? [], newest = (L: any[]) => L.slice().sort((a, z) => String(z.created_at ?? '').localeCompare(String(a.created_at ?? '')))[0];
  const at = (b: string, tab: string, id?: string) => `/buildings/${b}?tab=${tab}${id ? '&spot=' + id : ''}`;
  if (role === 'leaseholder' || role === 'tenant') {
    const c = newest(all('complaints').filter(x => x.raised_by === me.id && msg.startsWith(`Your maintenance issue "${x.subject}"`))); if (c) return at(c.building_id, 'board', c.id);
    const p = newest(all('polls').filter(x => l?.startsWith('/buildings/' + x.building_id) && msg.includes(x.question))); if (p) return at(p.building_id, 'board', p.id);
    if (!l && me.building_id) return msg.startsWith('A credit of ') ? at(me.building_id, 'accounts') : '/buildings/' + me.building_id;
    return l;
  }
  const c = all('contractors').find(x => ['Message from ' + x.name + ': ', x.name + ' updated their ', x.name + ': '].some(s => msg.startsWith(s)));
  if (c && (!l || l === '/contractors')) return `/contractors?con=${c.id}&tab=${msg.startsWith('Message from ') ? 'messages' : /insurance/i.test(msg) ? 'insurance' : 'certs'}`;
  const po = /order ([A-Za-z0-9/-]*[0-9])/.exec(msg)?.[1], O = po ? newest(all('purchase_orders').filter(x => x.ref === po)) : null;
  const inv = /invoice (.+?)(?: for works order | from | \(|\. )/i.exec(msg + ' ')?.[1]?.trim().toLowerCase();
  const V = inv ? newest(all('invoices').filter(x => (x.inv_no ?? '').trim().toLowerCase() === inv && (low.includes((x.supplier ?? '').toLowerCase()) || (O && x.po_id === O.id)))) : null;
  if (V) return V.status === 'Awaiting approval' ? '/approvals?spot=' + V.id : at(V.building_id, 'accounts', V.id);
  if (O) return l === '/contractors' ? `/contractors?con=${O.contractor_id}&tab=orders&spot=${O.id}` : O.status === 'Awaiting approval' ? '/approvals?spot=' + O.id : at(O.building_id, 'accounts', O.id);
  const rf = /\b((?:CN|RF|WO|PR)[0-9]+)\b/.exec(msg)?.[1];
  if (l && rf) { const b = l.slice(11).split('?')[0], a = all(l.includes('tab=client') ? 'payment_runs' : 'adjustments').find(x => x.ref === rf && x.building_id === b); if (a) return l + '&spot=' + a.id; }
  if (l?.includes('tab=people')) return l + '&spot=dreq';
  if (l) return l;
  const b = all('buildings').filter(x => msg.includes(x.name)).sort((a, z) => z.name.length - a.name.length)[0];
  if (b) {
    const C = newest(all('complaints').filter(x => x.building_id === b.id && msg === `New maintenance issue at ${b.name}: ${x.subject}`)); if (C) return at(b.id, 'board', C.id);
    const amt = /£([0-9,]+\.[0-9]{2}) from /.exec(msg)?.[1]?.replace(/,/g, ''), W = amt ? newest(all('invoices').filter(x => x.building_id === b.id && +x.amount === +amt && msg.includes(x.supplier))) : null;
    if (W) return W.status === 'Awaiting approval' ? '/approvals?spot=' + W.id : at(b.id, 'accounts', W.id);
    if (msg.includes(' took you off ')) return '/';
    return '/buildings/' + b.id + (/^(Over budget|Invoice )/.test(msg) ? '?tab=accounts' : '');
  }
  return /took you off|handed you|handed your|added you to|You now have|access has ended/.test(msg) ? '/' : null;
}
