import { Task } from '../core/models';

/** V23.11: a work is a repair or job that may need a contractor, a quote or a works order; a task is an everyday job for the team. */
export type WorkKind = 'Work' | 'Task';
/** Where a new one goes when nobody chose: the same rule as task_kind_guess() in the database. */
export function guessKind(t: Pick<Task, 'building_id' | 'category' | 'visibility'> & Partial<Pick<Task, 'insp_key' | 'source'>>): WorkKind {
  if (!t.building_id) return 'Task';
  const s = t.source ?? '';
  return ['Maintenance', 'Safety', 'Cleaning'].includes(t.category) || t.insp_key || t.visibility === 'Residents'
    || (s.startsWith('Raised from ') && !s.startsWith('Raised from email') && s !== 'Raised from site inspection') ? 'Work' : 'Task';
}
export const kindOf = (t: Task): WorkKind => t.kind ?? guessKind(t);
