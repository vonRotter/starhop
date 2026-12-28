// Link with Couch Party Island (vonrotter.github.io/couch). When this game is opened from the
// island's solo mode as ?profile=<id>&name=<name>&return=<url>&lang=en|no, saves are kept per
// profile and the title and pause menus lead back to the island. Opened any other way, nothing changes.

interface CouchSession { profile: string; name: string; back: string; lang: string }

const SESSION_KEY = 'couch.session';

/** Only send players back to the island's own site (or a local dev server). */
function safeBack(url: string | null): string {
  if (!url) return '';
  try {
    const u = new URL(url);
    const ok = (u.protocol === 'https:' || u.protocol === 'http:') &&
      (u.hostname === location.hostname || u.hostname === 'vonrotter.github.io' || u.hostname === 'localhost' || u.hostname === '127.0.0.1');
    return ok ? u.href : '';
  } catch {
    return '';
  }
}

function readSession(): CouchSession | null {
  const q = new URLSearchParams(location.search);
  const profile = q.get('profile');
  if (profile) {
    const s: CouchSession = { profile, name: q.get('name') ?? '', back: safeBack(q.get('return')), lang: q.get('lang') === 'no' ? 'no' : 'en' };
    try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch { /* storage unavailable */ }
    // Tidy the address bar; the tab remembers the profile for reloads.
    for (const k of ['profile', 'name', 'return', 'lang']) q.delete(k);
    const rest = q.toString();
    history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
    return s;
  }
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') as CouchSession | null;
  } catch {
    return null;
  }
}

export const couch: CouchSession | null = readSession();

/** A save key for the current profile ("p.<id>.<key>"), or the key itself when not opened from the island. */
export function profileKey(key: string): string {
  return couch ? `p.${couch.profile}.${key}` : key;
}
