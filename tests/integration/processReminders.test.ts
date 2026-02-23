import { handler } from '../../src/handlers/processReminders';
import { createMockContext, createSampleReminder, resetTestHelpers } from '../helpers/fixtures';
import { setupMockedContainer, resetAllMocks, ContainerMocks } from '../helpers/setupContainer';

describe('processReminders Handler', () => {
  let mocks: ContainerMocks;
  let mockDb: ReturnType<typeof setupMockedContainer>['mockDb'];
  let mockEmail: ReturnType<typeof setupMockedContainer>['mockEmail'];
  let mockLogger: ReturnType<typeof setupMockedContainer>['mockLogger'];
  let mockMetrics: ReturnType<typeof setupMockedContainer>['mockMetrics'];

  beforeEach(() => {
    resetTestHelpers();
    mocks = setupMockedContainer();
    mockDb = mocks.mockDb;
    mockEmail = mocks.mockEmail;
    mockLogger = mocks.mockLogger;
    mockMetrics = mocks.mockMetrics;
  });

  afterEach(() => {
    resetAllMocks(mocks);
  });

  it('should process due reminders successfully', async () => {
    const dueReminder = createSampleReminder({
      scheduledDate: Date.now() - 1000,
      status: 'pending',
    });
    mockDb.reminders.set(dueReminder.id, dueReminder);

    const event: any = {
      'detail-type': 'Scheduled Event',
      source: 'aws.events',
      time: new Date().toISOString(),
    };

    await handler(event, createMockContext(), () => {});

    expect(mockEmail.sentEmails).toHaveLength(1);
    expect(mockEmail.sentEmails[0].title).toBe(dueReminder.title);
  });

  it('should not process future reminders', async () => {
    const futureReminder = createSampleReminder({
      scheduledDate: Date.now() + 86400000, // Tomorrow
      status: 'pending',
    });
    mockDb.reminders.set(futureReminder.id, futureReminder);

    const event: any = {
      'detail-type': 'Scheduled Event',
      source: 'aws.events',
    };

    await handler(event, createMockContext(), () => {});

    expect(mockEmail.sentEmails).toHaveLength(0);
  });

  it('should acquire lock before processing', async () => {
    const dueReminder = createSampleReminder({
      scheduledDate: Date.now() - 1000,
      status: 'pending',
    });
    mockDb.reminders.set(dueReminder.id, dueReminder);

    const event: any = { source: 'aws.events' };

    await handler(event, createMockContext(), () => {});

    expect(mockDb.calls.some((c) => c.method === 'acquireProcessingLock')).toBe(true);
    expect(mockEmail.sentEmails).toHaveLength(1);
    const reminder = mockDb.reminders.get(dueReminder.id);
    expect(reminder?.processingLock).toBeUndefined();
    expect(reminder?.status).toBe('sent');
  });

  it('should skip locked reminders', async () => {
    const lockedReminder = createSampleReminder({
      scheduledDate: Date.now() - 1000,
      status: 'processing',
      processingLock: Date.now() + 60000, // Locked - mock will reject lock acquisition
    });
    mockDb.reminders.set(lockedReminder.id, lockedReminder);

    const event: any = { source: 'aws.events' };

    await handler(event, createMockContext(), () => {});

    expect(mockEmail.sentEmails).toHaveLength(0);
    const reminder = mockDb.reminders.get(lockedReminder.id);
    expect(reminder?.status).toBe('processing');
    expect(reminder?.processingLock).toBeDefined();
  });

  it('should mark reminder as sent after successful email', async () => {
    const dueReminder = createSampleReminder({
      id: 'test-reminder-sent',
      scheduledDate: Date.now() - 1000,
      status: 'pending',
    });
    mockDb.reminders.set(dueReminder.id, dueReminder);

    const event: any = { source: 'aws.events' };

    await handler(event, createMockContext(), () => {});

    const updatedReminder = mockDb.reminders.get(dueReminder.id);
    expect(updatedReminder?.status).toBe('sent');
    expect(updatedReminder?.sent).toBe(true);
  });

  it('should handle email sending failures gracefully', async () => {
    const dueReminder = createSampleReminder({
      scheduledDate: Date.now() - 1000,
      status: 'pending',
    });
    mockDb.reminders.set(dueReminder.id, dueReminder);
    mockEmail.shouldFail = true;

    const event: any = { source: 'aws.events' };

    await handler(event, createMockContext(), () => {});

    expect(mockLogger.logs.some((l) => l.level === 'ERROR')).toBe(true);
    const updatedReminder = mockDb.reminders.get(dueReminder.id);
    expect(updatedReminder?.sent).toBe(false);
  });

  it('should release lock on failure', async () => {
    const dueReminder = createSampleReminder({
      id: 'test-reminder-lock',
      scheduledDate: Date.now() - 1000,
      status: 'pending',
    });
    mockDb.reminders.set(dueReminder.id, dueReminder);
    mockEmail.shouldFail = true;

    const event: any = { source: 'aws.events' };

    await handler(event, createMockContext(), () => {});

    const updatedReminder = mockDb.reminders.get(dueReminder.id);
    expect(updatedReminder?.processingLock).toBeUndefined();
  });

  it('should release lock when email succeeds but marking fails', async () => {
    const dueReminder = createSampleReminder({
      id: 'test-reminder-partial-fail',
      scheduledDate: Date.now() - 1000,
      status: 'pending',
    });
    mockDb.reminders.set(dueReminder.id, dueReminder);

    mockDb.markReminderAsSentShouldFail = true;

    const event: any = { source: 'aws.events' };

    await handler(event, createMockContext(), () => {});

    expect(mockEmail.sentEmails).toHaveLength(1);

    const updatedReminder = mockDb.reminders.get(dueReminder.id);
    expect(updatedReminder?.processingLock).toBeDefined();
    expect(updatedReminder?.status).toBe('processing');
    expect(updatedReminder?.emailSentAt).toBeDefined();
  });

  it('should log processing summary', async () => {
    const dueReminder1 = createSampleReminder({
      id: 'reminder-1',
      scheduledDate: Date.now() - 1000,
      status: 'pending',
    });
    const dueReminder2 = createSampleReminder({
      id: 'reminder-2',
      scheduledDate: Date.now() - 2000,
      status: 'pending',
    });

    mockDb.reminders.set(dueReminder1.id, dueReminder1);
    mockDb.reminders.set(dueReminder2.id, dueReminder2);

    const event: any = { source: 'aws.events' };

    await handler(event, createMockContext(), () => {});

    const infoLogs = mockLogger.logs.filter((l) => l.level === 'INFO');
    expect(infoLogs.some((l) => l.message.includes('Processing due reminders'))).toBe(true);
    expect(infoLogs.some((l) => l.message.includes('completed processing'))).toBe(true);
  });

  it('should record batch metrics', async () => {
    const dueReminder = createSampleReminder({
      scheduledDate: Date.now() - 1000,
      status: 'pending',
    });
    mockDb.reminders.set(dueReminder.id, dueReminder);

    const event: any = { source: 'aws.events' };

    await handler(event, createMockContext(), () => {});

    expect(mockMetrics.recorded.some((r) => r.type === 'batchMetrics')).toBe(true);
  });

  it('should handle when no reminders are due', async () => {
    const event: any = { source: 'aws.events' };

    await handler(event, createMockContext(), () => {});

    expect(mockEmail.sentEmails).toHaveLength(0);
    expect(mockLogger.logs.some((l) => l.message.includes('No due reminders'))).toBe(true);
  });

  it('should process multiple due reminders', async () => {
    const reminder1 = createSampleReminder({
      id: 'r1',
      scheduledDate: Date.now() - 1000,
      status: 'pending',
    });
    const reminder2 = createSampleReminder({
      id: 'r2',
      scheduledDate: Date.now() - 2000,
      status: 'pending',
    });

    mockDb.reminders.set(reminder1.id, reminder1);
    mockDb.reminders.set(reminder2.id, reminder2);

    const event: any = { source: 'aws.events' };

    await handler(event, createMockContext(), () => {});

    expect(mockEmail.sentEmails).toHaveLength(2);
    expect(mockDb.reminders.get(reminder1.id)?.sent).toBe(true);
    expect(mockDb.reminders.get(reminder2.id)?.sent).toBe(true);
  });
});
