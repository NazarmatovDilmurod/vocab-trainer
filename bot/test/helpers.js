// Test doubles: an in-memory D1 database (SQLite) and a fake Telegram API.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { makeContext } from '../src/context.js';
import { handleUpdate } from '../src/bot.js';

const SCHEMA = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');

/** Minimal D1 API (prepare/bind/first/all/run) on top of node:sqlite. */
export function fakeD1() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(SCHEMA);
  const norm = (v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v);
  const statement = (query, params = []) => ({
    bind: (...args) => statement(query, args.map(norm)),
    async first(col) {
      const row = sql.prepare(query).get(...params);
      if (!row) return null;
      const plain = { ...row };
      return col ? plain[col] : plain;
    },
    async all() {
      return { results: sql.prepare(query).all(...params).map((r) => ({ ...r })), success: true };
    },
    async run() {
      const info = sql.prepare(query).run(...params);
      return { success: true, meta: { changes: Number(info.changes) } };
    },
  });
  return {
    raw: sql,
    prepare: (query) => statement(query),
    async batch(stmts) {
      return Promise.all(stmts.map((s) => s.run()));
    },
  };
}

/**
 * Fake Telegram. `handlers[method]` can return a result or throw-like object
 * { error_code, description } to simulate an API error.
 */
export function fakeTelegram(handlers = {}) {
  const calls = [];
  let nextMessageId = 1000;
  const fetchImpl = async (url, init) => {
    const method = url.split('/').pop();
    const params = JSON.parse(init.body);
    calls.push({ method, params });
    const h = handlers[method];
    let result = h ? await h(params, calls) : defaultResult(method, params);
    if (result && result.error_code) {
      return jsonResponse({ ok: false, ...result }, result.error_code);
    }
    if (result === undefined) result = true;
    return jsonResponse({ ok: true, result });
  };
  function defaultResult(method, params) {
    if (method === 'sendMessage' || method === 'copyMessage') return { message_id: (nextMessageId += 1) };
    if (method === 'getMe') return { id: 1, is_bot: true, username: 'test_vocab_bot' };
    if (method === 'createChatInviteLink') return { invite_link: 'https://t.me/+fakeInvite' };
    return true;
  }
  return {
    calls,
    fetchImpl,
    sent: (method = 'sendMessage') => calls.filter((c) => c.method === method),
    last: (method = 'sendMessage') => calls.filter((c) => c.method === method).at(-1),
    reset: () => calls.splice(0, calls.length),
  };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** A ready bot: fake DB, fake Telegram, adjustable clock. */
export function setup({ env = {}, handlers = {}, now = '2026-12-25T10:00:00Z' } = {}) {
  const db = fakeD1();
  const tg = fakeTelegram(handlers);
  const clock = { now: new Date(now) };
  const fullEnv = { DB: db, BOT_TOKEN: '123:TEST', ...env };
  const ctx = () => makeContext(fullEnv, { fetchImpl: tg.fetchImpl, now: () => clock.now });
  return {
    db,
    tg,
    clock,
    env: fullEnv,
    ctx,
    send: (update) => handleUpdate(update, ctx()),
  };
}

let updateId = 0;
export const user = (id, first_name = `User${id}`) => ({ id, is_bot: false, first_name, language_code: 'uz' });

export function message(from, text) {
  updateId += 1;
  return {
    update_id: updateId,
    message: { message_id: updateId, from, chat: { id: from.id, type: 'private' }, date: 0, text },
  };
}

export function callback(from, data, messageId = 5) {
  updateId += 1;
  return {
    update_id: updateId,
    callback_query: {
      id: `cq${updateId}`,
      from,
      data,
      message: { message_id: messageId, chat: { id: from.id, type: 'private' } },
    },
  };
}

export const CHANNEL = { id: -1001234567890, title: "Dilmurod's IELTS", type: 'channel' };

export function botAddedAsAdmin(by, chat = CHANNEL, rights = { can_invite_users: true }) {
  updateId += 1;
  return {
    update_id: updateId,
    my_chat_member: {
      chat,
      from: by,
      date: 0,
      old_chat_member: { status: 'left', user: { id: 1, is_bot: true } },
      new_chat_member: { status: 'administrator', user: { id: 1, is_bot: true }, ...rights },
    },
  };
}

export function joinRequest(from, chat = CHANNEL) {
  updateId += 1;
  return { update_id: updateId, chat_join_request: { chat, from, user_chat_id: from.id, date: 0 } };
}
