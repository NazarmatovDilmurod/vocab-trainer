// Routes each Telegram update to a feature. To add a feature, write a module that
// exports { commands, callbacks } and add it to FEATURES.
import access from './features/access.js';
import reminders from './features/reminders.js';
import info from './features/info.js';
import admin, { onBroadcastMessage } from './features/admin.js';
import { onMyChatMember, onJoinRequest } from './features/channels.js';
import welcome, { onWelcomeMessage } from './features/welcome.js';
import { upsertUser } from './db.js';
import { isAdmin } from './context.js';
import { T } from './texts.js';
import { cleanSource } from './util.js';

const FEATURES = [access, reminders, info, admin, welcome];

const COMMANDS = Object.assign({}, ...FEATURES.map((f) => f.commands || {}));
const CALLBACKS = FEATURES.flatMap((f) => f.callbacks || []);

export async function handleUpdate(update, c) {
  if (update.message) return onMessage(c, update.message);
  if (update.callback_query) return onCallback(c, update.callback_query);
  if (update.my_chat_member) return onMyChatMember(c, update.my_chat_member);
  if (update.chat_join_request) return onJoinRequest(c, update.chat_join_request);
  return null;
}

function parseCommand(text) {
  const m = /^\/([A-Za-z0-9_]+)(?:@\S+)?(?:\s+(.*))?$/s.exec(text || '');
  return m ? { name: m[1].toLowerCase(), args: (m[2] || '').trim() } : null;
}

async function onMessage(c, msg) {
  if (msg.chat?.type !== 'private' || !msg.from || msg.from.is_bot) return null;
  const cmd = parseCommand(msg.text);
  const source = cmd?.name === 'start' ? cleanSource(cmd.args) : null;
  const user = await upsertUser(c.db, msg.from, source, c.now());

  if (cmd) {
    const handler = COMMANDS[cmd.name];
    if (handler) return handler(c, msg, user, cmd.args);
    return c.tg.sendMessage(user.id, T.unknown);
  }
  if (user.state && (await isAdmin(c, user.id))) {
    if (user.state === 'await_broadcast') return onBroadcastMessage(c, msg, user);
    if (user.state === 'await_welcome') return onWelcomeMessage(c, msg, user);
  }
  return c.tg.sendMessage(user.id, T.unknown);
}

async function onCallback(c, cq) {
  if (!cq.message || cq.message.chat?.type !== 'private') return c.tg.answerCallback(cq.id);
  const user = await upsertUser(c.db, cq.from, null, c.now());
  for (const [pattern, handler] of CALLBACKS) {
    const match = pattern.exec(cq.data || '');
    if (match) return handler(c, cq, user, match);
  }
  return c.tg.answerCallback(cq.id);
}
