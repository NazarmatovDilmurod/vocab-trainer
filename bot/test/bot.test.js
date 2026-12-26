import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { runCron } from '../src/index.js';
import { webhookSecret } from '../src/util.js';
import { getUser, getSetting, setSetting } from '../src/db.js';
import { setup, user, message, callback, CHANNEL, botAddedAsAdmin, joinRequest } from './helpers.js';

const OWNER = user(111, 'Dilmurod');
const LEARNER = user(222, 'Aziza');
const SITE = 'https://nazarmatovdilmurod.github.io/vocab-trainer/';

const buttons = (call) => call.params.reply_markup?.inline_keyboard.flat() ?? [];

/** Bot with an owner and a required + auto-approve channel. */
async function configured(opts = {}) {
  const b = setup(opts);
  await b.send(message(OWNER, '/start'));
  await b.send(botAddedAsAdmin(OWNER));
  await b.send(callback(OWNER, `ch:req:${CHANNEL.id}`));
  await b.send(callback(OWNER, `ch:app:${CHANNEL.id}`));
  b.tg.reset();
  return b;
}

test('without a required channel, /start gives the trainer and turns on reminders', async () => {
  const b = setup();
  await b.send(message(LEARNER, '/start'));
  const msg = b.tg.last();
  assert.match(msg.params.text, /You're all set, Aziza/);
  assert.match(msg.params.text, /20:00/);
  assert.deepEqual(buttons(msg)[0], { text: '📚 Open the trainer', url: SITE });
  const u = await getUser(b.db, LEARNER.id);
  assert.equal(u.verified, 1);
  assert.equal(u.remind_min, 1200);
  assert.equal(u.last_reminded, '2026-12-25');
});

test('a second /start just resends the link', async () => {
  const b = setup();
  await b.send(message(LEARNER, '/start'));
  await b.send(message(LEARNER, '/start'));
  assert.match(b.tg.last().params.text, /Here's your trainer, Aziza/);
});

test('names are escaped in HTML messages', async () => {
  const b = setup();
  await b.send(message(user(5, '<b>Bad</b> & co'), '/start'));
  assert.match(b.tg.last().params.text, /&lt;b&gt;Bad&lt;\/b&gt; &amp; co/);
});

test('the first person to make the bot an admin becomes the owner and gets the setup choice', async () => {
  const b = setup();
  await b.send(message(OWNER, '/start'));
  await b.send(botAddedAsAdmin(OWNER));
  assert.equal(await getSetting(b.db, 'owner_id'), String(OWNER.id));
  const scoped = b.tg.last('setMyCommands');
  assert.deepEqual(scoped.params.scope, { type: 'chat', chat_id: OWNER.id });
  const dm = b.tg.last();
  assert.equal(dm.params.chat_id, OWNER.id);
  assert.match(dm.params.text, /I'm now an admin in <b>Dilmurod's IELTS<\/b>/);
  assert.ok(buttons(dm).some((x) => x.callback_data === `ch:req:${CHANNEL.id}`));

  // Someone else adding the bot later doesn't take over.
  await b.send(botAddedAsAdmin(user(999), { id: -100777, title: 'Other', type: 'channel' }));
  assert.equal(await getSetting(b.db, 'owner_id'), String(OWNER.id));
});

test('a missing invite right is pointed out', async () => {
  const b = setup();
  await b.send(botAddedAsAdmin(OWNER, CHANNEL, { can_invite_users: false }));
  assert.match(b.tg.last().params.text, /right to invite users/);
});

test('ADMIN_IDS overrides the owner rule', async () => {
  const b = setup({ env: { ADMIN_IDS: '333' } });
  await b.send(botAddedAsAdmin(OWNER));
  assert.equal(await getSetting(b.db, 'owner_id'), null);
  await b.send(message(OWNER, '/stats'));
  assert.match(b.tg.last().params.text, /only for the bot's owner/);
  await b.send(message(user(333), '/stats'));
  assert.match(b.tg.last().params.text, /Bot stats/);
});

test('non-members are asked to join, then get the trainer after "I\'ve joined"', async () => {
  let isMember = false;
  const b = await configured({
    handlers: { getChatMember: () => ({ status: isMember ? 'member' : 'left', user: LEARNER }) },
  });
  await b.send(message(LEARNER, '/start'));
  const ask = b.tg.last();
  assert.match(ask.params.text, /free for members of <b>Dilmurod's IELTS<\/b>/);
  // Private channel and it is the auto-approve channel: the invite link creates join requests.
  const invite = b.tg.last('createChatInviteLink');
  assert.equal(invite.params.creates_join_request, true);
  assert.deepEqual(buttons(ask)[0], { text: '➡️ Join the channel', url: 'https://t.me/+fakeInvite' });
  assert.equal((await getUser(b.db, LEARNER.id)).verified, 0);

  await b.send(callback(LEARNER, 'check'));
  const alert = b.tg.last('answerCallbackQuery');
  assert.equal(alert.params.show_alert, true);
  assert.match(alert.params.text, /can't see you in the channel yet/);

  isMember = true;
  await b.send(callback(LEARNER, 'check'));
  assert.match(b.tg.last().params.text, /Welcome to the channel, Aziza/);
  assert.equal((await getUser(b.db, LEARNER.id)).verified, 1);

  // The invite link is reused, not created again.
  b.tg.reset();
  isMember = false;
  await b.send(message(user(223), '/start'));
  assert.equal(b.tg.sent('createChatInviteLink').length, 0);
});

test('a public channel uses its @username link', async () => {
  const pub = { ...CHANNEL, username: 'dilmurod_nazarmatov' };
  const b = setup({ handlers: { getChatMember: () => ({ status: 'left' }) } });
  await b.send(botAddedAsAdmin(OWNER, pub));
  await b.send(callback(OWNER, `ch:req:${pub.id}`));
  await b.send(message(LEARNER, '/start'));
  assert.equal(buttons(b.tg.last())[0].url, 'https://t.me/dilmurod_nazarmatov');
});

test('restricted members still count as members', async () => {
  const b = await configured({ handlers: { getChatMember: () => ({ status: 'restricted', is_member: true }) } });
  await b.send(message(LEARNER, '/start'));
  assert.match(b.tg.last().params.text, /You're all set/);
});

test('if the check fails, learners get in anyway and the owner is told once', async () => {
  const b = await configured({
    handlers: { getChatMember: () => ({ error_code: 400, description: 'Bad Request: member list is inaccessible' }) },
  });
  await b.send(message(LEARNER, '/start'));
  await b.send(message(user(224), '/start'));
  const toOwner = b.tg.sent().filter((m) => m.params.chat_id === OWNER.id);
  assert.equal(toOwner.length, 1);
  assert.match(toOwner[0].params.text, /couldn't check members/);
  const toLearner = b.tg.sent().filter((m) => m.params.chat_id === LEARNER.id);
  assert.match(toLearner[0].params.text, /You're all set/);
});

test('join requests to the approve channel are approved, and a waiting learner gets the trainer', async () => {
  const b = await configured({ handlers: { getChatMember: () => ({ status: 'left' }) } });
  await b.send(message(LEARNER, '/start')); // asked to join
  b.tg.reset();
  await b.send(joinRequest(LEARNER));
  const approve = b.tg.last('approveChatJoinRequest');
  assert.deepEqual(approve.params, { chat_id: CHANNEL.id, user_id: LEARNER.id });
  assert.match(b.tg.last().params.text, /Welcome to the channel, Aziza/);
  assert.equal((await getUser(b.db, LEARNER.id)).verified, 1);
});

test('someone who never started the bot gets the welcome before approval, with a button that starts the bot', async () => {
  const b = await configured();
  const stranger = user(555, 'Bobur');
  await b.send(joinRequest(stranger));
  const order = b.tg.calls.map((x) => x.method).filter((m) => m === 'sendMessage' || m === 'approveChatJoinRequest');
  assert.deepEqual(order, ['sendMessage', 'approveChatJoinRequest']);
  const dm = b.tg.last();
  assert.equal(dm.params.chat_id, 555);
  assert.match(dm.params.text, /free vocabulary trainer/);
  assert.deepEqual(buttons(dm), [{ text: '🎁 Get the free trainer', url: 'https://t.me/test_vocab_bot?start=welcome' }]);
});

test('pressing the welcome button records where they came from and gives the trainer', async () => {
  const b = await configured({ handlers: { getChatMember: () => ({ status: 'member' }) } });
  await b.send(joinRequest(user(556)));
  await b.send(message(user(556), '/start welcome'));
  assert.match(b.tg.last().params.text, /You're all set/);
  assert.equal((await getUser(b.db, 556)).source, 'welcome');
});

test('the welcome message can be turned off', async () => {
  const b = await configured();
  await b.send(callback(OWNER, 'set:welcome'));
  assert.equal(await getSetting(b.db, 'welcome_dm'), '0');
  b.tg.reset();
  await b.send(joinRequest(user(557)));
  assert.equal(b.tg.sent('approveChatJoinRequest').length, 1);
  assert.equal(b.tg.sent().length, 0);
});

test('a known learner who joins gets the trainer, not the welcome', async () => {
  const b = await configured({ handlers: { getChatMember: () => ({ status: 'left' }) } });
  await b.send(message(LEARNER, '/start'));
  b.tg.reset();
  await b.send(joinRequest(LEARNER));
  const msgs = b.tg.sent();
  assert.equal(msgs.length, 1);
  assert.match(msgs[0].params.text, /Welcome to the channel, Aziza/);
});

test('/welcome: the owner sends a new message, sees a preview and saves it; formatting is kept', async () => {
  const b = await configured();
  await b.send(message(OWNER, '/welcome'));
  assert.equal(b.tg.sent().length, 3); // label, current welcome, ask
  assert.match(b.tg.last().params.text, /Send me the new welcome message/);

  const custom = message(OWNER, 'Salom! Read my guide');
  custom.message.entities = [{ type: 'text_link', offset: 8, length: 13, url: 'https://t.me/dilmurod_nazarmatov/5' }];
  b.tg.reset();
  await b.send(custom);
  const preview = b.tg.sent()[1];
  assert.equal(preview.params.text, 'Salom! Read my guide');
  assert.deepEqual(preview.params.entities, custom.message.entities);
  assert.equal(preview.params.parse_mode, undefined);
  assert.equal(buttons(preview)[0].url, 'https://t.me/test_vocab_bot?start=welcome');
  assert.equal(await getSetting(b.db, 'welcome_msg'), null); // not saved until confirmed

  await b.send(callback(OWNER, 'wl:save'));
  b.tg.reset();
  await b.send(joinRequest(user(560)));
  const dm = b.tg.last();
  assert.equal(dm.params.chat_id, 560);
  assert.equal(dm.params.text, 'Salom! Read my guide');
  assert.deepEqual(dm.params.entities, custom.message.entities);

  // Back to the default.
  await b.send(callback(OWNER, 'wl:reset'));
  assert.equal(await getSetting(b.db, 'welcome_msg'), null);
});

test('/welcome accepts a photo with a caption, and cancel keeps the old message', async () => {
  const b = await configured();
  await b.send(message(OWNER, '/welcome'));
  const photo = message(OWNER, undefined);
  delete photo.message.text;
  photo.message.photo = [{ file_id: 'small' }, { file_id: 'big' }];
  photo.message.caption = 'Welcome!';
  photo.message.caption_entities = [{ type: 'bold', offset: 0, length: 8 }];
  await b.send(photo);
  const sent = b.tg.last('sendPhoto');
  assert.equal(sent.params.photo, 'big');
  assert.deepEqual(sent.params.caption_entities, [{ type: 'bold', offset: 0, length: 8 }]);
  await b.send(callback(OWNER, 'wl:cancel'));
  assert.equal(await getSetting(b.db, 'welcome_msg'), null);

  await b.send(message(OWNER, '/welcome'));
  await b.send(message(OWNER, '/cancel'));
  await b.send(message(OWNER, 'just chatting'));
  assert.match(b.tg.last().params.text, /Send \/start/);
});

test('only the owner can change the welcome message', async () => {
  const b = await configured();
  await b.send(message(LEARNER, '/welcome'));
  assert.match(b.tg.last().params.text, /only for the bot's owner/);
  await b.send(callback(LEARNER, 'wl:reset'));
  assert.match(b.tg.last('answerCallbackQuery').params.text, /only for the bot's owner/);
});

test('join requests to other channels are left alone', async () => {
  const b = await configured();
  await b.send(joinRequest(LEARNER, { id: -100555, title: 'Other', type: 'channel' }));
  assert.equal(b.tg.calls.length, 0);
});

test('a failed approval alerts the owner', async () => {
  const b = await configured({
    handlers: { approveChatJoinRequest: () => ({ error_code: 400, description: 'Bad Request: not enough rights' }) },
  });
  await b.send(joinRequest(LEARNER));
  const msg = b.tg.last();
  assert.equal(msg.params.chat_id, OWNER.id);
  assert.match(msg.params.text, /couldn't approve a join request/);
});

test('/time sets the reminder time; a time that already passed starts tomorrow', async () => {
  const b = setup({ now: '2026-12-25T05:00:00Z' }); // 10:00 in Tashkent
  await b.send(message(LEARNER, '/start'));
  await b.db.prepare('UPDATE users SET last_reminded = NULL').run();

  await b.send(message(LEARNER, '/time'));
  const kb = buttons(b.tg.last());
  assert.equal(kb.length, 19);
  assert.equal(kb.at(-1).callback_data, 'time:off');

  await b.send(callback(LEARNER, 'time:21'));
  let u = await getUser(b.db, LEARNER.id);
  assert.equal(u.remind_min, 21 * 60);
  assert.equal(u.last_reminded, null);
  assert.match(b.tg.last('editMessageText').params.text, /21:00/);

  await b.send(callback(LEARNER, 'time:8'));
  u = await getUser(b.db, LEARNER.id);
  assert.equal(u.remind_min, 480);
  assert.equal(u.last_reminded, '2026-12-25');

  await b.send(message(LEARNER, '/stop'));
  assert.equal((await getUser(b.db, LEARNER.id)).remind_min, null);
});

test('/time before /start asks the user to start first', async () => {
  const b = setup();
  await b.send(message(LEARNER, '/time'));
  assert.match(b.tg.last().params.text, /Send \/start first/);
});

async function learners(b, n, { remind = 1200, startId = 1000 } = {}) {
  for (let i = 0; i < n; i += 1) {
    await b.db
      .prepare(
        `INSERT INTO users (id, first_name, created_at, last_seen, verified, remind_min) VALUES (?, ?, 0, 0, 1, ?)`,
      )
      .bind(startId + i, `L${i}`, remind)
      .run();
  }
}

test('reminders go out at their time, once a day, spread over minutes', async () => {
  const b = setup({ now: '2026-12-25T14:59:00Z' }); // 19:59 Tashkent
  await learners(b, 100);
  let r = await runCron(b.ctx());
  assert.equal(r.reminders.sent, 0);

  b.clock.now = new Date('2026-12-25T15:00:00Z'); // 20:00
  r = await runCron(b.ctx());
  assert.equal(r.reminders.sent, 40);
  const one = b.tg.last();
  assert.equal(buttons(one)[0].url, SITE);

  b.clock.now = new Date('2026-12-25T15:01:00Z');
  assert.equal((await runCron(b.ctx())).reminders.sent, 40);
  b.clock.now = new Date('2026-12-25T15:02:00Z');
  assert.equal((await runCron(b.ctx())).reminders.sent, 20);
  b.clock.now = new Date('2026-12-25T15:03:00Z');
  assert.equal((await runCron(b.ctx())).reminders.sent, 0);
  assert.equal(b.tg.sent().length, 100);
  assert.equal(new Set(b.tg.sent().map((m) => m.params.chat_id)).size, 100);

  // Next day, again.
  b.clock.now = new Date('2026-12-26T15:00:00Z');
  assert.equal((await runCron(b.ctx())).reminders.sent, 40);
});

test('reminders more than 3 hours late are skipped', async () => {
  const b = setup({ now: '2026-12-25T18:30:00Z' }); // 23:30 Tashkent
  await learners(b, 3); // 20:00
  assert.equal((await runCron(b.ctx())).reminders.sent, 0);
});

test('users who blocked the bot are marked and skipped; a rate limit stops the run', async () => {
  let n = 0;
  const b = setup({
    now: '2026-12-25T15:00:00Z',
    handlers: {
      sendMessage: (p) => {
        n += 1;
        if (p.chat_id === 1000) return { error_code: 403, description: 'Forbidden: bot was blocked by the user' };
        if (n === 4) return { error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 3 } };
        return { message_id: n };
      },
    },
  });
  await learners(b, 10);
  const r = await runCron(b.ctx());
  assert.equal(r.reminders.sent, 2);
  assert.equal((await getUser(b.db, 1000)).blocked, 1);
  assert.equal((await getUser(b.db, 1003)).last_reminded, null); // rate-limited one is retried
  b.clock.now = new Date('2026-12-25T15:01:00Z');
  assert.equal((await runCron(b.ctx())).reminders.sent, 7);
});

test('blocking and unblocking the bot is tracked', async () => {
  const b = setup();
  await b.send(message(LEARNER, '/start'));
  const ev = (status) => ({
    update_id: 1,
    my_chat_member: {
      chat: { id: LEARNER.id, type: 'private' },
      from: LEARNER,
      date: 0,
      old_chat_member: { status: 'member' },
      new_chat_member: { status },
    },
  });
  await b.send(ev('kicked'));
  assert.equal((await getUser(b.db, LEARNER.id)).blocked, 1);
  await b.send(ev('member'));
  assert.equal((await getUser(b.db, LEARNER.id)).blocked, 0);
});

test('broadcast: ask, preview, confirm, send in batches, report', async () => {
  const b = await configured();
  await learners(b, 50, { remind: null });
  await b.send(message(OWNER, '/broadcast'));
  assert.match(b.tg.last().params.text, /all <b>51<\/b> users/);

  await b.send(message(OWNER, 'New lesson tonight at 8!'));
  const preview = b.tg.last('copyMessage');
  assert.equal(preview.params.chat_id, OWNER.id);
  const confirm = b.tg.last();
  assert.match(confirm.params.text, /Send this to <b>51<\/b> users/);
  const sendBtn = buttons(confirm).find((x) => x.callback_data.startsWith('bc:send:'));
  assert.ok(sendBtn);

  // A learner can't press it.
  b.tg.reset();
  await b.send(callback(LEARNER, sendBtn.callback_data));
  assert.equal(b.tg.sent('copyMessage').length, 0);

  await b.send(callback(OWNER, sendBtn.callback_data));
  b.tg.reset();
  let r = await runCron(b.ctx());
  assert.equal(r.broadcast.sent, 40);
  assert.equal(r.broadcast.finished, false);
  r = await runCron(b.ctx());
  // 52: the learner who pressed the button became a user too.
  assert.equal(r.broadcast.sent, 12);
  assert.equal(r.broadcast.finished, true);
  assert.equal(new Set(b.tg.sent('copyMessage').map((c) => c.params.chat_id)).size, 52);
  assert.match(b.tg.last().params.text, /Broadcast finished: sent to 52 users/);
  assert.equal((await runCron(b.ctx())).broadcast, null);
});

test('broadcast can be cancelled before sending and stopped while sending', async () => {
  const b = await configured();
  await learners(b, 100, { remind: null });
  await b.send(message(OWNER, '/broadcast'));
  await b.send(message(OWNER, 'hello'));
  const cancelBtn = buttons(b.tg.last()).find((x) => x.callback_data.startsWith('bc:cancel:'));
  await b.send(callback(OWNER, cancelBtn.callback_data));
  assert.equal((await runCron(b.ctx())).broadcast, null);

  await b.send(message(OWNER, '/broadcast'));
  await b.send(message(OWNER, 'hello again'));
  const sendBtn = buttons(b.tg.last()).find((x) => x.callback_data.startsWith('bc:send:'));
  await b.send(callback(OWNER, sendBtn.callback_data));
  await runCron(b.ctx());
  const stopData = sendBtn.callback_data.replace('send', 'stop');
  await b.send(callback(OWNER, stopData));
  assert.equal((await runCron(b.ctx())).broadcast, null);
});

test('/cancel leaves broadcast mode', async () => {
  const b = await configured();
  await b.send(message(OWNER, '/broadcast'));
  await b.send(message(OWNER, '/cancel'));
  await b.send(message(OWNER, 'just chatting'));
  assert.match(b.tg.last().params.text, /Send \/start/);
});

test('/stats counts users and start-link sources', async () => {
  const b = await configured();
  await b.send(message(LEARNER, '/start ad_jasurbek'));
  await b.send(message(LEARNER, '/start other')); // first source wins
  await b.send(message(user(300), '/start ad_jasurbek'));
  await b.send(message(OWNER, '/stats'));
  const text = b.tg.last().params.text;
  assert.match(text, /Users: <b>3<\/b>/);
  assert.match(text, /ad_jasurbek: 2/);
  assert.doesNotMatch(text, /other/);
});

test('/settings shows the channel setup', async () => {
  const b = await configured();
  await b.send(message(OWNER, '/settings'));
  const text = b.tg.last().params.text;
  assert.match(text, /Must join for access: <b>Dilmurod's IELTS<\/b>/);
  assert.match(text, /Auto-approve join requests: <b>Dilmurod's IELTS<\/b>/);
  await b.send(callback(OWNER, 'ch:req:off'));
  assert.equal(await getSetting(b.db, 'required_chat'), null);
});

test('channels the bot is not an admin in cannot be chosen', async () => {
  const b = await configured();
  await b.send(callback(OWNER, 'ch:req:-100999'));
  assert.match(b.tg.last('answerCallbackQuery').params.text, /not an admin/);
});

test('deleting your data removes the user', async () => {
  const b = setup();
  await b.send(message(LEARNER, '/start'));
  await b.send(message(LEARNER, '/privacy'));
  await b.send(callback(LEARNER, 'forget:ask'));
  await b.send(callback(LEARNER, 'forget:yes'));
  assert.equal(await getUser(b.db, LEARNER.id), null);
});

test('group messages and unknown text are handled safely', async () => {
  const b = setup();
  await b.send({ update_id: 1, message: { message_id: 1, from: LEARNER, chat: { id: -5, type: 'group' }, text: '/start' } });
  assert.equal(b.tg.calls.length, 0);
  await b.send(message(LEARNER, 'hello'));
  assert.match(b.tg.last().params.text, /Send \/start/);
  await b.send(message(LEARNER, '/nonsense'));
  assert.match(b.tg.last().params.text, /Send \/start/);
});

test('the webhook rejects requests without the secret and accepts real ones', async () => {
  const b = setup();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = b.tg.fetchImpl;
  try {
    const body = JSON.stringify(message(LEARNER, '/start'));
    const bad = await worker.fetch(new Request('https://x/webhook', { method: 'POST', body }), b.env);
    assert.equal(bad.status, 403);
    const secret = await webhookSecret(b.env.BOT_TOKEN);
    const good = await worker.fetch(
      new Request('https://x/webhook', {
        method: 'POST',
        body,
        headers: { 'X-Telegram-Bot-Api-Secret-Token': secret },
      }),
      b.env,
    );
    assert.equal(good.status, 200);
    assert.match(b.tg.last().params.text, /You're all set/);
    const home = await worker.fetch(new Request('https://x/'), b.env);
    assert.equal(home.status, 200);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('the webhook secret matches what the deploy script computes', async () => {
  const { execFileSync } = await import('node:child_process');
  const fromShell = execFileSync('bash', ['-c', 'printf %s "webhook:$T" | sha256sum | cut -c1-48'], {
    env: { ...process.env, T: '123:TEST' },
  })
    .toString()
    .trim();
  assert.equal(await webhookSecret('123:TEST'), fromShell);
});

test('settings survive across contexts', async () => {
  const b = setup();
  await setSetting(b.db, 'x', 'y');
  assert.equal(await getSetting(b.db, 'x'), 'y');
});
