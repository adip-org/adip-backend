import { DependencyUnavailableError } from '@app/common';
import { OutboxDispatcher } from './outbox.dispatcher';
import type { OutboxRow } from './outbox.repository';

const event: OutboxRow = {
  eventId: '10000000-0000-4000-8000-000000000001',
  caseId: '20000000-0000-4000-8000-000000000001',
  replyId: '30000000-0000-4000-8000-000000000001',
  recipientId: '00000000-0000-4000-8000-000000000001',
  occurredAt: '2026-12-13T12:00:00.000Z',
  cropDeliveredAt: null,
  notificationDeliveredAt: null,
};

function makeDispatcher(row: OutboxRow = event) {
  const repo = {
    claimDue: jest.fn().mockResolvedValue([row]),
    findByReplyId: jest.fn().mockResolvedValue(row),
    claimByReplyId: jest.fn().mockResolvedValue(row),
    markCropDelivered: jest.fn().mockResolvedValue(undefined),
    markNotificationDelivered: jest.fn().mockResolvedValue(undefined),
    markFailed: jest.fn().mockResolvedValue(undefined),
  };
  const crop = { deliver: jest.fn().mockResolvedValue(undefined) };
  const notifications = { deliver: jest.fn().mockResolvedValue(undefined) };
  const dispatcher = new OutboxDispatcher(repo as never, crop, notifications);
  return { dispatcher, repo, crop, notifications };
}

describe('OutboxDispatcher', () => {
  it('delivers the same event to crop reporting before notifications', async () => {
    const { dispatcher, crop, notifications, repo } = makeDispatcher();

    await dispatcher.deliverDue();

    expect(crop.deliver).toHaveBeenCalledWith({
      eventId: event.eventId,
      caseId: event.caseId,
      replyId: event.replyId,
      recipientId: event.recipientId,
      occurredAt: event.occurredAt,
    });
    expect(notifications.deliver).toHaveBeenCalledWith({
      eventId: event.eventId,
      caseId: event.caseId,
      replyId: event.replyId,
      recipientId: event.recipientId,
      occurredAt: event.occurredAt,
    });
    expect(crop.deliver.mock.invocationCallOrder[0]).toBeLessThan(
      notifications.deliver.mock.invocationCallOrder[0],
    );
    expect(repo.markCropDelivered).toHaveBeenCalledWith(event.eventId);
    expect(repo.markNotificationDelivered).toHaveBeenCalledWith(event.eventId);
  });

  it('does not call notifications when crop reporting is down', async () => {
    const { dispatcher, crop, notifications, repo } = makeDispatcher();
    crop.deliver.mockRejectedValue(new DependencyUnavailableError());

    await dispatcher.deliverDue();

    expect(notifications.deliver).not.toHaveBeenCalled();
    expect(repo.markCropDelivered).not.toHaveBeenCalled();
    expect(repo.markFailed).toHaveBeenCalledWith(
      event.eventId,
      'CROP_UNAVAILABLE',
    );
  });

  it('retries only the notification after crop reporting already accepted the event', async () => {
    const pendingNotification: OutboxRow = {
      ...event,
      cropDeliveredAt: '2026-12-13T12:00:01.000Z',
    };
    const { dispatcher, crop, notifications, repo } =
      makeDispatcher(pendingNotification);
    notifications.deliver.mockRejectedValueOnce(
      new DependencyUnavailableError(),
    );

    await dispatcher.deliverDue();

    expect(crop.deliver).not.toHaveBeenCalled();
    expect(repo.markFailed).toHaveBeenCalledWith(
      event.eventId,
      'NOTIFICATION_UNAVAILABLE',
    );

    notifications.deliver.mockResolvedValueOnce(undefined);
    repo.claimDue.mockResolvedValueOnce([pendingNotification]);
    await dispatcher.deliverDue();

    expect(crop.deliver).not.toHaveBeenCalled();
    expect(notifications.deliver).toHaveBeenCalledTimes(2);
    expect(notifications.deliver).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ eventId: event.eventId }),
    );
    expect(repo.markNotificationDelivered).toHaveBeenCalledWith(event.eventId);
  });

  it('reuses the same event id when a reply is replayed', async () => {
    const { dispatcher, repo, crop } = makeDispatcher();

    await dispatcher.deliverReply(event.replyId);

    expect(repo.claimByReplyId).toHaveBeenCalledWith(event.replyId);
    expect(crop.deliver).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: event.eventId }),
    );
  });
});
