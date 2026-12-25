// Cloudflare Worker entry point: Telegram webhook + a cron job every minute.
import { handleUpdate } from './bot.js';
import { makeContext } from './context.js';
import { sendReminders } from './features/reminders.js';
import { processBroadcast } from './features/admin.js';
import { webhookSecret } from './util.js';

export async function runCron(c) {
  const budget = { left: c.config.cronCallBudget };
  const reminders = await sendReminders(c, budget);
  const broadcast = await processBroadcast(c, budget);
  return { reminders, broadcast, callsLeft: budget.left };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/webhook') {
      if (!env.BOT_TOKEN) return new Response('not configured', { status: 503 });
      const expected = await webhookSecret(env.BOT_TOKEN);
      if (request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== expected) {
        return new Response('forbidden', { status: 403 });
      }
      let update;
      try {
        update = await request.json();
      } catch {
        return new Response('bad request', { status: 400 });
      }
      try {
        await handleUpdate(update, makeContext(env));
      } catch (err) {
        // Always answer 200, or Telegram keeps re-sending the same update.
        console.error('update failed', err?.stack || err);
      }
      return new Response('ok');
    }

    if (url.pathname === '/') return new Response('The vocabulary trainer bot is running.');
    return new Response('not found', { status: 404 });
  },

  async scheduled(event, env, ctx) {
    if (!env.BOT_TOKEN) return;
    ctx.waitUntil(
      runCron(makeContext(env)).catch((err) => console.error('cron failed', err?.stack || err)),
    );
  },
};
