/** V20.4: live and loading rules shared by every screen.
 *  - serial(): a screen's load never overlaps itself. Asked again while loading, it loads once more when the current
 *    load ends, so the last thing shown is always the newest answer, never an older one that arrived late.
 *  - concerns(): a live change is only worth a reload when it is about this building (or we cannot tell). */
/** rows: the changed records as they arrived (deleted ones carry _deleted), so a screen can show them before reloading. */
export interface LiveInfo { b: string[] | null; ids: string[]; rows?: any[] }

export function serial<T extends object>(obj: T, key: keyof T & string = 'load' as any): void {
  const run = (obj as any)[key]?.bind(obj); if (typeof run !== 'function') return;
  let busy = false, again = false, args: any[] = [], waiters: (() => void)[] = [];
  (obj as any)[key] = async (...a: any[]) => {
    args = a;
    if (busy) { again = true; return new Promise<void>(r => waiters.push(r)); }
    busy = true;
    try { do { again = false; await run(...args); } while (again); }
    finally { busy = false; waiters.splice(0).forEach(r => r()); }
  };
}

/** True when the change may affect this building: no building given, or the change names it, or we cannot tell. */
export function concerns(info: LiveInfo | undefined, buildingId: string | null | undefined): boolean {
  if (!buildingId || !info || !info.b) return true;
  return info.b.includes(buildingId);
}
