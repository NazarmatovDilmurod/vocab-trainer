// Channel admin events: the bot being made an admin, and join requests to approve.
import { T, BTN, kb } from '../texts.js';
import {
  upsertChannel,
  getSetting,
  setSetting,
  getUser,
  markBlocked,
  updateUser,
  recordApproval,
  getChannel,
} from '../db.js';
import { ownerId, isAdmin, alertOwner, botUsername, showAdminCommands } from '../context.js';
import { grantAccess } from './access.js';
import { TelegramError } from '../telegram.js';

const GROUP_TYPES = new Set(['channel', 'supergroup', 'group']);

export function channelChoiceKeyboard(chatId) {
  return kb(
    [{ text: '🔒 Require it for the trainer', callback_data: `ch:req:${chatId}` }],
    [{ text: '✅ Auto-approve join requests', callback_data: `ch:app:${chatId}` }],
    [{ text: '⚙️ All settings', callback_data: 'set:menu' }],
  );
}

export async function onMyChatMember(c, upd) {
  const { chat, from, new_chat_member: member } = upd;

  if (chat.type === 'private') {
    // The user blocked or unblocked the bot.
    if (member.status === 'kicked') await markBlocked(c.db, [chat.id]);
    else if (member.status === 'member') await updateUser(c.db, chat.id, { blocked: 0 });
    return;
  }
  if (!GROUP_TYPES.has(chat.type)) return;

  await upsertChannel(c.db, chat, member, c.now());
  const nowAdmin = member.status === 'administrator';

  if (!nowAdmin) {
    const [req, app] = await Promise.all([getSetting(c.db, 'required_chat'), getSetting(c.db, 'approve_chat')]);
    if (String(req) === String(chat.id) || String(app) === String(chat.id)) {
      await alertOwner(c, `removed_${chat.id}`, T.removedAsAdmin(chat));
    }
    return;
  }

  // The first person to make the bot an admin becomes its owner, unless ADMIN_IDS is set.
  if (!(await ownerId(c))) {
    await setSetting(c.db, 'owner_id', from.id);
    await showAdminCommands(c, from.id);
  }
  if (!(await isAdmin(c, from.id))) return;
  try {
    await c.tg.sendMessage(from.id, T.addedAsAdmin(chat, member.can_invite_users), channelChoiceKeyboard(chat.id));
  } catch (err) {
    // They haven't pressed Start in the bot yet. /settings shows the same choice later.
    console.warn('could not message admin', err.message);
  }
}

export async function onJoinRequest(c, req) {
  const { chat, from, user_chat_id: userChatId } = req;
  const approveChat = await getSetting(c.db, 'approve_chat');
  if (String(approveChat) !== String(chat.id)) return;

  try {
    await c.tg.call('approveChatJoinRequest', { chat_id: chat.id, user_id: from.id });
  } catch (err) {
    if (err instanceof TelegramError && /user_already_participant|hide_requester_missing/i.test(err.description)) {
      // Already handled by someone else.
    } else {
      await alertOwner(c, 'approve', T.cantApprove(chat.title || chat.id, err.description || err.message));
      return;
    }
  }
  await recordApproval(c.db, from.id, chat.id, c.now());

  // Someone who started the bot and needed this channel: give them the trainer right away.
  const user = await getUser(c.db, from.id);
  const required = await getSetting(c.db, 'required_chat');
  if (user && !user.blocked && String(required) === String(chat.id)) {
    try {
      await grantAccess(c, user, { justJoined: true });
    } catch (err) {
      console.warn('could not send trainer after approval', err.message);
    }
    return;
  }

  if ((await getSetting(c.db, 'welcome_dm')) === '1' && !user) {
    try {
      const bot = await botUsername(c);
      await c.tg.sendMessage(userChatId, T.welcomeDm, kb([BTN.getTrainer(`https://t.me/${bot}?start=channel`)]));
    } catch (err) {
      console.warn('welcome message failed', err.message);
    }
  }
}

export async function channelTitle(c, id) {
  const ch = await getChannel(c.db, id);
  return ch?.title || ch?.username || String(id);
}
