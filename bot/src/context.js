// Builds the object every handler receives: config, Telegram client, database.
import { createTelegram } from './telegram.js';
import { getSetting, setSetting } from './db.js';
import { nowSec } from './util.js';

export const DEFAULT_SITE_URL = 'https://nazarmatovdilmurod.github.io/vocab-trainer/';

export function makeContext(env, { fetchImpl, now } = {}) {
  const config = {
    siteUrl: env.SITE_URL || DEFAULT_SITE_URL,
    adminIds: String(env.ADMIN_IDS || '')
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number)
      .filter(Number.isFinite),
    defaultRemindMin: parseRemind(env.DEFAULT_REMIND_TIME) ?? 20 * 60,
    reminderWindowMin: 180, // a reminder that couldn't go out within 3 hours is skipped for the day
    cronCallBudget: 40, // Telegram calls per cron run (Cloudflare free plan allows 50 outside calls)
  };
  return {
    env,
    config,
    db: env.DB,
    tg: createTelegram(env.BOT_TOKEN, fetchImpl),
    now: () => (now ? now() : new Date()),
  };
}

function parseRemind(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

export async function ownerId(c) {
  if (c.config.adminIds.length) return c.config.adminIds[0];
  const v = await getSetting(c.db, 'owner_id');
  return v ? Number(v) : null;
}

export async function isAdmin(c, userId) {
  if (c.config.adminIds.includes(Number(userId))) return true;
  if (c.config.adminIds.length) return false;
  return (await ownerId(c)) === Number(userId);
}

/** Tell the owner about a problem, at most once every 6 hours per kind. */
export async function alertOwner(c, kind, text) {
  const owner = await ownerId(c);
  if (!owner) return;
  const key = `alert_${kind}`;
  const last = Number((await getSetting(c.db, key)) || 0);
  const t = nowSec(c.now());
  if (t - last < 6 * 3600) return;
  await setSetting(c.db, key, t);
  try {
    await c.tg.sendMessage(owner, text);
  } catch (err) {
    console.warn('could not alert owner', err.message);
  }
}

export async function botUsername(c) {
  const cached = await getSetting(c.db, 'bot_username');
  if (cached) return cached;
  const me = await c.tg.call('getMe');
  await setSetting(c.db, 'bot_username', me.username);
  return me.username;
}

export const ADMIN_COMMANDS = [
  { command: 'start', description: 'Get the trainer' },
  { command: 'stats', description: 'Users and activity' },
  { command: 'broadcast', description: 'Message all users' },
  { command: 'settings', description: 'Channels and options' },
  { command: 'welcome', description: 'Change the welcome message' },
  { command: 'time', description: 'Change reminder time' },
  { command: 'help', description: 'What I can do' },
];

export async function showAdminCommands(c, userId) {
  try {
    await c.tg.call('setMyCommands', { commands: ADMIN_COMMANDS, scope: { type: 'chat', chat_id: userId } });
  } catch (err) {
    console.warn('setMyCommands for admin failed', err.message);
  }
}
