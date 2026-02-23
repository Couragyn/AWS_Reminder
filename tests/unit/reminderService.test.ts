import { ReminderService } from '../../src/services/reminderService';
import { MockLogger, MockMetrics, MockDatabaseService, MockEmailService } from '../helpers/mocks';
import { createSampleReminder, createSampleReminders, resetTestHelpers } from '../helpers/fixtures';

describe('ReminderService', () => {
  let service: ReminderService;
  let mockDb: MockDatabaseService;
  let mockEmail: MockEmailService;
  let mockLogger: MockLogger;
  let mockMetrics: MockMetrics;

  const setupDueReminder = (overrides?: Partial<ReturnType<typeof createSampleReminder>>) => {
    const reminder = createSampleReminder({
      scheduledDate: Date.now() - 1000,
      status: 'pending',
      ...overrides,
    });
    mockDb.reminders.set(reminder.id, reminder);
    return reminder;
  };

  beforeEach(() => {
    resetTestHelpers();
    mockDb = new MockDatabaseService();
    mockEmail = new MockEmailService();
    mockLogger = new MockLogger();
    mockMetrics = new MockMetrics();

    service = new ReminderService(mockDb, mockEmail, mockLogger, mockMetrics);
  });

  afterEach(() => {
    mockDb.reset();
    mockEmail.reset();
    mockLogger.reset();
    mockMetrics.reset();
  });

  describe('createReminder', () => {
    it('should create a reminder successfully', async () => {
      const title = 'Test Reminder';
      const date = new Date(Date.now() + 86400000).toISOString();

      const result = await service.createReminder(title, date);

      expect(result).toBeDefined();
      expect(result.title).toBe(title);
      expect(mockDb.calls).toHaveLength(1);
      expect(mockDb.calls[0].method).toBe('createReminder');
      expect(mockMetrics.recorded).toContainEqual({
        type: 'reminderCreated',
        handler: 'ReminderService',
      });
    });

    it('should log reminder creation', async () => {
      const title = 'Test Reminder';
      const date = new Date(Date.now() + 86400000).toISOString();

      await service.createReminder(title, date);

      const infoLogs = mockLogger.logs.filter((l) => l.level === 'INFO');
      expect(infoLogs.length).toBeGreaterThan(0);
      expect(infoLogs.some((l) => l.message.includes('Creating reminder'))).toBe(true);
    });

    it('should handle errors during creation', async () => {
      mockDb.createReminder = jest.fn().mockRejectedValue(new Error('Database error'));

      await expect(
        service.createReminder('Test', new Date(Date.now() + 86400000).toISOString())
      ).rejects.toThrow('Database error');

      const errorLogs = mockLogger.logs.filter((l) => l.level === 'ERROR');
      expect(errorLogs.length).toBeGreaterThan(0);
    });
  });

  describe('updateReminder', () => {
    it('should update a reminder successfully', async () => {
      const reminderId = 'test-123';
      const reminder = {
        id: reminderId,
        title: 'Original Title',
        scheduledDate: Date.now() + 86400000,
        createdAt: Date.now(),
        sent: false,
        status: 'pending' as const,
      };
      mockDb.reminders.set(reminderId, reminder);

      const updates = { title: 'Updated Title' };

      await service.updateReminder(reminderId, updates);

      expect(mockDb.calls).toHaveLength(1);
      expect(mockDb.calls[0].method).toBe('updateReminder');
      expect(mockDb.calls[0].id).toBe(reminderId);
    });

    it('should handle update errors', async () => {
      mockDb.updateReminder = jest.fn().mockRejectedValue(new Error('Update failed'));

      await expect(service.updateReminder('test-123', { title: 'New' })).rejects.toThrow();
    });
  });

  describe('deleteReminder', () => {
    it('should delete a reminder successfully', async () => {
      const reminderId = 'test-123';
      const reminder = createSampleReminder({ id: reminderId });
      mockDb.reminders.set(reminderId, reminder);

      await service.deleteReminder(reminderId);

      expect(mockDb.calls).toHaveLength(1);
      expect(mockDb.calls[0].method).toBe('deleteReminder');
      expect(mockMetrics.recorded).toContainEqual({
        type: 'reminderDeleted',
        handler: 'ReminderService',
      });
    });

    it('should log deletion', async () => {
      const reminderId = 'test-123';
      const reminder = createSampleReminder({ id: reminderId });
      mockDb.reminders.set(reminderId, reminder);

      await service.deleteReminder(reminderId);

      const infoLogs = mockLogger.logs.filter((l) => l.level === 'INFO');
      expect(infoLogs.some((l) => l.message.includes('Deleting reminder'))).toBe(true);
    });
  });

  describe('listReminders', () => {
    it('should list reminders with default pagination', async () => {
      const result = await service.listReminders();

      expect(result).toBeDefined();
      expect(result.items).toBeDefined();
      expect(mockDb.calls).toHaveLength(1);
      expect(mockDb.calls[0].method).toBe('listReminders');
    });

    it('should list reminders with custom limit', async () => {
      await service.listReminders(10);

      expect(mockDb.calls[0].limit).toBe(10);
    });

    it('should list reminders with pagination key', async () => {
      const paginationKey = Buffer.from(JSON.stringify({ index: 5 })).toString('base64');
      await service.listReminders(20, paginationKey);

      expect(mockDb.calls[0].lastEvaluatedKey).toBe(paginationKey);
    });
  });

  describe('processDueReminders', () => {
    it('should return zeros when no reminders are due', async () => {
      const result = await service.processDueReminders();

      expect(result.successful).toBe(0);
      expect(result.failed).toBe(0);
    });

    it('should process due reminders successfully', async () => {
      setupDueReminder();

      const result = await service.processDueReminders();

      expect(result.successful).toBe(1);
      expect(result.failed).toBe(0);
      expect(mockEmail.sentEmails).toHaveLength(1);
      const markSentCall = mockDb.calls.find((c) => c.method === 'markReminderAsSent');
      expect(markSentCall).toBeDefined();
    });

    it('should acquire lock before processing', async () => {
      setupDueReminder();

      await service.processDueReminders();

      const lockCall = mockDb.calls.find((c) => c.method === 'acquireProcessingLock');
      expect(lockCall).toBeDefined();
      expect(lockCall?.method).toBe('acquireProcessingLock');
    });

    it('should skip reminders that are locked', async () => {
      setupDueReminder({ processingLock: Date.now() + 60000 });
      mockDb.acquireProcessingLock = jest.fn().mockResolvedValue(false);

      const result = await service.processDueReminders();

      expect(result.skipped).toBe(1);
      expect(mockEmail.sentEmails).toHaveLength(0);
      expect(mockDb.acquireProcessingLock).toHaveBeenCalled();
    });

    it('should handle email sending failures', async () => {
      setupDueReminder();
      mockEmail.shouldFail = true;

      const result = await service.processDueReminders();

      expect(result.failed).toBe(1);
      expect(mockEmail.sentEmails).toHaveLength(0);
      expect(mockMetrics.recorded.some((r) => r.type === 'error')).toBe(true);
    });

    it('should release lock on failure', async () => {
      setupDueReminder();
      mockEmail.shouldFail = true;

      await service.processDueReminders();

      const releaseCalls = mockDb.calls.filter((c) => c.method === 'releaseProcessingLock');
      expect(releaseCalls.length).toBeGreaterThan(0);
    });

    it('should record batch metrics with correct counts', async () => {
      setupDueReminder();

      await service.processDueReminders();

      const batchMetric = mockMetrics.recorded.find((r) => r.type === 'batchMetrics');
      expect(batchMetric).toBeDefined();
      expect(batchMetric?.successful).toBe(1);
      expect(batchMetric?.failed).toBe(0);
    });

    it('should limit concurrent email sends based on SES_SEND_CONCURRENCY', async () => {
      const originalConcurrency = process.env.SES_SEND_CONCURRENCY;
      process.env.SES_SEND_CONCURRENCY = '2';

      const reminders = createSampleReminders(5).map((reminder) => ({
        ...reminder,
        scheduledDate: Date.now() - 1000,
        status: 'pending' as const,
      }));

      reminders.forEach((reminder) => {
        mockDb.reminders.set(reminder.id, reminder);
      });

      let inFlight = 0;
      let maxInFlight = 0;

      mockEmail.sendReminderEmail = jest.fn().mockImplementation(async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 10));
        inFlight -= 1;
      });

      try {
        await service.processDueReminders();
      } finally {
        if (originalConcurrency === undefined) {
          delete process.env.SES_SEND_CONCURRENCY;
        } else {
          process.env.SES_SEND_CONCURRENCY = originalConcurrency;
        }
      }

      expect(maxInFlight).toBeLessThanOrEqual(2);
      expect(mockEmail.sendReminderEmail).toHaveBeenCalledTimes(reminders.length);
    });
  });

  describe('cleanupOldReminders', () => {
    it('should return zeros when no old reminders exist', async () => {
      const result = await service.cleanupOldReminders();

      expect(result.deleted).toBe(0);
      expect(result.failed).toBe(0);
    });

    it('should delete old reminders successfully', async () => {
      const oldReminder = createSampleReminder({
        scheduledDate: Date.now() - 10 * 24 * 60 * 60 * 1000, // 10 days ago
        status: 'sent',
        sent: true,
      });

      mockDb.reminders.set(oldReminder.id, oldReminder);
      mockDb.getOldReminders = jest.fn().mockResolvedValue([oldReminder]);

      const result = await service.cleanupOldReminders();

      expect(result.deleted).toBe(1);
      expect(mockDb.calls.some((c) => c.method === 'deleteReminder')).toBe(true);
    });

    it('should handle deletion failures', async () => {
      const oldReminder = createSampleReminder({
        scheduledDate: Date.now() - 10 * 24 * 60 * 60 * 1000,
        status: 'sent',
      });

      mockDb.getOldReminders = jest.fn().mockResolvedValue([oldReminder]);
      mockDb.deleteReminder = jest.fn().mockRejectedValue(new Error('Delete failed'));

      const result = await service.cleanupOldReminders();

      expect(result.failed).toBe(1);
    });
  });
});
