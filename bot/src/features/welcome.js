// The welcome message new channel members get from the bot, and /welcome to change it.
import { T, BTN, kb } from '../texts.js';
import { getSetting, setSetting, updateUser } from '../db.js';
import { isAdmin, botUsername } from '../context.js';

const MEDIA = ['photo', 'video', 'animation', 'document'];

/** Turns a Telegram message into a stored welcome (formatting kept as entities). */
export function messageToWelcome(msg) {
  if (msg.text) return { kind: 'text', text: msg.text, entities: msg.entities || [] };
  for (const kind of MEDIA) {
    if (!msg[kind]) continue;
    const media = Array.isArray(msg[kind]) ? msg[kind].at(-1) : msg[kind]; // largest photo size
    return { kind, file_id: media.file_id, caption: msg.caption || '', entities: msg.caption_entities || [] };
  }
  return null;
}

export async function currentWelcome(c) {
  const raw = await getSetting(c.db, 'welcome_msg');
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch {
      // fall through to the default
    }
  }
  return null;
}

/** The button under the welcome: a link that starts the bot, so the person lands on the bot's list. */
export async function welcomeButton(c) {
  const bot = await botUsername(c);
  return kb([BTN.getTrainer(`https://t.me/${bot}?start=welcome`)]);
}

export async function sendWelcome(c, chatId, welcome = undefined) {
  const w = welcome === undefined ? await currentWelcome(c) : welcome;
  const extra = await welcomeButton(c);
  if (!w) return c.tg.sendMessage(chatId, T.welcomeDm, extra);
  if (w.kind === 'text') {
    return c.tg.call('sendMessage', {
      chat_id: chatId,
      text: w.text,
      entities: w.entities,
      link_preview_options: { is_disabled: true },
      ...extra,
    });
  }
  const method = { photo: 'sendPhoto', video: 'sendVideo', animation: 'sendAnimation', document: 'sendDocument' }[w.kind];
  return c.tg.call(method, {
    chat_id: chatId,
    [w.kind]: w.file_id,
    caption: w.caption,
    caption_entities: w.entities,
    ...extra,
  });
}

const adminOnly = (fn) => async (c, ev, user, match) => {
  if (await isAdmin(c, user.id)) return fn(c, ev, user, match);
  if (ev.data !== undefined) return c.tg.answerCallback(ev.id, T.notAdmin, true);
  return c.tg.sendMessage(user.id, T.notAdmin);
};

async function welcome(c, msg, user) {
  await updateUser(c.db, user.id, { state: 'await_welcome' });
  const w = await currentWelcome(c);
  await c.tg.sendMessage(user.id, T.welcomeCurrent(Boolean(w)));
  await sendWelcome(c, user.id, w);
  return c.tg.sendMessage(
    user.id,
    T.welcomeAsk,
    w ? kb([{ text: '↩️ Use the default message', callback_data: 'wl:reset' }]) : {},
  );
}

/** The owner sent the new welcome: show it exactly as members will see it, then ask to save. */
export async function onWelcomeMessage(c, msg, user) {
  const w = messageToWelcome(msg);
  if (!w) return c.tg.sendMessage(user.id, T.welcomeWrongType);
  await updateUser(c.db, user.id, { state: null });
  await setSetting(c.db, 'welcome_draft', JSON.stringify(w));
  await c.tg.sendMessage(user.id, T.welcomePreview);
  await sendWelcome(c, user.id, w);
  return c.tg.sendMessage(
    user.id,
    T.welcomeConfirm,
    kb([
      { text: '✅ Save', callback_data: 'wl:save' },
      { text: 'Cancel', callback_data: 'wl:cancel' },
    ]),
  );
}

async function onWelcomeButton(c, cq, user, match) {
  const chatId = cq.message.chat.id;
  const messageId = cq.message.message_id;
  const action = match[1];
  if (action === 'save') {
    const draft = await getSetting(c.db, 'welcome_draft');
    if (!draft) return c.tg.answerCallback(cq.id, 'Already handled');
    await setSetting(c.db, 'welcome_msg', draft);
    await setSetting(c.db, 'welcome_draft', null);
    await c.tg.answerCallback(cq.id, 'Saved');
    return c.tg.editMessage(chatId, messageId, T.welcomeSaved);
  }
  if (action === 'reset') {
    await setSetting(c.db, 'welcome_msg', null);
    await updateUser(c.db, user.id, { state: null });
    await c.tg.answerCallback(cq.id, 'Default restored');
    return c.tg.editMessage(chatId, messageId, T.welcomeReset);
  }
  await setSetting(c.db, 'welcome_draft', null);
  await c.tg.answerCallback(cq.id);
  return c.tg.editMessage(chatId, messageId, T.welcomeKept);
}

export async function welcomeEnabled(c) {
  return (await getSetting(c.db, 'welcome_dm')) !== '0'; // on unless the owner turned it off
}

export default {
  commands: { welcome: adminOnly(welcome) },
  callbacks: [[/^wl:(save|cancel|reset)$/, adminOnly(onWelcomeButton)]],
};
