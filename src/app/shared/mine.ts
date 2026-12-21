import { Building, Profile, StaffLink } from '../core/models';

/** V19.7: everyone working can open every building; "mine" are the buildings someone leads or is put on. */
export const isMine = (b: Building, me: Profile | null, links: StaffLink[]) => !!me && (b.lead_id === me.id || links.some(l => l.building_id === b.id && l.profile_id === me.id));
