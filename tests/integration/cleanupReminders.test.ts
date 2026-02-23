import { handler } from '../../src/handlers/cleanupReminders';
import { createMockContext, createSampleReminder, resetTestHelpers } from '../helpers/fixtures';
import { setupMockedContainer, resetAllMocks, ContainerMocks } from '../helpers/setupContainer';

describe('cleanupReminders Handler', () => {
  let mocks: ContainerMocks;
  let mockDb: ReturnType<typeof setupMockedContainer>['mockDb'];
  let mockLogger: ReturnType<typeof setupMockedContainer>['mockLogger'];
  let mockMetrics: ReturnType<typeof setupMockedContainer>['mockMetrics'];

  beforeEach(() => {
    resetTestHelpers();
    mocks = setupMockedContainer();
    mockDb = mocks.mockDb;
    mockLogger = mocks.mockLogger;
    mockMetrics = mocks.mockMetrics;
  });

  afterEach(() => {
    resetAllMocks(mocks);
  });

  it('should cleanup old sent reminders successfully', async () => {
    const oldReminder = createSampleReminder({
      id: 'old-reminder-1',
      scheduledDate: Date.now() - 1000,
      status: 'sent',
      sent: true,
    });

    const recentReminder = createSampleReminder({
      id: 'recent-reminder-1',
      scheduledDate: Date.now() + 60000,
      status: 'sent',
      sent: true,
    });

    mockDb.reminders.set(oldReminder.id, oldReminder);
    mockDb.reminders.set(recentReminder.id, recentReminder);

    const event: any = {
      'detail-type': 'Scheduled Event',
      source: 'aws.events',
    };

    await handler(event, createMockContext(), () => {});

    expect(mockDb.calls.some((c) => c.method === 'deleteReminder' && c.id === oldReminder.id)).toBe(
      true
    );
    expect(
      mockDb.calls.some((c) => c.method === 'deleteReminder' && c.id === recentReminder.id)
    ).toBe(false);
  });

  it('should not delete pending reminders', async () => {
    const daysOld = 7;
    const cutoffDate = Date.now() - daysOld * 24 * 60 * 60 * 1000;

    const oldPendingReminder = createSampleReminder({
      id: 'old-pending-1',
      scheduledDate: cutoffDate - 1000,
      status: 'pending',
      sent: false,
    });

    mockDb.reminders.set(oldPendingReminder.id, oldPendingReminder);

    const event: any = {
      'detail-type': 'Scheduled Event',
      source: 'aws.events',
    };

    await handler(event, createMockContext(), () => {});

    expect(
      mockDb.calls.some((c) => c.method === 'deleteReminder' && c.id === oldPendingReminder.id)
    ).toBe(false);
  });

  it('should use immediate threshold when not specified', async () => {
    const pastReminder = createSampleReminder({
      id: 'past-reminder',
      scheduledDate: Date.now() - 1000,
      status: 'sent',
      sent: true,
    });

    const futureReminder = createSampleReminder({
      id: 'future-reminder',
      scheduledDate: Date.now() + 60000,
      status: 'sent',
      sent: true,
    });

    mockDb.reminders.set(pastReminder.id, pastReminder);
    mockDb.reminders.set(futureReminder.id, futureReminder);

    const event: any = {
      'detail-type': 'Scheduled Event',
      source: 'aws.events',
    };

    await handler(event, createMockContext(), () => {});

    expect(
      mockDb.calls.some((c) => c.method === 'deleteReminder' && c.id === pastReminder.id)
    ).toBe(true);

    expect(
      mockDb.calls.some((c) => c.method === 'deleteReminder' && c.id === futureReminder.id)
    ).toBe(false);
  });

  it('should handle multiple old reminders', async () => {
    const oldReminders = Array.from({ length: 5 }, (_, i) =>
      createSampleReminder({
        id: `old-reminder-${i}`,
        scheduledDate: Date.now() - 1000 - i * 1000,
        status: 'sent',
        sent: true,
      })
    );

    oldReminders.forEach((reminder) => {
      mockDb.reminders.set(reminder.id, reminder);
    });

    const event: any = {
      'detail-type': 'Scheduled Event',
      source: 'aws.events',
    };

    await handler(event, createMockContext(), () => {});

    oldReminders.forEach((reminder) => {
      expect(mockDb.calls.some((c) => c.method === 'deleteReminder' && c.id === reminder.id)).toBe(
        true
      );
    });
  });

  it('should handle cleanup when no old reminders exist', async () => {
    const recentReminder = createSampleReminder({
      id: 'recent-1',
      scheduledDate: Date.now() + 60000,
      status: 'sent',
      sent: true,
    });

    mockDb.reminders.set(recentReminder.id, recentReminder);

    const event: any = {
      'detail-type': 'Scheduled Event',
      source: 'aws.events',
    };

    await handler(event, createMockContext(), () => {});

    expect(
      mockDb.calls.some((c) => c.method === 'deleteReminder' && c.id === recentReminder.id)
    ).toBe(false);
  });

  it('should handle errors during deletion gracefully', async () => {
    const oldReminder = createSampleReminder({
      id: 'old-reminder-1',
      scheduledDate: Date.now() - 1000,
      status: 'sent',
      sent: true,
    });

    mockDb.reminders.set(oldReminder.id, oldReminder);

    jest.spyOn(mockDb, 'deleteReminder').mockRejectedValueOnce(new Error('Database error'));

    const event: any = {
      'detail-type': 'Scheduled Event',
      source: 'aws.events',
    };

    await handler(event, createMockContext(), () => {});

    expect(mockLogger.logs).toContainEqual(
      expect.objectContaining({
        level: 'ERROR',
        message: expect.stringContaining('Failed to delete reminder'),
      })
    );
  });

  it('should log cleanup activity', async () => {
    const oldReminder = createSampleReminder({
      id: 'old-reminder-1',
      scheduledDate: Date.now() - 1000,
      status: 'sent',
      sent: true,
    });

    mockDb.reminders.set(oldReminder.id, oldReminder);

    const event: any = {
      'detail-type': 'Scheduled Event',
      source: 'aws.events',
    };

    await handler(event, createMockContext(), () => {});

    expect(mockLogger.logs).toContainEqual(
      expect.objectContaining({
        level: 'INFO',
        message: 'Cleaning up old reminders',
      })
    );

    expect(mockLogger.logs).toContainEqual(
      expect.objectContaining({
        level: 'INFO',
        message: 'Successfully completed cleanup of old reminders',
      })
    );
  });

  it('should record metrics during cleanup', async () => {
    const oldReminders = Array.from({ length: 3 }, (_, i) =>
      createSampleReminder({
        id: `old-reminder-${i}`,
        scheduledDate: Date.now() - 1000 - i * 1000,
        status: 'sent',
        sent: true,
      })
    );

    oldReminders.forEach((reminder) => {
      mockDb.reminders.set(reminder.id, reminder);
    });

    const event: any = {
      'detail-type': 'Scheduled Event',
      source: 'aws.events',
    };

    await handler(event, createMockContext(), () => {});

    expect(mockMetrics.recorded).toContainEqual(
      expect.objectContaining({
        type: 'batchMetrics',
        handler: 'cleanupOldReminders',
        total: 3,
        successful: 3,
        failed: 0,
      })
    );
  });

  it('should handle empty reminder list', async () => {
    const event: any = {
      'detail-type': 'Scheduled Event',
      source: 'aws.events',
    };

    await handler(event, createMockContext(), () => {});

    expect(mockLogger.logs).toContainEqual(
      expect.objectContaining({
        level: 'INFO',
      })
    );
  });
});
