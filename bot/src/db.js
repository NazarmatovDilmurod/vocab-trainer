// All database access lives here, so features never write SQL themselves.
import { nowSec } from './util.js';

export async function upsertUser(db, from, source = null, now = new Date()) {
  const t = nowSec(now);
  return db
    .prepare(
      `INSERT INTO users (id, first_name, username, lang, source, created_at, last_seen)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         first_name = excluded.first_name,
         username = excluded.username,
         lang = excluded.lang,
         last_seen = excluded.last_seen,
         blocked = 0
       RETURNING *`,
    )
    .bind(from.id, from.first_name ?? null, from.username ?? null, from.language_code ?? null, source, t, t)
    .first();
}

export function getUser(db, id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
}

export function updateUser(db, id, fields) {
  const keys = Object.keys(fields);
  const sets = keys.map((k) => `${k} = ?`).join(', ');
  return db
    .prepare(`UPDATE users SET ${sets} WHERE id = ?`)
    .bind(...keys.map((k) => fields[k] ?? null), id)
    .run();
}

export function deleteUser(db, id) {
  return db.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
}

export function markBlocked(db, ids) {
  if (!ids.length) return null;
  return db
    .prepare(`UPDATE users SET blocked = 1 WHERE id IN (${ids.map(() => '?').join(',')})`)
    .bind(...ids)
    .run();
}

// ---- settings -------------------------------------------------------------

export async function getSettings(db) {
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  return Object.fromEntries(results.map((r) => [r.key, r.value]));
}

export async function getSetting(db, key) {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
  return row ? row.value : null;
}

export function setSetting(db, key, value) {
  if (value === null || value === undefined) {
    return db.prepare('DELETE FROM settings WHERE key = ?').bind(key).run();
  }
  return db
    .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
    .bind(key, String(value))
    .run();
}

// ---- channels -------------------------------------------------------------

export function upsertChannel(db, chat, member, now = new Date()) {
  return db
    .prepare(
      `INSERT INTO channels (id, title, username, type, is_admin, can_invite, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         title = excluded.title, username = excluded.username, type = excluded.type,
         is_admin = excluded.is_admin, can_invite = excluded.can_invite, updated_at = excluded.updated_at`,
    )
    .bind(
      chat.id,
      chat.title ?? null,
      chat.username ?? null,
      chat.type,
      member.status === 'administrator' ? 1 : 0,
      member.can_invite_users ? 1 : 0,
      nowSec(now),
    )
    .run();
}

export function getChannel(db, id) {
  return db.prepare('SELECT * FROM channels WHERE id = ?').bind(id).first();
}

export async function listAdminChannels(db) {
  const { results } = await db.prepare('SELECT * FROM channels WHERE is_admin = 1 ORDER BY title').all();
  return results;
}

export function setInviteLink(db, id, link) {
  return db.prepare('UPDATE channels SET invite_link = ? WHERE id = ?').bind(link, id).run();
}

export function clearInviteLinks(db) {
  return db.prepare('UPDATE channels SET invite_link = NULL').run();
}

// ---- reminders ------------------------------------------------------------

/** Users whose reminder time has come today and who haven't had one yet. */
export async function dueReminders(db, { minute, date, windowMin, limit }) {
  const { results } = await db
    .prepare(
      `SELECT id, first_name FROM users
       WHERE blocked = 0 AND verified = 1 AND remind_min IS NOT NULL
         AND remind_min <= ? AND remind_min >= ?
         AND (last_reminded IS NULL OR last_reminded < ?)
       ORDER BY remind_min, id
       LIMIT ?`,
    )
    .bind(minute, minute - windowMin, date, limit)
    .all();
  return results;
}

export function markReminded(db, ids, date) {
  if (!ids.length) return null;
  return db
    .prepare(`UPDATE users SET last_reminded = ? WHERE id IN (${ids.map(() => '?').join(',')})`)
    .bind(date, ...ids)
    .run();
}

// ---- broadcasts -----------------------------------------------------------

export function activeUserCount(db) {
  return db
    .prepare('SELECT COUNT(*) AS n FROM users WHERE blocked = 0')
    .first()
    .then((r) => r.n);
}

export function createBroadcast(db, adminId, fromChatId, messageId, now = new Date()) {
  return db
    .prepare(
      `INSERT INTO broadcasts (admin_id, from_chat_id, message_id, status, created_at)
       VALUES (?, ?, ?, 'draft', ?) RETURNING *`,
    )
    .bind(adminId, fromChatId, messageId, nowSec(now))
    .first();
}

export function getBroadcast(db, id) {
  return db.prepare('SELECT * FROM broadcasts WHERE id = ?').bind(id).first();
}

export function sendingBroadcast(db) {
  return db.prepare("SELECT * FROM broadcasts WHERE status = 'sending' ORDER BY id LIMIT 1").first();
}

export function updateBroadcast(db, id, fields) {
  const keys = Object.keys(fields);
  return db
    .prepare(`UPDATE broadcasts SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
    .bind(...keys.map((k) => fields[k]), id)
    .run();
}

export async function usersAfter(db, cursor, limit) {
  const { results } = await db
    .prepare('SELECT id FROM users WHERE blocked = 0 AND id > ? ORDER BY id LIMIT ?')
    .bind(cursor, limit)
    .all();
  return results;
}

// ---- stats ----------------------------------------------------------------

export async function stats(db, now = new Date()) {
  const weekAgo = nowSec(now) - 7 * 86400;
  const totals = await db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(blocked), 0) AS blocked,
         COALESCE(SUM(CASE WHEN verified = 1 AND blocked = 0 THEN 1 ELSE 0 END), 0) AS verified,
         COALESCE(SUM(CASE WHEN verified = 1 AND blocked = 0 AND remind_min IS NOT NULL THEN 1 ELSE 0 END), 0) AS reminders,
         COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS new_week,
         COALESCE(SUM(CASE WHEN last_seen >= ? THEN 1 ELSE 0 END), 0) AS active_week
       FROM users`,
    )
    .bind(weekAgo, weekAgo)
    .first();
  const approvals = await db
    .prepare('SELECT COUNT(*) AS n FROM approvals WHERE at >= ?')
    .bind(weekAgo)
    .first();
  const { results: sources } = await db
    .prepare(
      `SELECT source, COUNT(*) AS n FROM users WHERE source IS NOT NULL
       GROUP BY source ORDER BY n DESC LIMIT 5`,
    )
    .all();
  return { ...totals, approvals_week: approvals.n, sources };
}

export function recordApproval(db, userId, chatId, now = new Date()) {
  return db
    .prepare('INSERT INTO approvals (user_id, chat_id, at) VALUES (?, ?, ?)')
    .bind(userId, chatId, nowSec(now))
    .run();
}
