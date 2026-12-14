/** V15.1: distance between a building and a contractor, from their UK postcodes (postcodes.io, free and open data).
 * A full postcode gives the exact point; an outward code alone (SE1, E14) gives the middle of that district.
 * Results are kept on this device so each postcode is looked up once. */
export interface LatLng { lat: number; lng: number; }
const KEY = 'jfm_geo_v1';
const cache = (): Record<string, LatLng | null> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const keep = (k: string, v: LatLng | null) => { try { const c = cache(); c[k] = v; localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* storage full or blocked */ } };

/** The postcode in a piece of text: a full one (SE1 9SG) or, failing that, an outward code at the end (London SE1). */
export function postcodeOf(text: string | null | undefined): string | null {
  const t = (text ?? '').toUpperCase();
  const full = t.match(/\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/); if (full) return `${full[1]} ${full[2]}`;
  const out = t.match(/\b([A-Z]{1,2}\d[A-Z\d]?)\s*$/) ?? t.match(/,\s*([A-Z]{1,2}\d[A-Z\d]?)\b/); return out ? out[1] : null;
}

export async function locate(postcode: string | null): Promise<LatLng | null> {
  if (!postcode) return null;
  const k = postcode.replace(/\s+/g, ' ').trim().toUpperCase(), c = cache();
  if (k in c) return c[k];
  const get = async (u: string) => { const r = await fetch(u); if (!r.ok) return null; const j = await r.json(); return j?.result ? { lat: +j.result.latitude, lng: +j.result.longitude } : null; };
  try {
    const full = /\s\d[A-Z]{2}$/.test(k);
    const p = full ? await get(`https://api.postcodes.io/postcodes/${encodeURIComponent(k)}`) ?? await get(`https://api.postcodes.io/outcodes/${encodeURIComponent(k.split(' ')[0])}`)
                   : await get(`https://api.postcodes.io/outcodes/${encodeURIComponent(k)}`);
    keep(k, p); return p;
  } catch { return null; } // offline or blocked: not cached, so it is tried again next time
}

/** Straight line distance in miles. */
export function miles(a: LatLng, b: LatLng) {
  const r = (d: number) => d * Math.PI / 180, R = 3958.8;
  const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
