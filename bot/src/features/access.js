// /start: check channel membership, hand out the trainer link, register for reminders.
import { T, BTN, kb } from '../texts.js';
import { getSetting, getChannel, setInviteLink, updateUser } from '../db.js';
import { alertOwner, isAdmin, showAdminCommands } from '../context.js';
import { tashkentDate } from '../util.js';
import { TelegramError } from '../telegram.js';

const MEMBER = new Set(['creator', 'administrator', 'member']);

/** true = member, false = not a member, null = couldn't check. */
export async function checkMember(c, chatId, userId) {
  try {
    const m = await c.tg.call('getChatMember', { chat_id: chatId, user_id: userId });
    if (MEMBER.has(m.status)) return true;
    if (m.status === 'restricted') return Boolean(m.is_member);
    return false;
  } catch (err) {
    if (err instanceof TelegramError && /participant_id_invalid|user not found/i.test(err.description)) return false;
    console.warn('getChatMember failed', err.message);
    return null;
  }
}

/** A link people can use to join: the public @username, or an invite link the bot creates. */
export async function joinLink(c, chat) {
  if (chat.username) return `https://t.me/${chat.username}`;
  if (chat.invite_link) return chat.invite_link;
  const approveChat = await getSetting(c.db, 'approve_chat');
  try {
    const link = await c.tg.call('createChatInviteLink', {
      chat_id: chat.id,
      name: 'Vocabulary trainer bot',
      creates_join_request: String(approveChat) === String(chat.id),
    });
    await setInviteLink(c.db, chat.id, link.invite_link);
    return link.invite_link;
  } catch (err) {
    console.warn('createChatInviteLink failed', err.message);
    return null;
  }
}

/** Give the user the trainer link. First time: switch on reminders. */
export async function grantAccess(c, user, { justJoined = false } = {}) {
  const site = c.config.siteUrl;
  if (user.verified) {
    await c.tg.sendMessage(user.id, T.again(user), kb([BTN.openTrainer(site)], [BTN.changeTime]));
    return;
  }
  const remindMin = c.config.defaultRemindMin;
  // Today counts as done: they just got the link, so the first reminder comes tomorrow.
  await updateUser(c.db, user.id, { verified: 1, remind_min: remindMin, last_reminded: tashkentDate(c.now()) });
  const text = justJoined ? T.welcomeAfterJoin(user, remindMin) : T.welcome(user, remindMin);
  await c.tg.sendMessage(user.id, text, kb([BTN.openTrainer(site)]));
}

async function requiredChannel(c) {
  const id = await getSetting(c.db, 'required_chat');
  if (!id) return null;
  return (await getChannel(c.db, id)) || { id, title: 'the channel' };
}

export async function start(c, msg, user) {
  if (await isAdmin(c, user.id)) await showAdminCommands(c, user.id); // keeps the owner's menu current
  const chat = await requiredChannel(c);
  if (!chat) return grantAccess(c, user);

  const member = await checkMember(c, chat.id, user.id);
  if (member === null) {
    // Fail open: a broken check must never lock learners out.
    await alertOwner(c, 'check', T.cantCheck(chat.title || chat.id));
    return grantAccess(c, user);
  }
  if (member) return grantAccess(c, user);

  const link = await joinLink(c, chat);
  if (!link) {
    await alertOwner(c, 'check', T.cantCheck(chat.title || chat.id));
    return grantAccess(c, user);
  }
  return c.tg.sendMessage(user.id, T.askToJoin(user, chat.title || 'my channel'), kb([BTN.join(link)], [BTN.joined]));
}

export async function onCheck(c, cq, user) {
  const chat = await requiredChannel(c);
  const member = chat ? await checkMember(c, chat.id, user.id) : true;
  if (member === false) {
    return c.tg.answerCallback(cq.id, T.notYet, true);
  }
  await c.tg.answerCallback(cq.id);
  try {
    await c.tg.call('editMessageReplyMarkup', {
      chat_id: user.id,
      message_id: cq.message.message_id,
      reply_markup: { inline_keyboard: [] },
    });
  } catch {
    // The old message may be too old to edit. Not important.
  }
  return grantAccess(c, user, { justJoined: true });
}

export default {
  commands: { start },
  callbacks: [[/^check$/, onCheck]],
};
