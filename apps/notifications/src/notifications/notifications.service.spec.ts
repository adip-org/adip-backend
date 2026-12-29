import { ConflictError, NotFoundError } from '@app/common';
import { NotificationRecord } from './domain/notification';
import {
  CreateNotificationResult,
  NotificationsRepository,
} from './notifications.repository';
import { NotificationsService } from './notifications.service';
import { PushDispatcher } from '../push/push-dispatcher';

/** Records push calls; the real dispatcher is covered in push-dispatcher.spec. */
const notifyReply = jest.fn(() => Promise.resolve());
const push = { notifyReply } as unknown as PushDispatcher;
beforeEach(() => notifyReply.mockClear());

const FIXED_NOW = new Date('2026-03-01T10:00:00.000Z');

const baseEvent = {
  eventId: '10000000-0000-4000-8000-000000000001',
  caseId: '20000000-0000-4000-8000-000000000001',
  replyId: '30000000-0000-4000-8000-000000000001',
  recipientId: '00000000-0000-4000-8000-000000000001',
  occurredAt: '2026-03-01T09:00:00.000Z',
};

const existingRecord = (
  overrides: Partial<NotificationRecord> = {},
): NotificationRecord => ({
  id: '40000000-0000-4000-8000-000000000001',
  eventId: baseEvent.eventId,
  caseId: baseEvent.caseId,
  replyId: baseEvent.replyId,
  recipientId: baseEvent.recipientId,
  message: 'Your crop report has received a reply.',
  readAt: null,
  occurredAt: new Date(baseEvent.occurredAt),
  createdAt: new Date('2026-03-01T09:00:01.000Z'),
  ...overrides,
});

const makeRepo = () => {
  const createIfAbsent = jest.fn<
    Promise<CreateNotificationResult>,
    [NotificationRecord]
  >();
  const listByRecipient = jest.fn<
    ReturnType<NotificationsRepository['listByRecipient']>,
    Parameters<NotificationsRepository['listByRecipient']>
  >();
  const findByIdForRecipient = jest.fn<
    ReturnType<NotificationsRepository['findByIdForRecipient']>,
    Parameters<NotificationsRepository['findByIdForRecipient']>
  >();
  const markAsRead = jest.fn<
    ReturnType<NotificationsRepository['markAsRead']>,
    Parameters<NotificationsRepository['markAsRead']>
  >();
  const repo = {
    createIfAbsent,
    listByRecipient,
    findByIdForRecipient,
    markAsRead,
  } as unknown as NotificationsRepository;
  return { repo, createIfAbsent, listByRecipient, markAsRead };
};

describe('NotificationsService', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(FIXED_NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('processWorkerReplied', () => {
    it('creates a notification for a new event', async () => {
      const { repo, createIfAbsent } = makeRepo();
      createIfAbsent.mockImplementation((notification) =>
        Promise.resolve({ status: 'created', notification }),
      );
      const service = new NotificationsService(repo, push);

      const result = await service.processWorkerReplied(baseEvent);

      expect(createIfAbsent).toHaveBeenCalledTimes(1);
      const createdArg = createIfAbsent.mock.calls[0]?.[0];
      expect(createdArg?.id).toEqual(expect.any(String));
      expect(result).toEqual({
        id: createdArg?.id,
        caseId: baseEvent.caseId,
        message: 'Your crop report has received a reply.',
        readAt: null,
        createdAt: FIXED_NOW.toISOString(),
      });
    });

    it('pushes once after the new notification is stored', async () => {
      const { repo, createIfAbsent } = makeRepo();
      const order: string[] = [];
      createIfAbsent.mockImplementation((notification) => {
        order.push('stored');
        return Promise.resolve({ status: 'created', notification });
      });
      notifyReply.mockImplementationOnce(() => {
        order.push('pushed');
        return Promise.resolve();
      });
      const service = new NotificationsService(repo, push);

      const result = await service.processWorkerReplied(baseEvent);

      expect(order).toEqual(['stored', 'pushed']);
      expect(notifyReply).toHaveBeenCalledWith(
        baseEvent.recipientId,
        baseEvent.caseId,
        result.id,
      );
    });

    it('does not push again for a retried (duplicate) event', async () => {
      const { repo, createIfAbsent } = makeRepo();
      createIfAbsent.mockResolvedValue({
        status: 'duplicate',
        notification: existingRecord(),
      });
      const service = new NotificationsService(repo, push);

      await service.processWorkerReplied(baseEvent);

      expect(notifyReply).not.toHaveBeenCalled();
    });

    it('passes expected notification data to repository', async () => {
      const { repo, createIfAbsent } = makeRepo();
      createIfAbsent.mockImplementation((notification) =>
        Promise.resolve({ status: 'created', notification }),
      );
      const service = new NotificationsService(repo, push);

      await service.processWorkerReplied(baseEvent);

      const arg = createIfAbsent.mock.calls[0]?.[0];
      expect(arg).toMatchObject({
        eventId: baseEvent.eventId,
        caseId: baseEvent.caseId,
        replyId: baseEvent.replyId,
        recipientId: baseEvent.recipientId,
        message: 'Your crop report has received a reply.',
        readAt: null,
        occurredAt: new Date(baseEvent.occurredAt),
        createdAt: FIXED_NOW,
      });
      expect(arg?.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
    });

    it('returns existing notification for identical event replay', async () => {
      const { repo, createIfAbsent } = makeRepo();
      const existing = existingRecord();
      createIfAbsent.mockResolvedValue({
        status: 'duplicate',
        notification: existing,
      });
      const service = new NotificationsService(repo, push);

      const result = await service.processWorkerReplied(baseEvent);

      expect(result).toEqual({
        id: existing.id,
        caseId: existing.caseId,
        message: existing.message,
        readAt: null,
        createdAt: existing.createdAt.toISOString(),
      });
    });

    it('does not create a second notification for identical replay', async () => {
      const { repo, createIfAbsent } = makeRepo();
      createIfAbsent.mockResolvedValue({
        status: 'duplicate',
        notification: existingRecord(),
      });
      const service = new NotificationsService(repo, push);

      await service.processWorkerReplied(baseEvent);

      expect(createIfAbsent).toHaveBeenCalledTimes(1);
      expect(createIfAbsent).toHaveBeenCalledWith(
        expect.objectContaining({ eventId: baseEvent.eventId }),
      );
    });

    it('throws ConflictError when same eventId has a different caseId', async () => {
      const { repo, createIfAbsent } = makeRepo();
      createIfAbsent.mockResolvedValue({
        status: 'duplicate',
        notification: existingRecord(),
      });
      const service = new NotificationsService(repo, push);

      await expect(
        service.processWorkerReplied({
          ...baseEvent,
          caseId: '20000000-0000-4000-8000-000000000099',
        }),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('throws ConflictError when same eventId has a different replyId', async () => {
      const { repo, createIfAbsent } = makeRepo();
      createIfAbsent.mockResolvedValue({
        status: 'duplicate',
        notification: existingRecord(),
      });
      const service = new NotificationsService(repo, push);

      await expect(
        service.processWorkerReplied({
          ...baseEvent,
          replyId: '30000000-0000-4000-8000-000000000099',
        }),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('throws ConflictError when same eventId has a different recipientId', async () => {
      const { repo, createIfAbsent } = makeRepo();
      createIfAbsent.mockResolvedValue({
        status: 'duplicate',
        notification: existingRecord(),
      });
      const service = new NotificationsService(repo, push);

      await expect(
        service.processWorkerReplied({
          ...baseEvent,
          recipientId: '00000000-0000-4000-8000-000000000099',
        }),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('throws ConflictError when same eventId has a different occurredAt', async () => {
      const { repo, createIfAbsent } = makeRepo();
      createIfAbsent.mockResolvedValue({
        status: 'duplicate',
        notification: existingRecord(),
      });
      const service = new NotificationsService(repo, push);

      await expect(
        service.processWorkerReplied({
          ...baseEvent,
          occurredAt: '2026-03-01T09:05:00.000Z',
        }),
      ).rejects.toBeInstanceOf(ConflictError);
    });
  });

  describe('listNotifications', () => {
    it('uses default limit of 20 when limit is not supplied', async () => {
      const { repo, listByRecipient } = makeRepo();
      listByRecipient.mockResolvedValue({
        items: [],
        nextCursor: null,
        unreadCount: 0,
      });
      const service = new NotificationsService(repo, push);

      await service.listNotifications(baseEvent.recipientId, {});

      expect(listByRecipient).toHaveBeenCalledWith({
        recipientId: baseEvent.recipientId,
        limit: 20,
        cursorCreatedAt: undefined,
        cursorId: undefined,
      });
    });

    it('passes supplied limit to repository', async () => {
      const { repo, listByRecipient } = makeRepo();
      listByRecipient.mockResolvedValue({
        items: [],
        nextCursor: null,
        unreadCount: 0,
      });
      const service = new NotificationsService(repo, push);

      await service.listNotifications(baseEvent.recipientId, { limit: 10 });

      expect(listByRecipient).toHaveBeenCalledWith(
        expect.objectContaining({ limit: 10 }),
      );
    });

    it('caps limit above 100 at 100', async () => {
      const { repo, listByRecipient } = makeRepo();
      listByRecipient.mockResolvedValue({
        items: [],
        nextCursor: null,
        unreadCount: 0,
      });
      const service = new NotificationsService(repo, push);

      await service.listNotifications(baseEvent.recipientId, { limit: 500 });

      expect(listByRecipient).toHaveBeenCalledWith(
        expect.objectContaining({ limit: 100 }),
      );
    });

    it('falls back to first page behavior for malformed cursor', async () => {
      const { repo, listByRecipient } = makeRepo();
      listByRecipient.mockResolvedValue({
        items: [],
        nextCursor: null,
        unreadCount: 0,
      });
      const service = new NotificationsService(repo, push);

      await service.listNotifications(baseEvent.recipientId, {
        cursor: 'not-a-valid-cursor',
      });

      expect(listByRecipient).toHaveBeenCalledWith({
        recipientId: baseEvent.recipientId,
        limit: 20,
        cursorCreatedAt: undefined,
        cursorId: undefined,
      });
    });

    it('passes decoded cursor values to repository', async () => {
      const { repo, listByRecipient } = makeRepo();
      listByRecipient.mockResolvedValue({
        items: [],
        nextCursor: null,
        unreadCount: 0,
      });
      const service = new NotificationsService(repo, push);
      const cursor = Buffer.from(
        '2026-03-01T08:00:00.000Z|40000000-0000-4000-8000-000000000001',
      ).toString('base64url');

      await service.listNotifications(baseEvent.recipientId, { cursor });

      expect(listByRecipient).toHaveBeenCalledWith({
        recipientId: baseEvent.recipientId,
        limit: 20,
        cursorCreatedAt: '2026-03-01T08:00:00.000Z',
        cursorId: '40000000-0000-4000-8000-000000000001',
      });
    });

    it('maps records to public notification DTOs and returns unreadCount', async () => {
      const { repo, listByRecipient } = makeRepo();
      const record = existingRecord({
        readAt: new Date('2026-03-01T09:30:00.000Z'),
      });
      listByRecipient.mockResolvedValue({
        items: [record],
        nextCursor: 'next-cursor',
        unreadCount: 2,
      });
      const service = new NotificationsService(repo, push);

      const result = await service.listNotifications(baseEvent.recipientId, {});

      expect(result).toEqual({
        items: [
          {
            id: record.id,
            caseId: record.caseId,
            message: record.message,
            readAt: '2026-03-01T09:30:00.000Z',
            createdAt: record.createdAt.toISOString(),
          },
        ],
        nextCursor: 'next-cursor',
        unreadCount: 2,
      });
    });

    it('does not expose internal fields in public responses', async () => {
      const { repo, listByRecipient } = makeRepo();
      listByRecipient.mockResolvedValue({
        items: [existingRecord()],
        nextCursor: null,
        unreadCount: 1,
      });
      const service = new NotificationsService(repo, push);

      const result = await service.listNotifications(baseEvent.recipientId, {});
      const item = result.items[0] as unknown as Record<string, unknown>;

      expect(Object.keys(item).sort()).toEqual([
        'caseId',
        'createdAt',
        'id',
        'message',
        'readAt',
      ]);
      expect(item).not.toHaveProperty('eventId');
      expect(item).not.toHaveProperty('replyId');
      expect(item).not.toHaveProperty('recipientId');
      expect(item).not.toHaveProperty('occurredAt');
    });
  });

  describe('markAsRead', () => {
    it('marks an unread notification as read and returns mapped DTO', async () => {
      const { repo, markAsRead } = makeRepo();
      const readRecord = existingRecord({ readAt: FIXED_NOW });
      markAsRead.mockResolvedValue(readRecord);
      const service = new NotificationsService(repo, push);

      const result = await service.markAsRead(
        readRecord.id,
        baseEvent.recipientId,
      );

      expect(markAsRead).toHaveBeenCalledWith(
        readRecord.id,
        baseEvent.recipientId,
        FIXED_NOW,
      );
      expect(result).toEqual({
        id: readRecord.id,
        caseId: readRecord.caseId,
        message: readRecord.message,
        readAt: FIXED_NOW.toISOString(),
        createdAt: readRecord.createdAt.toISOString(),
      });
    });

    it('throws NotFoundError when repository returns null', async () => {
      const { repo, markAsRead } = makeRepo();
      markAsRead.mockResolvedValue(null);
      const service = new NotificationsService(repo, push);

      await expect(
        service.markAsRead(
          '40000000-0000-4000-8000-000000000099',
          baseEvent.recipientId,
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('preserves original readAt when notification is already read', async () => {
      const { repo, markAsRead } = makeRepo();
      const originalReadAt = new Date('2026-03-01T08:30:00.000Z');
      markAsRead.mockResolvedValue(existingRecord({ readAt: originalReadAt }));
      const service = new NotificationsService(repo, push);

      const result = await service.markAsRead(
        '40000000-0000-4000-8000-000000000001',
        baseEvent.recipientId,
      );

      expect(result.readAt).toBe(originalReadAt.toISOString());
    });

    it('calls repository with both notificationId and recipientId', async () => {
      const { repo, markAsRead } = makeRepo();
      markAsRead.mockResolvedValue(existingRecord({ readAt: FIXED_NOW }));
      const service = new NotificationsService(repo, push);

      await service.markAsRead(
        '40000000-0000-4000-8000-000000000001',
        baseEvent.recipientId,
      );

      expect(markAsRead).toHaveBeenCalledWith(
        '40000000-0000-4000-8000-000000000001',
        baseEvent.recipientId,
        FIXED_NOW,
      );
    });
  });
});
