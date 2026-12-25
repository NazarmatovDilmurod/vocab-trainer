// /help, /privacy and deleting your own data.
import { T, kb } from '../texts.js';
import { deleteUser } from '../db.js';

async function help(c, msg, user) {
  return c.tg.sendMessage(user.id, T.help);
}

async function privacy(c, msg, user) {
  return c.tg.sendMessage(user.id, T.privacy, kb([{ text: '🗑 Delete my data', callback_data: 'forget:ask' }]));
}

async function myid(c, msg, user) {
  return c.tg.sendMessage(user.id, `Your Telegram ID: <code>${user.id}</code>`);
}

async function onForget(c, cq, user, match) {
  const chatId = cq.message.chat.id;
  const messageId = cq.message.message_id;
  if (match[1] === 'ask') {
    await c.tg.answerCallback(cq.id);
    return c.tg.editMessage(
      chatId,
      messageId,
      `Delete everything I keep about you? You'll stop getting reminders.`,
      kb([
        { text: 'Yes, delete', callback_data: 'forget:yes' },
        { text: 'Keep it', callback_data: 'forget:no' },
      ]),
    );
  }
  if (match[1] === 'yes') {
    await deleteUser(c.db, user.id);
    await c.tg.answerCallback(cq.id, 'Deleted');
    return c.tg.editMessage(chatId, messageId, T.deleted);
  }
  await c.tg.answerCallback(cq.id);
  return c.tg.editMessage(chatId, messageId, T.privacy);
}

export default {
  commands: { help, privacy, myid },
  callbacks: [[/^forget:(ask|yes|no)$/, onForget]],
};
