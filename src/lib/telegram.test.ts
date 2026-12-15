import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The alert path is the difference between a merchant hearing an order and a
 * quiet shift. These tests pin the retry policy (a 429 waits `retry_after`,
 * capped; a network blip retries once), the recipient filter (per-staff
 * `notify_telegram`, group/legacy links always on) and the dead-chat cleanup.
 */

process.env.TELEGRAM_BOT_TOKEN = 'test-token';

const captureMessage = vi.fn();
vi.mock('@sentry/nextjs', () => ({ captureMessage }));

const links: Array<{ chat_id: string; user_id: string | null }> = [];
const staff: Array<{ user_id: string; notify_telegram: boolean }> = [];
const deletedChatIds: string[] = [];

function queryResult(result: unknown) {
  const q: Record<string, unknown> = {};
  q.select = () => q;
  q.delete = () => q;
  q.eq = () => q;
  q.in = (_col: string, ids: string[]) => {
    deletedChatIds.push(...ids);
    return Promise.resolve({ error: null });
  };
  q.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return q;
}

vi.mock('./supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) =>
      table === 'telegram_links'
        ? queryResult({ data: [...links] })
        : queryResult({ data: [...staff] }),
  }),
}));

const { sendTelegramAlert, sendTelegramNotice, replyToChat } = await import('./telegram');

function okResponse(extra: Record<string, unknown> = {}) {
  return { ok: true, status: 200, json: async () => ({ ok: true, ...extra }) } as unknown as Response;
}

function failResponse(status: number, body: Record<string, unknown>) {
  return { ok: false, status, json: async () => ({ ok: false, ...body }) } as unknown as Response;
}

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

beforeEach(() => {
  fetchMock.mockReset();
  captureMessage.mockClear();
  links.length = 0;
  staff.length = 0;
  deletedChatIds.length = 0;
});

describe('recipients', () => {
  it('sends to group chats and to staff whose notify_telegram is not false', async () => {
    links.push({ chat_id: 'group', user_id: null });
    links.push({ chat_id: 'u1', user_id: 'user-1' });
    links.push({ chat_id: 'u2', user_id: 'user-2' });
    links.push({ chat_id: 'u3', user_id: 'user-3' }); // no staff row (ex-staff)
    staff.push({ user_id: 'user-1', notify_telegram: true });
    staff.push({ user_id: 'user-2', notify_telegram: false });
    fetchMock.mockResolvedValue(okResponse());

    const res = await sendTelegramAlert('proj-1', { orderNumber: 7, totalText: '1.750 BHD' });

    expect(res).toEqual({ sent: 2, failed: 0 });
    const chats = fetchMock.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string).chat_id);
    expect(chats).toEqual(['group', 'u1']);
  });

  it('does nothing when no chats are linked', async () => {
    const res = await sendTelegramNotice('proj-1', 'hi');
    expect(res).toEqual({ sent: 0, failed: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('retry policy', () => {
  beforeEach(() => {
    links.push({ chat_id: 'group', user_id: null });
  });

  it('retries once after a 429, waiting what Telegram asked', async () => {
    fetchMock
      .mockResolvedValueOnce(failResponse(429, { error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 0.01 } }))
      .mockResolvedValueOnce(okResponse());

    const res = await sendTelegramAlert('proj-1', { orderNumber: 1, totalText: '1.000 BHD' });

    expect(res).toEqual({ sent: 1, failed: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(captureMessage).not.toHaveBeenCalled();
  });

  it('gives up after one 429 retry and reports the failure', async () => {
    fetchMock.mockResolvedValue(failResponse(429, { error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 0.01 } }));

    const res = await sendTelegramAlert('proj-1', { orderNumber: 1, totalText: '1.000 BHD' });

    expect(res).toEqual({ sent: 0, failed: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(captureMessage).toHaveBeenCalledTimes(1);
  });

  it('retries once on a network error', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ECONNRESET')).mockResolvedValueOnce(okResponse());

    const res = await sendTelegramAlert('proj-1', { orderNumber: 1, totalText: '1.000 BHD' });

    expect(res).toEqual({ sent: 1, failed: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reports a total loss as an error after two network failures', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNRESET'));

    const res = await sendTelegramAlert('proj-1', { orderNumber: 1, totalText: '1.000 BHD' });

    expect(res).toEqual({ sent: 0, failed: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(captureMessage).toHaveBeenCalledWith(expect.stringContaining('1/1 alert deliveries failed'), 'error');
  });
});

describe('dead chats', () => {
  it('drops a chat the bot was blocked from (403)', async () => {
    links.push({ chat_id: 'dead', user_id: null });
    links.push({ chat_id: 'alive', user_id: null });
    fetchMock
      .mockResolvedValueOnce(failResponse(403, { error_code: 403, description: 'Forbidden: bot was blocked by the user' }))
      .mockResolvedValueOnce(okResponse());

    const res = await sendTelegramAlert('proj-1', { orderNumber: 1, totalText: '1.000 BHD' });

    expect(res).toEqual({ sent: 1, failed: 1 });
    expect(deletedChatIds).toEqual(['dead']);
    expect(captureMessage).toHaveBeenCalledWith(expect.stringContaining('1/2 alert deliveries failed'), 'warning');
  });

  it('does not drop a chat on a temporary 429', async () => {
    links.push({ chat_id: 'busy', user_id: null });
    fetchMock.mockResolvedValue(failResponse(429, { error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 0.01 } }));

    await sendTelegramAlert('proj-1', { orderNumber: 1, totalText: '1.000 BHD' });

    expect(deletedChatIds).toEqual([]);
  });
});

describe('replyToChat', () => {
  it('posts the message and returns the result', async () => {
    fetchMock.mockResolvedValue(okResponse({ result: { message_id: 5 } }));
    const res = await replyToChat('group', 'تم الربط');
    expect(res).toEqual({ ok: true, result: { message_id: 5 } });
    expect(fetchMock.mock.calls[0][0]).toContain('/sendMessage');
  });

  it('returns null when fetch throws', async () => {
    fetchMock.mockRejectedValue(new Error('down'));
    const res = await replyToChat('group', 'x');
    expect(res).toBeNull();
  });
});
