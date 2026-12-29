import { InMemoryDeviceTokensRepository } from './device-tokens.repository';
import {
  PUSH_BODY,
  PUSH_TITLE,
  PushDispatcher,
  SMS_REPLY_TEXT,
} from './push-dispatcher';
import { SmsContactAdapter } from '../sms/sms-contact.adapter';
import { NoopSmsSender, SmsError, SmsSender } from '../sms/sms-sender';
import { NoopPushSender, PushSender, type PushMessage } from './push-sender';

const FARMER = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const CASE = '20000000-0000-4000-8000-000000000001';
const NOTE = '40000000-0000-4000-8000-000000000001';

class RecordingSender extends PushSender {
  readonly enabled = true;
  calls: { tokens: string[]; message: PushMessage }[] = [];
  invalid: string[] = [];
  fail: Error | null = null;

  send(tokens: string[], message: PushMessage) {
    this.calls.push({ tokens, message });
    if (this.fail) return Promise.reject(this.fail);
    return Promise.resolve({ invalidTokens: this.invalid });
  }
}

class RecordingSms extends SmsSender {
  readonly enabled = true;
  sent: { phone: string; text: string }[] = [];
  fail = false;
  send(phone: string, text: string) {
    if (this.fail) return Promise.reject(new SmsError('rejected'));
    this.sent.push({ phone, text });
    return Promise.resolve();
  }
}

class Contacts extends SmsContactAdapter {
  phones: Record<string, string> = { [FARMER]: '+251900000001' };
  phoneFor(id: string) {
    return Promise.resolve(this.phones[id] ?? null);
  }
}

describe('PushDispatcher', () => {
  let repo: InMemoryDeviceTokensRepository;
  let sender: RecordingSender;
  let dispatcher: PushDispatcher;
  let sms: RecordingSms;
  let contacts: Contacts;

  beforeEach(async () => {
    repo = new InMemoryDeviceTokensRepository();
    sender = new RecordingSender();
    sms = new RecordingSms();
    contacts = new Contacts();
    dispatcher = new PushDispatcher(repo, sender, sms, contacts);
    await repo.upsert('a', FARMER, 'tok-1', 'android');
    await repo.upsert('b', FARMER, 'tok-2', 'android');
    await repo.upsert('c', OTHER, 'tok-other', 'android');
  });

  it("sends generic text and ids only to the recipient's devices", async () => {
    await dispatcher.notifyReply(FARMER, CASE, NOTE);

    expect(sender.calls).toHaveLength(1);
    expect([...sender.calls[0].tokens].sort()).toEqual(['tok-1', 'tok-2']);
    expect(sender.calls[0].message).toEqual({
      title: PUSH_TITLE,
      body: PUSH_BODY,
      data: { caseId: CASE, notificationId: NOTE },
    });
  });

  it('removes tokens the provider reports as unregistered', async () => {
    sender.invalid = ['tok-2'];
    await dispatcher.notifyReply(FARMER, CASE, NOTE);
    expect(await repo.tokensForUser(FARMER)).toEqual(['tok-1']);
    expect(await repo.tokensForUser(OTHER)).toEqual(['tok-other']);
  });

  it('does not text a farmer whose device took the push', async () => {
    await dispatcher.notifyReply(FARMER, CASE, NOTE);
    expect(sms.sent).toEqual([]);
  });

  it('texts the farmer once when they have no device', async () => {
    await repo.removeTokens(['tok-1', 'tok-2']);
    await dispatcher.notifyReply(FARMER, CASE, NOTE);
    expect(sender.calls).toHaveLength(0);
    expect(sms.sent).toEqual([
      { phone: '+251900000001', text: SMS_REPLY_TEXT },
    ]);
  });

  it('texts when every device token turned out to be dead', async () => {
    sender.invalid = ['tok-1', 'tok-2'];
    await dispatcher.notifyReply(FARMER, CASE, NOTE);
    expect(sms.sent).toHaveLength(1);
  });

  it('texts when push is not configured', async () => {
    await new PushDispatcher(
      repo,
      new NoopPushSender(),
      sms,
      contacts,
    ).notifyReply(FARMER, CASE, NOTE);
    expect(sms.sent).toHaveLength(1);
  });

  it('skips SMS for an unknown or inactive farmer and swallows SMS errors', async () => {
    await repo.removeTokens(['tok-1', 'tok-2']);
    contacts.phones = {};
    await dispatcher.notifyReply(FARMER, CASE, NOTE);
    expect(sms.sent).toEqual([]);

    contacts.phones = { [FARMER]: '+251900000001' };
    sms.fail = true;
    await expect(
      dispatcher.notifyReply(FARMER, CASE, NOTE),
    ).resolves.toBeUndefined();
  });

  it('the SMS text carries no case details', () => {
    expect(SMS_REPLY_TEXT).not.toMatch(/[0-9a-f]{8}-/i);
  });

  it('skips the provider when the user has no devices', async () => {
    await dispatcher.notifyReply(
      '00000000-0000-4000-8000-000000000009',
      CASE,
      NOTE,
    );
    expect(sender.calls).toHaveLength(0);
  });

  it('never throws when the provider fails', async () => {
    sender.fail = Object.assign(new Error('boom'), { code: 'app/network' });
    await expect(
      dispatcher.notifyReply(FARMER, CASE, NOTE),
    ).resolves.toBeUndefined();
    expect(await repo.tokensForUser(FARMER)).toHaveLength(2);
  });

  it('does nothing with the no-op sender', async () => {
    const spy = jest.spyOn(repo, 'tokensForUser');
    await new PushDispatcher(
      repo,
      new NoopPushSender(),
      new NoopSmsSender(),
      contacts,
    ).notifyReply(FARMER, CASE, NOTE);
    expect(spy).not.toHaveBeenCalled();
  });
});
