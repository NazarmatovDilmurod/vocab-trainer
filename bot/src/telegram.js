// Small Telegram Bot API client. Every call counts toward the per-run budget
// that cron jobs use to stay inside Cloudflare's free-plan subrequest limit.

export class TelegramError extends Error {
  constructor(method, status, data = {}) {
    super(`${method} failed: ${data.description || `HTTP ${status}`}`);
    this.method = method;
    this.code = data.error_code || status;
    this.description = data.description || '';
    this.retryAfter = data.parameters?.retry_after ?? null;
  }
}

/** The user blocked the bot or deleted their account: stop messaging them. */
export function isGoneError(err) {
  if (!(err instanceof TelegramError)) return false;
  if (err.code === 403) return true;
  return err.code === 400 && /chat not found|user is deactivated/i.test(err.description);
}

export function isRateLimit(err) {
  return err instanceof TelegramError && err.code === 429;
}

export function createTelegram(token, fetchImpl = globalThis.fetch) {
  let calls = 0;

  async function call(method, params = {}) {
    calls += 1;
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params),
    });
    let data;
    try {
      data = await res.json();
    } catch {
      data = { ok: false, description: `HTTP ${res.status}` };
    }
    if (!data.ok) throw new TelegramError(method, res.status, data);
    return data.result;
  }

  return {
    call,
    get calls() {
      return calls;
    },
    sendMessage(chatId, text, extra = {}) {
      return call('sendMessage', {
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        ...extra,
      });
    },
    editMessage(chatId, messageId, text, extra = {}) {
      return call('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        ...extra,
      });
    },
    answerCallback(id, text = '', showAlert = false) {
      return call('answerCallbackQuery', { callback_query_id: id, text, show_alert: showAlert });
    },
  };
}
