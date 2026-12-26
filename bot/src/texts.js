// Every message the bot sends lives here, so wording can change in one place.
import { escapeHtml as e, formatMinute } from './util.js';

const name = (user) => e(user?.first_name || 'there');

const trainerBody = (remindMin) =>
  `Here's your vocabulary trainer. Start with the level test, then learn a few words every day.\n\n` +
  (remindMin === null || remindMin === undefined
    ? `Want a daily reminder? Send /time.`
    : `⏰ I'll remind you every day at <b>${formatMinute(remindMin)}</b> (Tashkent time). Change it with /time.`);

export const T = {
  welcome: (user, remindMin) => `You're all set, ${name(user)}! 🎉\n\n` + trainerBody(remindMin),

  welcomeAfterJoin: (user, remindMin) => `Welcome to the channel, ${name(user)}! ✅\n\n` + trainerBody(remindMin),

  again: (user) => `Here's your trainer, ${name(user)}. Keep your streak going! 🔥`,

  askToJoin: (user, channelTitle) =>
    `Hi ${name(user)}! 👋\n\n` +
    `The vocabulary trainer is free for members of <b>${e(channelTitle)}</b>.\n\n` +
    `1. Join the channel\n2. Come back and tap <b>I've joined</b>`,

  notYet: `I can't see you in the channel yet. Join first, then tap "I've joined" again.`,

  joinSent: `Your join request is sent. I'll message you here as soon as it's approved.`,

  timePrompt: (current) =>
    `When should I remind you? (Tashkent time)` +
    (current === null || current === undefined ? `\n\nReminders are off right now.` : `\n\nNow: <b>${formatMinute(current)}</b>`),

  timeSet: (min) => `Done! I'll remind you every day at <b>${formatMinute(min)}</b> (Tashkent time). ⏰`,

  remindersOff: `Reminders are off. Turn them back on any time with /time.`,

  needStartFirst: `Send /start first to get your trainer.`,

  help:
    `I give you access to the vocabulary trainer and remind you to practise.\n\n` +
    `/start – get the trainer\n` +
    `/time – change your reminder time\n` +
    `/stop – turn reminders off\n` +
    `/privacy – what I keep about you`,

  privacy:
    `I keep only your Telegram ID, name, username, reminder time and how you found me. ` +
    `I use them to give you the trainer and send reminders, and nothing else.\n\n` +
    `Your learning progress stays in your own browser. I never see it.`,

  deleted: `Done. I've deleted everything I kept about you. Send /start if you want to come back.`,

  unknown: `Send /start to get your trainer, or /help to see what I can do.`,

  reminders: [
    `Time for today's words! 🔥 Ten minutes keeps your streak alive.`,
    `Your words are waiting 📚 A short session now beats a long one later.`,
    `Quick check-in ⏰ Have you done today's reviews yet?`,
    `Small steps, big vocabulary 💪 Open the trainer for today's session.`,
    `Words you review today are words you'll remember in the exam 🎯`,
    `Don't break the chain! 🔗 Today's session is ready.`,
    `A few minutes with your words today? 🌱 Your future band score says thanks.`,
  ],

  // ---- admin --------------------------------------------------------------

  notAdmin: `That command is only for the bot's owner.`,

  stats: (s) => {
    const lines = [
      `📊 <b>Bot stats</b>`,
      ``,
      `Users: <b>${s.total}</b>${s.blocked ? ` (${s.blocked} blocked the bot)` : ''}`,
      `Got the trainer: <b>${s.verified}</b>`,
      `Reminders on: <b>${s.reminders}</b>`,
      `New this week: <b>${s.new_week}</b>`,
      `Used the bot this week: <b>${s.active_week}</b>`,
      `Join requests approved this week: <b>${s.approvals_week}</b>`,
    ];
    if (s.sources?.length) {
      lines.push('', `<b>Top start links</b>`);
      for (const r of s.sources) lines.push(`${e(r.source)}: ${r.n}`);
    }
    return lines.join('\n');
  },

  broadcastAsk: (n) =>
    `Send me the message for all <b>${n}</b> users. It can be text, a photo, a video or anything else.\n\nSend /cancel to stop.`,
  broadcastPreview: `Here's how it will look:`,
  broadcastConfirm: (n) => `Send this to <b>${n}</b> users?`,
  broadcastBusy: `Another broadcast is still sending. Wait for it to finish, or stop it first.`,
  broadcastSending: (n) => `Sending to ${n} users. I'll tell you when it's done.`,
  broadcastCancelled: `Cancelled. Nothing was sent.`,
  broadcastStopped: (b) => `Stopped. Sent to ${b.sent} of ${b.total} users.`,
  broadcastDone: (b) => `✅ Broadcast finished: sent to ${b.sent} users${b.failed ? `, ${b.failed} couldn't receive it` : ''}.`,
  cancelled: `Okay, cancelled.`,

  settings: (s, chans) => {
    const title = (id) => {
      if (!id) return 'not set';
      const c = chans.find((x) => String(x.id) === String(id));
      return c ? e(c.title || c.username || id) : `${e(id)} (I'm not an admin there)`;
    };
    return (
      `⚙️ <b>Settings</b>\n\n` +
      `🔒 Must join for access: <b>${title(s.required_chat)}</b>\n` +
      `✅ Auto-approve join requests: <b>${title(s.approve_chat)}</b>\n` +
      `👋 Welcome message to new members: <b>${s.welcome_dm === '0' ? 'off' : 'on'}</b>${s.welcome_msg ? ' (your own text)' : ' (default text)'}\n\n` +
      (chans.length
        ? `Channels where I'm an admin: ${chans.map((c) => e(c.title || c.username || c.id)).join(', ')}`
        : `I'm not an admin in any channel yet. Add me as an admin to your channel and I'll message you here.`)
    );
  },
  pickChannel: (what) => `Which channel should I use ${what}?`,
  welcomeHelp:
    `When it's on, everyone who asks to join gets your welcome message with a button that starts the bot.`,

  addedAsAdmin: (chat, canInvite) =>
    `I'm now an admin in <b>${e(chat.title || chat.username || chat.id)}</b>. What should I use it for?` +
    (canInvite ? '' : `\n\nTo approve join requests, also give me the right to invite users.`),

  removedAsAdmin: (chat) =>
    `I'm no longer an admin in <b>${e(chat.title || chat.id)}</b>, so I can't check members or approve requests there.`,

  cantCheck: (title) =>
    `⚠️ I couldn't check members of <b>${e(title)}</b>, so I let people in without checking. ` +
    `Make sure I'm still an admin there.`,

  cantApprove: (title, reason) =>
    `⚠️ I couldn't approve a join request in <b>${e(title)}</b>: ${e(reason)}. ` +
    `Make sure I'm an admin there with the right to invite users.`,

  welcomeDm:
    `Welcome to the channel! 👋\n\n` +
    `Here's a gift for you: a free vocabulary trainer with the 3,766 most useful English words, ` +
    `Uzbek meanings and short daily reviews.\n\n` +
    `Tap the button below to get it.`,

  welcomeCurrent: (custom) =>
    custom ? `This is the welcome message new members get now:` : `New members get this default welcome message now:`,
  welcomeAsk:
    `Send me the new welcome message. Text, a photo, a video or a GIF with a caption all work, and ` +
    `bold, italics and links are kept. I'll add the "Get the free trainer" button under it.\n\n` +
    `Send /cancel to keep the current one.`,
  welcomeWrongType: `I can use text, a photo, a video, a GIF or a file. Send one of those, or /cancel.`,
  welcomePreview: `Here's how new members will see it:`,
  welcomeConfirm: `Save this as the welcome message?`,
  welcomeSaved: `✅ Saved. Everyone who asks to join your channel gets this message from now on.`,
  welcomeReset: `Done. New members get the default welcome message again.`,
  welcomeKept: `Okay, the welcome message stays as it was.`,
};

export const BTN = {
  openTrainer: (url) => ({ text: '📚 Open the trainer', url }),
  join: (url) => ({ text: '➡️ Join the channel', url }),
  joined: { text: "✅ I've joined", callback_data: 'check' },
  changeTime: { text: '⏰ Change time', callback_data: 'time:menu' },
  getTrainer: (url) => ({ text: '🎁 Get the free trainer', url }),
};

export function kb(...rows) {
  return { reply_markup: { inline_keyboard: rows.filter((r) => r && r.length) } };
}

export function timeKeyboard() {
  const rows = [];
  const hours = [];
  for (let h = 6; h <= 23; h += 1) hours.push(h);
  for (let i = 0; i < hours.length; i += 4) {
    rows.push(
      hours.slice(i, i + 4).map((h) => ({ text: `${String(h).padStart(2, '0')}:00`, callback_data: `time:${h}` })),
    );
  }
  rows.push([{ text: '🔕 No reminders', callback_data: 'time:off' }]);
  return { reply_markup: { inline_keyboard: rows } };
}
