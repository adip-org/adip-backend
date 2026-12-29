import {
  FcmPushSender,
  serviceAccountFromEnv,
  type FcmMessaging,
} from './fcm-push-sender';

const message = {
  title: 'Expert replied',
  body: 'Your crop report has a reply.',
  data: { caseId: 'c1', notificationId: 'n1' },
};

function messaging(
  responses: { success: boolean; error?: { code: string } }[],
) {
  const sendEachForMulticast = jest.fn(() =>
    Promise.resolve({
      responses,
      successCount: responses.filter((r) => r.success).length,
      failureCount: responses.filter((r) => !r.success).length,
    }),
  );
  return {
    sendEachForMulticast,
    client: { sendEachForMulticast } as unknown as FcmMessaging,
  };
}

describe('FcmPushSender', () => {
  it('sends the generic notification on the expert_replies channel', async () => {
    const m = messaging([{ success: true }]);
    await new FcmPushSender(m.client).send(['t1'], message);
    expect(m.sendEachForMulticast).toHaveBeenCalledWith({
      tokens: ['t1'],
      notification: { title: message.title, body: message.body },
      data: { caseId: 'c1', notificationId: 'n1' },
      android: {
        priority: 'high',
        notification: { channelId: 'expert_replies' },
      },
    });
  });

  it('reports unregistered and invalid tokens, not other failures', async () => {
    const m = messaging([
      { success: true },
      {
        success: false,
        error: { code: 'messaging/registration-token-not-registered' },
      },
      {
        success: false,
        error: { code: 'messaging/invalid-registration-token' },
      },
      { success: false, error: { code: 'messaging/internal-error' } },
    ]);
    const result = await new FcmPushSender(m.client).send(
      ['ok', 'gone', 'bad', 'flaky'],
      message,
    );
    expect(result.invalidTokens).toEqual(['gone', 'bad']);
  });

  it('splits more than 500 tokens into batches', async () => {
    const m = messaging([]);
    const tokens = Array.from({ length: 501 }, (_, i) => `t${i}`);
    await new FcmPushSender(m.client).send(tokens, message);
    expect(m.sendEachForMulticast).toHaveBeenCalledTimes(2);
  });
});

describe('serviceAccountFromEnv', () => {
  it('is null when nothing is configured (no-op push)', () => {
    expect(serviceAccountFromEnv(() => undefined)).toBeNull();
  });

  it('prefers inline JSON', () => {
    const env: Record<string, string> = {
      FCM_SERVICE_ACCOUNT_JSON: ' {"project_id":"p"} ',
      FCM_SERVICE_ACCOUNT_FILE: '/nope.json',
    };
    expect(serviceAccountFromEnv((k) => env[k])).toBe('{"project_id":"p"}');
  });
});
