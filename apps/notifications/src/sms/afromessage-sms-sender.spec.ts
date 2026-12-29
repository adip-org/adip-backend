import {
  AfroMessageSmsSender,
  afroMessageSettingsFromEnv,
} from './afromessage-sms-sender';
import { SmsError } from './sms-sender';

function fakeFetch(status: number, body: unknown) {
  const fn = jest.fn((url: string, init?: RequestInit) => {
    void url;
    void init;
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  });
  return { fn, typed: fn as unknown as typeof fetch };
}

describe('AfroMessageSmsSender', () => {
  it('POSTs to /send with the Bearer key and the message', async () => {
    const f = fakeFetch(200, { acknowledge: 'success', response: {} });
    await new AfroMessageSmsSender(
      { apiKey: 'k-123', identifierId: 'id-1', senderName: 'FarmWise' },
      f.typed,
    ).send('+251900000001', 'hello');

    const [url, init] = f.fn.mock.calls[0];
    expect(url).toBe('https://api.afromessage.com/api/send');
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      'Bearer k-123',
    );
    expect(JSON.parse(init?.body as string)).toEqual({
      to: '+251900000001',
      message: 'hello',
      from: 'id-1',
      sender: 'FarmWise',
    });
  });

  it('leaves out from/sender when not configured', async () => {
    const f = fakeFetch(200, { acknowledge: 'success' });
    await new AfroMessageSmsSender(
      { apiKey: 'k', baseUrl: 'http://sms.test/api/' },
      f.typed,
    ).send('+251900000001', 'x');
    expect(f.fn.mock.calls[0][0]).toBe('http://sms.test/api/send');
    expect(JSON.parse(f.fn.mock.calls[0][1]?.body as string)).toEqual({
      to: '+251900000001',
      message: 'x',
    });
  });

  it.each([
    [200, { acknowledge: 'error', response: { errors: ['x'] } }, 'rejected'],
    [401, {}, 'unauthorized_or_no_balance'],
    [500, {}, 'http_500'],
  ])('status %s → SmsError(%s)', async (status, body, code) => {
    const f = fakeFetch(status, body);
    await expect(
      new AfroMessageSmsSender({ apiKey: 'k' }, f.typed).send('+2519', 'x'),
    ).rejects.toEqual(new SmsError(code));
  });

  it('a network failure is SmsError(network) without the key', async () => {
    const failing = (() =>
      Promise.reject(new Error('ECONNRESET k'))) as unknown as typeof fetch;
    const err = await new AfroMessageSmsSender({ apiKey: 'k' }, failing)
      .send('+2519', 'x')
      .catch((e: unknown) => e);
    expect(err).toEqual(new SmsError('network'));
  });
});

describe('afroMessageSettingsFromEnv', () => {
  it('is null without an API key (SMS off)', () => {
    expect(afroMessageSettingsFromEnv(() => undefined)).toBeNull();
    expect(afroMessageSettingsFromEnv(() => '  ')).toBeNull();
  });

  it('reads the key and optional ids', () => {
    const env: Record<string, string> = {
      AFROMESSAGE_API_KEY: ' key ',
      AFROMESSAGE_IDENTIFIER_ID: 'id',
    };
    expect(afroMessageSettingsFromEnv((k) => env[k])).toEqual({
      apiKey: 'key',
      identifierId: 'id',
      senderName: undefined,
      baseUrl: undefined,
    });
  });
});
