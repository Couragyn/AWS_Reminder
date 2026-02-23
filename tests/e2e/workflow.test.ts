import { ReminderService } from '../../src/services/reminderService';
import { MockLogger, MockMetrics, MockDatabaseService, MockEmailService } from '../helpers/mocks';

describe('E2E: Complete Reminder Workflow', () => {
  let reminderService: ReminderService;
  let mockDb: MockDatabaseService;
  let mockEmail: MockEmailService;
  let mockLogger: MockLogger;
  let mockMetrics: MockMetrics;

  const createFutureDateISO = (offsetMs = 86400000) =>
    new Date(Date.now() + offsetMs).toISOString();

  const verifySentEmail = (expectedTitle: string) => {
    expect(mockEmail.sentEmails).toHaveLength(1);
    expect(mockEmail.sentEmails[0].title).toBe(expectedTitle);
  };

  const createOldSentReminder = async (title: string, daysAgo: number = 10) => {
    const reminder = await reminderService.createReminder(title, createFutureDateISO());
    const oldDate = Date.now() - daysAgo * 24 * 60 * 60 * 1000;
    mockDb.reminders.get(reminder.id)!.scheduledDate = oldDate;
    mockDb.reminders.get(reminder.id)!.status = 'sent';
    mockDb.reminders.get(reminder.id)!.sent = true;
    return reminder;
  };

  const createRecentSentReminder = async (title: string, daysAgo: number = 1) => {
    const reminder = await reminderService.createReminder(title, createFutureDateISO());
    mockDb.reminders.get(reminder.id)!.status = 'sent';
    mockDb.reminders.get(reminder.id)!.sent = true;
    mockDb.reminders.get(reminder.id)!.scheduledDate = Date.now() - daysAgo * 24 * 60 * 60 * 1000;
    return reminder;
  };

  beforeEach(() => {
    mockDb = new MockDatabaseService();
    mockEmail = new MockEmailService();
    mockLogger = new MockLogger();
    mockMetrics = new MockMetrics();
    reminderService = new ReminderService(mockDb, mockEmail, mockLogger, mockMetrics);
  });

  afterEach(() => {
    mockDb.reset();
    mockEmail.reset();
    mockLogger.reset();
    mockMetrics.reset();
  });

  describe('Complete reminder lifecycle', () => {
    it('should handle create -> list -> delete flow', async () => {
      const created = await reminderService.createReminder(
        'E2E Test Reminder',
        createFutureDateISO()
      );

      expect(created).toBeDefined();
      expect(created.id).toBeDefined();
      expect(created.title).toBe('E2E Test Reminder');
      expect(created.status).toBe('pending');

      const listResult = await reminderService.listReminders();
      expect(listResult.items).toHaveLength(1);
      expect(listResult.items[0].id).toBe(created.id);

      await reminderService.deleteReminder(created.id);

      const afterDelete = await reminderService.listReminders();
      expect(afterDelete.items).toHaveLength(0);
    });

    it('should handle create -> update -> list flow', async () => {
      const created = await reminderService.createReminder('Original Title', createFutureDateISO());

      const newDate = createFutureDateISO(172800000); // 2 days from now
      const updated = await reminderService.updateReminder(created.id, {
        title: 'Updated Title',
        date: newDate,
      });

      expect(updated.title).toBe('Updated Title');
      expect(updated.id).toBe(created.id);

      const listResult = await reminderService.listReminders();
      expect(listResult.items).toHaveLength(1);
      expect(listResult.items[0].title).toBe('Updated Title');
    });
  });

  describe('Reminder processing workflow', () => {
    it('should handle create -> process -> verify sent flow', async () => {
      const created = await reminderService.createReminder('Due Reminder', createFutureDateISO());

      mockDb.reminders.get(created.id)!.scheduledDate = Date.now() - 1000;
      mockDb.reminders.get(created.id)!.status = 'pending';

      const processResult = await reminderService.processDueReminders();

      expect(processResult.successful).toBe(1);
      expect(processResult.failed).toBe(0);
      expect(processResult.skipped).toBe(0);

      verifySentEmail('Due Reminder');

      const reminder = mockDb.reminders.get(created.id);
      expect(reminder?.sent).toBe(true);
      expect(reminder?.status).toBe('sent');
    });

    it('should process multiple due reminders in single batch', async () => {
      const reminder1 = await reminderService.createReminder('Batch Test 1', createFutureDateISO());
      const reminder2 = await reminderService.createReminder('Batch Test 2', createFutureDateISO());

      mockDb.reminders.get(reminder1.id)!.scheduledDate = Date.now() - 1000;
      mockDb.reminders.get(reminder1.id)!.status = 'pending';
      mockDb.reminders.get(reminder2.id)!.scheduledDate = Date.now() - 1000;
      mockDb.reminders.get(reminder2.id)!.status = 'pending';

      const result1 = await reminderService.processDueReminders();

      expect(result1.successful).toBe(2);
      expect(result1.failed).toBe(0);
      expect(result1.skipped).toBe(0);
      expect(mockEmail.sentEmails).toHaveLength(2);

      const result2 = await reminderService.processDueReminders();
      expect(result2.successful).toBe(0);
      expect(result2.skipped).toBe(0);
      expect(result2.failed).toBe(0);
      expect(mockEmail.sentEmails).toHaveLength(2);

      const reminder1Final = mockDb.reminders.get(reminder1.id);
      const reminder2Final = mockDb.reminders.get(reminder2.id);
      expect(reminder1Final?.status).toBe('sent');
      expect(reminder2Final?.status).toBe('sent');
    });

    it('should handle processing failure and lock release', async () => {
      const created = await reminderService.createReminder('Failure Test', createFutureDateISO());

      mockDb.reminders.get(created.id)!.scheduledDate = Date.now() - 1000;
      mockDb.reminders.get(created.id)!.status = 'pending';

      mockEmail.shouldFail = true;

      const result = await reminderService.processDueReminders();

      expect(result.failed).toBe(1);
      expect(result.successful).toBe(0);
      expect(result.skipped).toBe(0);

      const reminder = mockDb.reminders.get(created.id);
      expect(reminder?.processingLock).toBeUndefined();
      expect(reminder?.status).toBe('pending');

      const errorMetrics = mockMetrics.recorded.filter((m) => m.type === 'error');
      expect(errorMetrics.length).toBeGreaterThan(0);
      expect(errorMetrics[0].handler).toBe('processDueReminders');
    });
  });

  describe('Cleanup workflow', () => {
    it('should clean up old sent reminders', async () => {
      const reminder1 = await createOldSentReminder('Old1', 10);
      const reminder2 = await createOldSentReminder('Old2', 10);

      const result = await reminderService.cleanupOldReminders();

      expect(result.deleted).toBe(2);
      expect(result.failed).toBe(0);
      expect(result.deleted + result.failed).toBe(2);

      const batchMetrics = mockMetrics.recorded.filter(
        (m) => m.type === 'batchMetrics' && m.handler === 'cleanupOldReminders'
      );
      expect(batchMetrics).toHaveLength(1);
      expect(batchMetrics[0]).toEqual(
        expect.objectContaining({
          total: 2,
          successful: 2,
          failed: 0,
        })
      );

      expect(mockDb.reminders.has(reminder1.id)).toBe(false);
      expect(mockDb.reminders.has(reminder2.id)).toBe(false);
      expect(mockDb.reminders.size).toBe(0);
    });

    it('should not delete pending reminders', async () => {
      const pending = await reminderService.createReminder('Pending', createFutureDateISO());

      const recentSent = await createRecentSentReminder('Recent', 1);

      const result = await reminderService.cleanupOldReminders();

      expect(result.deleted).toBe(1);
      expect(result.failed).toBe(0);

      expect(mockDb.reminders.has(pending.id)).toBe(true);
      expect(mockDb.reminders.has(recentSent.id)).toBe(false);
      expect(mockDb.reminders.size).toBe(1);
    });
  });

  describe('Pagination workflow', () => {
    it('should handle pagination correctly with unique items', async () => {
      const remindersCreated = [];
      for (let i = 0; i < 25; i++) {
        const reminder = await reminderService.createReminder(
          `Reminder ${i}`,
          createFutureDateISO(86400000 + i * 1000)
        );
        remindersCreated.push(reminder);
      }

      const page1 = await reminderService.listReminders(10);
      expect(page1.items).toHaveLength(10);
      expect(page1.hasMore).toBe(true);
      expect(page1.lastEvaluatedKey).toBeDefined();

      const page2 = await reminderService.listReminders(10, page1.lastEvaluatedKey);
      expect(page2.items).toHaveLength(10);
      expect(page2.hasMore).toBe(true);

      const page3 = await reminderService.listReminders(10, page2.lastEvaluatedKey);
      expect(page3.items).toHaveLength(5);
      expect(page3.hasMore).toBe(false);
      expect(page3.lastEvaluatedKey).toBeUndefined();

      const allIds = [
        ...page1.items.map((r) => r.id),
        ...page2.items.map((r) => r.id),
        ...page3.items.map((r) => r.id),
      ];
      const uniqueIds = new Set(allIds);
      expect(uniqueIds.size).toBe(25);

      const createdIds = new Set(remindersCreated.map((r) => r.id));
      const resultIds = new Set(allIds);
      expect(resultIds).toEqual(createdIds);
    });
  });

  describe('Error handling workflow', () => {
    it('should reject reminders with past dates', async () => {
      const pastDate = new Date(Date.now() - 86400000).toISOString();

      await expect(reminderService.createReminder('Past Test', pastDate)).rejects.toThrow('future');
    });

    it('should handle updates to non-existent reminders', async () => {
      await expect(
        reminderService.updateReminder('non-existent-id', { title: 'New Title' })
      ).rejects.toThrow('not found');
    });
  });

  describe('Metrics and logging workflow', () => {
    it('should record required metrics throughout lifecycle', async () => {
      await reminderService.createReminder('Metrics Test', createFutureDateISO());

      const createMetrics = mockMetrics.recorded.filter((m) => m.type === 'reminderCreated');
      expect(createMetrics).toHaveLength(1);
      expect(createMetrics[0]).toEqual(
        expect.objectContaining({
          type: 'reminderCreated',
          handler: 'ReminderService',
        })
      );

      await reminderService.listReminders();

      const reminder = Array.from(mockDb.reminders.values())[0];
      await reminderService.deleteReminder(reminder.id);

      const deleteMetrics = mockMetrics.recorded.filter((m) => m.type === 'reminderDeleted');
      expect(deleteMetrics).toHaveLength(1);
      expect(deleteMetrics[0]).toEqual(
        expect.objectContaining({
          type: 'reminderDeleted',
          handler: 'ReminderService',
        })
      );
    });

    it('should log detailed messages throughout lifecycle', async () => {
      mockLogger.logs = [];
      await reminderService.createReminder('Logging Test', createFutureDateISO());

      const infoLogs = mockLogger.logs.filter((l) => l.level === 'INFO');
      expect(infoLogs.length).toBeGreaterThan(0);

      const logMessages = infoLogs.map((l) => l.message);
      expect(logMessages.some((msg) => msg.toLowerCase().includes('creating'))).toBe(true);
      expect(logMessages.some((msg) => msg.toLowerCase().includes('success'))).toBe(true);

      expect(infoLogs.some((l) => l.data !== undefined)).toBe(true);
    });

    it('should record batch metrics with correct counts', async () => {
      const createdReminders = [];
      for (let i = 0; i < 3; i++) {
        const reminder = await reminderService.createReminder(`Batch ${i}`, createFutureDateISO());
        mockDb.reminders.get(reminder.id)!.scheduledDate = Date.now() - 1000;
        mockDb.reminders.get(reminder.id)!.status = 'pending';
        createdReminders.push(reminder);
      }

      const result = await reminderService.processDueReminders();

      expect(result.successful).toBe(3);
      expect(result.failed).toBe(0);
      expect(result.successful + result.failed).toBe(3);

      const batchMetrics = mockMetrics.recorded.filter(
        (m) => m.type === 'batchMetrics' && m.handler === 'processDueReminders'
      );
      expect(batchMetrics.length).toBeGreaterThan(0);
      expect(batchMetrics[0]).toEqual(
        expect.objectContaining({
          type: 'batchMetrics',
          handler: 'processDueReminders',
          successful: 3,
          failed: 0,
          total: 3,
        })
      );

      for (const reminder of createdReminders) {
        const processed = mockDb.reminders.get(reminder.id);
        expect(processed?.status).toBe('sent');
        expect(processed?.sent).toBe(true);
      }
    });
  });
});
