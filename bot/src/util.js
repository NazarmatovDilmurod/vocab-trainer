// Helpers with no side effects.

export const TASHKENT_OFFSET_MIN = 5 * 60; // Uzbekistan is UTC+5 all year (no daylight saving).

/** Minute of the day (0-1439) in Tashkent time. */
export function tashkentMinute(date) {
  const total = Math.floor(date.getTime() / 60000) + TASHKENT_OFFSET_MIN;
  return ((total % 1440) + 1440) % 1440;
}

/** Calendar date (YYYY-MM-DD) in Tashkent time. */
export function tashkentDate(date) {
  return new Date(date.getTime() + TASHKENT_OFFSET_MIN * 60000).toISOString().slice(0, 10);
}

export function formatMinute(min) {
  const h = String(Math.floor(min / 60)).padStart(2, '0');
  const m = String(min % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function escapeHtml(s = '') {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Secret Telegram sends with every webhook call, derived from the bot token. */
export async function webhookSecret(token) {
  const bytes = new TextEncoder().encode(`webhook:${token}`);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}

export function nowSec(date = new Date()) {
  return Math.floor(date.getTime() / 1000);
}

/** Safe start payload: letters, digits, _ and -, max 64 chars (Telegram's own limit). */
export function cleanSource(payload) {
  if (!payload) return null;
  const s = String(payload).trim();
  return /^[A-Za-z0-9_-]{1,64}$/.test(s) ? s : null;
}
