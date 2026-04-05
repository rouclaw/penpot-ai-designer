import { sendToPenpot } from '../ui';

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

describe('postMessage 往返', () => {
  test('按 uuid 匹配响应并 resolve', async () => {
    const spy = jest.spyOn(window.parent, 'postMessage').mockImplementation(() => undefined);

    const p = sendToPenpot<{ ok: true }, { a: number }>('ping', { a: 1 });

    expect(spy).toHaveBeenCalledTimes(1);
    const sent = spy.mock.calls[0]?.[0] as unknown;
    expect(isObject(sent)).toBe(true);
    const sentObj = sent as Record<string, unknown>;
    expect(typeof sentObj.uuid).toBe('string');

    const uuid = String(sentObj.uuid);

    window.dispatchEvent(
      new MessageEvent('message', {
        data: { uuid, success: true, data: { ok: true } },
      }),
    );

    await expect(p).resolves.toEqual({ ok: true });
    spy.mockRestore();
  });

  test('超时会 reject', async () => {
    jest.useFakeTimers();
    const spy = jest.spyOn(window.parent, 'postMessage').mockImplementation(() => undefined);
    const p = sendToPenpot<{ ok: true }, { a: number }>('ping', { a: 1 });
    await Promise.resolve();
    jest.advanceTimersByTime(10_000);
    await expect(p).rejects.toThrow('通信超时');
    spy.mockRestore();
    jest.useRealTimers();
  });
});
