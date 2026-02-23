import {
  ILogger,
  IMetrics,
  IDatabaseService,
  IEmailService,
  Reminder,
  PaginatedResult,
} from '../../src/services/interfaces';
import { NotFoundError, ValidationError } from '../../src/utils/errors';

interface MockDatabaseCall {
  method:
    | 'createReminder'
    | 'getReminder'
    | 'updateReminder'
    | 'deleteReminder'
    | 'listReminders'
    | 'getDueReminders'
    | 'getOldReminders'
    | 'recordEmailSendRequest'
    | 'clearEmailSendRequest'
    | 'recordEmailSent'
    | 'markReminderAsSent'
    | 'acquireProcessingLock'
    | 'releaseProcessingLock';
  [key: string]: any;
}

export class MockLogger implements ILogger {
  public logs: any[] = [];
  private context: any = {};

  setContext(context: Record<string, any>): void {
    this.context = { ...this.context, ...context };
  }

  clearContext(): void {
    this.context = {};
  }

  info(message: string, data?: any): void {
    this.logs.push({ level: 'INFO', message, data, context: this.context });
  }

  error(message: string, error?: any, data?: any): void {
    this.logs.push({ level: 'ERROR', message, error, data, context: this.context });
  }

  warn(message: string, data?: any): void {
    this.logs.push({ level: 'WARN', message, data, context: this.context });
  }

  debug(message: string, data?: any): void {
    this.logs.push({ level: 'DEBUG', message, data, context: this.context });
  }

  reset(): void {
    this.logs = [];
    this.context = {};
  }
}

export class MockMetrics implements IMetrics {
  public recorded: any[] = [];

  recordReminderCreated(handler: string): void {
    this.recorded.push({ type: 'reminderCreated', handler });
  }

  recordReminderSent(success: boolean, handler: string): void {
    this.recorded.push({ type: 'reminderSent', success, handler });
  }

  recordReminderDeleted(handler: string): void {
    this.recorded.push({ type: 'reminderDeleted', handler });
  }

  recordLatency(handler: string, durationMs: number): void {
    this.recorded.push({ type: 'latency', handler, durationMs });
  }

  recordError(handler: string, errorCode: string): void {
    this.recorded.push({ type: 'error', handler, errorCode });
  }

  recordEmailFailure(reason: string): void {
    this.recorded.push({ type: 'emailFailure', reason });
  }

  recordBatchMetrics(handler: string, total: number, successful: number, failed: number): void {
    this.recorded.push({ type: 'batchMetrics', handler, total, successful, failed });
  }

  recordDynamoDBRead(operation: string, itemCount?: number): void {
    this.recorded.push({ type: 'dynamoDBRead', operation, itemCount });
  }

  recordDynamoDBWrite(operation: string, itemCount?: number): void {
    this.recorded.push({ type: 'dynamoDBWrite', operation, itemCount });
  }

  recordDynamoDBThrottle(operation: string, capacityConsumed: number): void {
    this.recorded.push({ type: 'dynamoDBThrottle', operation, capacityConsumed });
  }

  recordDynamoDBLatency(operation: string, durationMs: number): void {
    this.recorded.push({ type: 'dynamoDBLatency', operation, durationMs });
  }

  reset(): void {
    this.recorded = [];
  }
}

export class MockDatabaseService implements IDatabaseService {
  public reminders: Map<string, Reminder> = new Map();
  public calls: MockDatabaseCall[] = [];
  private idCounter = 0;
  public skipValidation: boolean = false;
  public markReminderAsSentShouldFail: boolean = false;

  async createReminder(title: string, scheduledDate: string | number): Promise<Reminder> {
    this.calls.push({ method: 'createReminder', title, scheduledDate });

    const scheduledDateTimestamp =
      typeof scheduledDate === 'number' ? scheduledDate : new Date(scheduledDate).getTime();

    // Validate date is in the future (matching real DynamoDB service behavior)
    if (!this.skipValidation && scheduledDateTimestamp <= Date.now()) {
      throw new ValidationError('Scheduled date must be in the future');
    }

    const reminder: Reminder = {
      id: `mock-${Date.now()}-${this.idCounter++}`,
      title,
      scheduledDate: scheduledDateTimestamp,
      createdAt: Date.now(),
      sent: false,
      status: 'pending',
      processingLock: undefined,
      emailSendRequestId: undefined,
      emailSendRequestedAt: undefined,
      ttl: undefined,
    };

    this.reminders.set(reminder.id, reminder);
    return reminder;
  }

  async getReminder(id: string): Promise<Reminder | null> {
    this.calls.push({ method: 'getReminder', id });
    return this.reminders.get(id) || null;
  }

  async updateReminder(
    id: string,
    updates: { title?: string; scheduledDate?: string | number }
  ): Promise<Reminder> {
    this.calls.push({ method: 'updateReminder', id, updates });

    const reminder = this.reminders.get(id);
    if (!reminder) {
      throw new NotFoundError('Reminder not found');
    }

    if (reminder.sent) {
      throw new ValidationError('Cannot update a reminder that has been sent');
    }

    if (updates.title) reminder.title = updates.title;
    if (updates.scheduledDate !== undefined) {
      const newDateTimestamp =
        typeof updates.scheduledDate === 'number'
          ? updates.scheduledDate
          : new Date(updates.scheduledDate).getTime();
      if (!this.skipValidation && Number.isNaN(newDateTimestamp)) {
        throw new ValidationError('Scheduled date must be a valid date');
      }
      reminder.scheduledDate = newDateTimestamp;
    }

    this.reminders.set(id, reminder);
    return reminder;
  }

  async deleteReminder(id: string): Promise<void> {
    this.calls.push({ method: 'deleteReminder', id });

    if (!this.reminders.has(id)) {
      throw new NotFoundError('Reminder not found');
    }

    this.reminders.delete(id);
  }

  async listReminders(
    limit?: number,
    lastEvaluatedKey?: string,
    sort?: 'asc' | 'desc'
  ): Promise<PaginatedResult<Reminder>> {
    this.calls.push({ method: 'listReminders', limit, lastEvaluatedKey, sort });

    let items = Array.from(this.reminders.values());

    items.sort((a, b) =>
      sort === 'desc' ? b.scheduledDate - a.scheduledDate : a.scheduledDate - b.scheduledDate
    );

    const resultLimit = limit || 20;

    let startIndex = 0;
    if (lastEvaluatedKey) {
      try {
        const decoded = JSON.parse(Buffer.from(lastEvaluatedKey, 'base64').toString());
        startIndex = decoded.index || 0;
      } catch {
        throw new Error('Invalid pagination key');
      }
    }

    const paginatedItems = items.slice(startIndex, startIndex + resultLimit);
    const hasMore = startIndex + resultLimit < items.length;
    const nextCursor = hasMore
      ? Buffer.from(JSON.stringify({ index: startIndex + resultLimit })).toString('base64')
      : undefined;

    return {
      items: paginatedItems,
      hasMore,
      lastEvaluatedKey: nextCursor,
    };
  }

  async getDueReminders(): Promise<Reminder[]> {
    this.calls.push({ method: 'getDueReminders' });

    const now = Date.now();
    return Array.from(this.reminders.values()).filter((reminder) => {
      if (reminder.scheduledDate > now) {
        return false;
      }

      if (reminder.status === 'pending') {
        return true;
      }

      if (reminder.status === 'processing') {
        return !reminder.processingLock || reminder.processingLock < now;
      }

      return false;
    });
  }

  async getOldReminders(daysOld: number): Promise<Reminder[]> {
    this.calls.push({ method: 'getOldReminders', daysOld });

    const cutoff = Date.now() - daysOld * 24 * 60 * 60 * 1000;
    return Array.from(this.reminders.values()).filter(
      (r) => r.scheduledDate < cutoff && r.status === 'sent'
    );
  }

  async recordEmailSendRequest(id: string, requestId: string, requestedAt: number): Promise<void> {
    this.calls.push({ method: 'recordEmailSendRequest', id, requestId, requestedAt });

    const reminder = this.reminders.get(id);
    if (reminder) {
      reminder.emailSendRequestId = requestId;
      reminder.emailSendRequestedAt = requestedAt;
      reminder.status = 'processing';
      this.reminders.set(id, reminder);
    }
  }

  async clearEmailSendRequest(id: string, requestId: string): Promise<void> {
    this.calls.push({ method: 'clearEmailSendRequest', id, requestId });

    const reminder = this.reminders.get(id);
    if (reminder && reminder.emailSendRequestId === requestId) {
      delete reminder.emailSendRequestId;
      delete reminder.emailSendRequestedAt;
      reminder.status = 'pending';
      this.reminders.set(id, reminder);
    }
  }

  async recordEmailSent(id: string, sentAt: number, requestId: string): Promise<void> {
    this.calls.push({ method: 'recordEmailSent', id, sentAt, requestId });

    const reminder = this.reminders.get(id);
    if (reminder && reminder.emailSendRequestId === requestId) {
      reminder.emailSentAt = sentAt;
      delete reminder.emailSendRequestId;
      delete reminder.emailSendRequestedAt;
      this.reminders.set(id, reminder);
    }
  }

  async markReminderAsSent(id: string, scheduledDate: number): Promise<void> {
    this.calls.push({ method: 'markReminderAsSent', id, scheduledDate });

    if (this.markReminderAsSentShouldFail) {
      throw new Error('Database update failed');
    }

    const reminder = this.reminders.get(id);
    if (reminder) {
      reminder.sent = true;
      reminder.status = 'sent';
      delete reminder.processingLock;
      this.reminders.set(id, reminder);
    }
  }

  async acquireProcessingLock(id: string, lockDurationMs: number): Promise<boolean> {
    this.calls.push({ method: 'acquireProcessingLock', id, lockDurationMs });

    const reminder = this.reminders.get(id);
    if (!reminder) return false;

    const now = Date.now();
    if (reminder.processingLock && reminder.processingLock > now) {
      return false; // Lock already held
    }

    reminder.processingLock = now + lockDurationMs;
    reminder.status = 'processing';
    this.reminders.set(id, reminder);
    return true;
  }

  async releaseProcessingLock(id: string): Promise<void> {
    this.calls.push({ method: 'releaseProcessingLock', id });

    const reminder = this.reminders.get(id);
    if (reminder) {
      delete reminder.processingLock;
      if (reminder.status === 'processing') {
        reminder.status = 'pending';
      }
      this.reminders.set(id, reminder);
    }
  }

  reset(): void {
    this.reminders.clear();
    this.calls = [];
    this.idCounter = 0;
    this.skipValidation = false;
    this.markReminderAsSentShouldFail = false;
  }
}

export class MockEmailService implements IEmailService {
  public sentEmails: any[] = [];
  public shouldFail: boolean = false;

  async sendReminderEmail(title: string, scheduledDate: number): Promise<void> {
    if (this.shouldFail) {
      throw new Error('Email sending failed');
    }

    this.sentEmails.push({ title, scheduledDate, sentAt: Date.now() });
  }

  reset(): void {
    this.sentEmails = [];
    this.shouldFail = false;
  }
}
