// Daily reminders: /time, /stop, and the cron job that sends them.
import { T, BTN, kb, timeKeyboard } from '../texts.js';
import { updateUser, dueReminders, markReminded, markBlocked } from '../db.js';
import { isGoneError, isRateLimit } from '../telegram.js';
import { tashkentDate, tashkentMinute } from '../util.js';

async function time(c, msg, user) {
  if (!user.verified) return c.tg.sendMessage(user.id, T.needStartFirst);
  return c.tg.sendMessage(user.id, T.timePrompt(user.remind_min), timeKeyboard());
}

async function stop(c, msg, user) {
  await updateUser(c.db, user.id, { remind_min: null });
  return c.tg.sendMessage(user.id, T.remindersOff);
}

async function onTime(c, cq, user, match) {
  const value = match[1];
  const chatId = cq.message.chat.id;
  const messageId = cq.message.message_id;
  if (!user.verified) return c.tg.answerCallback(cq.id, T.needStartFirst, true);

  if (value === 'menu') {
    await c.tg.answerCallback(cq.id);
    return c.tg.sendMessage(user.id, T.timePrompt(user.remind_min), timeKeyboard());
  }
  if (value === 'off') {
    await updateUser(c.db, user.id, { remind_min: null });
    await c.tg.answerCallback(cq.id, 'Reminders off');
    return c.tg.editMessage(chatId, messageId, T.remindersOff);
  }
  const hour = Number(value);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return c.tg.answerCallback(cq.id);
  const min = hour * 60;
  const fields = { remind_min: min };
  // If that time has already passed today, start tomorrow instead of sending one right now.
  if (min <= tashkentMinute(c.now())) fields.last_reminded = tashkentDate(c.now());
  await updateUser(c.db, user.id, fields);
  await c.tg.answerCallback(cq.id, 'Saved');
  return c.tg.editMessage(chatId, messageId, T.timeSet(min));
}

/**
 * Sends the reminders that are due. Uses at most `budget.left` Telegram calls,
 * so a big evening batch is spread over the next few minutes automatically.
 */
export async function sendReminders(c, budget) {
  if (budget.left <= 0) return { sent: 0 };
  const now = c.now();
  const date = tashkentDate(now);
  const due = await dueReminders(c.db, {
    minute: tashkentMinute(now),
    date,
    windowMin: c.config.reminderWindowMin,
    limit: budget.left,
  });
  if (!due.length) return { sent: 0 };

  const dayIndex = Math.floor(now.getTime() / 86400000);
  const done = [];
  const gone = [];
  try {
    for (const u of due) {
      if (budget.left <= 0) break;
      budget.left -= 1;
      const text = T.reminders[(dayIndex + u.id) % T.reminders.length];
      try {
        await c.tg.sendMessage(u.id, text, kb([BTN.openTrainer(c.config.siteUrl)], [BTN.changeTime]));
        done.push(u.id);
      } catch (err) {
        if (isGoneError(err)) {
          gone.push(u.id);
        } else if (isRateLimit(err)) {
          budget.left = 0; // Telegram asked us to slow down: the rest go next minute.
          break;
        } else {
          console.warn('reminder failed', u.id, err.message);
          done.push(u.id); // don't retry a broken send all evening
        }
      }
    }
  } finally {
    await markReminded(c.db, done, date);
    await markBlocked(c.db, gone);
  }
  return { sent: done.length, gone: gone.length };
}

export default {
  commands: { time, stop },
  callbacks: [[/^time:(\w+)$/, onTime]],
};
