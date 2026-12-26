// Owner-only tools: /stats, /broadcast, /settings.
import { T, kb } from '../texts.js';
import {
  stats as loadStats,
  activeUserCount,
  createBroadcast,
  getBroadcast,
  sendingBroadcast,
  updateBroadcast,
  usersAfter,
  markBlocked,
  updateUser,
  getSettings,
  setSetting,
  listAdminChannels,
  clearInviteLinks,
  getChannel,
} from '../db.js';
import { isAdmin, showAdminCommands } from '../context.js';
import { isGoneError, isRateLimit } from '../telegram.js';
import { channelChoiceKeyboard } from './channels.js';
import welcomeFeature from './welcome.js';

// Wraps a handler so only admins can use it.
const adminOnly = (fn) => async (c, ev, user, match) => {
  if (await isAdmin(c, user.id)) return fn(c, ev, user, match);
  if (ev.data !== undefined) return c.tg.answerCallback(ev.id, T.notAdmin, true);
  return c.tg.sendMessage(user.id, T.notAdmin);
};

// ---- stats ----------------------------------------------------------------

async function stats(c, msg, user) {
  const s = await loadStats(c.db, c.now());
  const sending = await sendingBroadcast(c.db);
  let text = T.stats(s);
  if (sending) text += `\n\n📣 Broadcast in progress: ${sending.sent + sending.failed} of ${sending.total}`;
  return c.tg.sendMessage(user.id, text);
}

// ---- broadcast ------------------------------------------------------------

async function broadcast(c, msg, user) {
  if (await sendingBroadcast(c.db)) return c.tg.sendMessage(user.id, T.broadcastBusy);
  await updateUser(c.db, user.id, { state: 'await_broadcast' });
  return c.tg.sendMessage(user.id, T.broadcastAsk(await activeUserCount(c.db)));
}

async function cancel(c, msg, user) {
  if (user.state) await updateUser(c.db, user.id, { state: null });
  return c.tg.sendMessage(user.id, T.cancelled);
}

/** The admin sent the message to broadcast: show a preview and ask to confirm. */
export async function onBroadcastMessage(c, msg, user) {
  await updateUser(c.db, user.id, { state: null });
  const b = await createBroadcast(c.db, user.id, msg.chat.id, msg.message_id, c.now());
  const n = await activeUserCount(c.db);
  await c.tg.sendMessage(user.id, T.broadcastPreview);
  await c.tg.call('copyMessage', { chat_id: user.id, from_chat_id: msg.chat.id, message_id: msg.message_id });
  return c.tg.sendMessage(
    user.id,
    T.broadcastConfirm(n),
    kb([
      { text: `✅ Send to ${n} users`, callback_data: `bc:send:${b.id}` },
      { text: 'Cancel', callback_data: `bc:cancel:${b.id}` },
    ]),
  );
}

async function onBroadcastButton(c, cq, user, match) {
  const [, action, idStr] = match;
  const b = await getBroadcast(c.db, Number(idStr));
  const chatId = cq.message.chat.id;
  const messageId = cq.message.message_id;
  if (!b) return c.tg.answerCallback(cq.id, 'Not found');

  if (action === 'send') {
    if (b.status !== 'draft') return c.tg.answerCallback(cq.id, 'Already handled');
    if (await sendingBroadcast(c.db)) return c.tg.answerCallback(cq.id, T.broadcastBusy, true);
    const total = await activeUserCount(c.db);
    await updateBroadcast(c.db, b.id, { status: 'sending', total, cursor: 0 });
    await c.tg.answerCallback(cq.id, 'Sending');
    return c.tg.editMessage(
      chatId,
      messageId,
      T.broadcastSending(total),
      kb([{ text: '⏹ Stop sending', callback_data: `bc:stop:${b.id}` }]),
    );
  }
  if (action === 'cancel') {
    if (b.status === 'draft') await updateBroadcast(c.db, b.id, { status: 'cancelled' });
    await c.tg.answerCallback(cq.id);
    return c.tg.editMessage(chatId, messageId, T.broadcastCancelled);
  }
  if (action === 'stop') {
    if (b.status === 'sending') await updateBroadcast(c.db, b.id, { status: 'stopped' });
    await c.tg.answerCallback(cq.id, 'Stopped');
    return c.tg.editMessage(chatId, messageId, T.broadcastStopped(b));
  }
  return c.tg.answerCallback(cq.id);
}

/** Cron step: send the running broadcast to the next batch of users. */
export async function processBroadcast(c, budget) {
  if (budget.left <= 0) return null;
  const b = await sendingBroadcast(c.db);
  if (!b) return null;

  const batch = await usersAfter(c.db, b.cursor, budget.left);
  let { sent, failed, cursor } = b;
  const gone = [];
  let paused = false;
  for (const u of batch) {
    if (budget.left <= 0) break;
    budget.left -= 1;
    try {
      await c.tg.call('copyMessage', { chat_id: u.id, from_chat_id: b.from_chat_id, message_id: b.message_id });
      sent += 1;
    } catch (err) {
      if (isRateLimit(err)) {
        paused = true;
        budget.left = 0;
        break; // retry this user next minute
      }
      failed += 1;
      if (isGoneError(err)) gone.push(u.id);
    }
    cursor = u.id;
  }
  await markBlocked(c.db, gone);

  const finished = !paused && (await usersAfter(c.db, cursor, 1)).length === 0;
  const fields = { sent, failed, cursor };
  if (finished) fields.status = 'done';
  await updateBroadcast(c.db, b.id, fields);
  if (finished) {
    try {
      await c.tg.sendMessage(b.admin_id, T.broadcastDone({ ...b, ...fields }));
    } catch (err) {
      console.warn('could not report broadcast', err.message);
    }
  }
  return { sent: sent - b.sent, finished };
}

// ---- settings -------------------------------------------------------------

async function renderSettings(c) {
  const [s, chans] = await Promise.all([getSettings(c.db), listAdminChannels(c.db)]);
  const welcomeOn = s.welcome_dm !== '0';
  return {
    text: T.settings(s, chans),
    extra: kb(
      [{ text: '🔒 Must join for access', callback_data: 'set:req' }],
      [{ text: '✅ Auto-approve channel', callback_data: 'set:app' }],
      [{ text: `👋 Welcome message: ${welcomeOn ? 'on' : 'off'}`, callback_data: 'set:welcome' }],
      [{ text: '✏️ Change the welcome message', callback_data: 'set:wtext' }],
    ),
  };
}

async function settings(c, msg, user) {
  await showAdminCommands(c, user.id);
  const { text, extra } = await renderSettings(c);
  return c.tg.sendMessage(user.id, text, extra);
}

async function onSettingsButton(c, cq, user, match) {
  const chatId = cq.message.chat.id;
  const messageId = cq.message.message_id;
  const what = match[1];

  if (what === 'req' || what === 'app') {
    const chans = await listAdminChannels(c.db);
    const rows = chans.map((ch) => [
      { text: ch.title || ch.username || String(ch.id), callback_data: `ch:${what}:${ch.id}` },
    ]);
    rows.push([{ text: what === 'req' ? 'No check (anyone can get it)' : 'Off', callback_data: `ch:${what}:off` }]);
    rows.push([{ text: '‹ Back', callback_data: 'set:menu' }]);
    await c.tg.answerCallback(cq.id);
    return c.tg.editMessage(
      chatId,
      messageId,
      T.pickChannel(what === 'req' ? 'for the membership check' : 'to auto-approve join requests'),
      { reply_markup: { inline_keyboard: rows } },
    );
  }
  if (what === 'wtext') {
    await c.tg.answerCallback(cq.id);
    return welcomeFeature.commands.welcome(c, cq.message, user);
  }
  if (what === 'welcome') {
    const s = await getSettings(c.db);
    const next = s.welcome_dm === '0' ? '1' : '0';
    await setSetting(c.db, 'welcome_dm', next);
    await c.tg.answerCallback(cq.id, next === '1' ? T.welcomeHelp : 'Welcome message off', next === '1');
  } else {
    await c.tg.answerCallback(cq.id);
  }
  const { text, extra } = await renderSettings(c);
  return c.tg.editMessage(chatId, messageId, text, extra);
}

async function onChannelChoice(c, cq, user, match) {
  const [, what, idStr] = match;
  const key = what === 'req' ? 'required_chat' : 'approve_chat';
  const value = idStr === 'off' ? null : idStr;

  if (value) {
    const ch = await getChannel(c.db, value);
    if (!ch || !ch.is_admin) return c.tg.answerCallback(cq.id, "I'm not an admin there.", true);
  }
  await setSetting(c.db, key, value);
  // Whether an invite link sends join requests depends on these settings: make fresh links next time.
  await clearInviteLinks(c.db);
  await c.tg.answerCallback(cq.id, 'Saved');
  const { text, extra } = await renderSettings(c);
  return c.tg.editMessage(cq.message.chat.id, cq.message.message_id, text, extra);
}

export default {
  commands: {
    stats: adminOnly(stats),
    broadcast: adminOnly(broadcast),
    settings: adminOnly(settings),
    cancel,
  },
  callbacks: [
    [/^bc:(send|cancel|stop):(\d+)$/, adminOnly(onBroadcastButton)],
    [/^set:(menu|req|app|welcome|wtext)$/, adminOnly(onSettingsButton)],
    [/^ch:(req|app):(-?\d+|off)$/, adminOnly(onChannelChoice)],
  ],
};

export { channelChoiceKeyboard };
