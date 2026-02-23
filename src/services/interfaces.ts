/**
 * Service interfaces defining contracts for business logic dependencies
 */

export interface Reminder {
  id: string;
  title: string;
  scheduledDate: number;
  createdAt: number;
  sent: boolean;
  status: 'pending' | 'processing' | 'sent';
  processingLock?: number;
  emailSendRequestId?: string;
  emailSendRequestedAt?: number;
  emailSentAt?: number;
  ttl?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  lastEvaluatedKey?: string;
  hasMore: boolean;
}

/**
 * Database service interface - abstracts data persistence
 */
export interface IDatabaseService {
  createReminder(title: string, scheduledDate: string | number): Promise<Reminder>;
  getReminder(id: string): Promise<Reminder | null>;
  updateReminder(
    id: string,
    updates: { title?: string; scheduledDate?: string | number }
  ): Promise<Reminder>;
  deleteReminder(id: string): Promise<void>;
  listReminders(
    limit?: number,
    lastEvaluatedKey?: string,
    sort?: 'asc' | 'desc'
  ): Promise<PaginatedResult<Reminder>>;
  getDueReminders(): Promise<Reminder[]>;
  getOldReminders(daysOld: number): Promise<Reminder[]>;
  recordEmailSendRequest(id: string, requestId: string, requestedAt: number): Promise<void>;
  clearEmailSendRequest(id: string, requestId: string): Promise<void>;
  recordEmailSent(id: string, sentAt: number, requestId: string): Promise<void>;
  markReminderAsSent(id: string, scheduledDate: number): Promise<void>;
  acquireProcessingLock(id: string, lockDurationMs: number): Promise<boolean>;
  releaseProcessingLock(id: string): Promise<void>;
}

/**
 * Email service interface - abstracts email sending
 */
export interface IEmailService {
  sendReminderEmail(title: string, scheduledDate: number): Promise<void>;
}

/**
 * Logger interface - abstracts logging
 */
export interface ILogger {
  setContext(context: Record<string, any>): void;
  clearContext(): void;
  info(message: string, data?: any): void;
  error(message: string, error?: any, data?: any): void;
  warn(message: string, data?: any): void;
  debug(message: string, data?: any): void;
}

/**
 * Metrics interface - abstracts metrics emission
 */
export interface IMetrics {
  recordReminderCreated(handler: string): void;
  recordReminderSent(success: boolean, handler: string): void;
  recordReminderDeleted(handler: string): void;
  recordLatency(handler: string, durationMs: number): void;
  recordError(handler: string, errorCode: string): void;
  recordEmailFailure(reason: string): void;
  recordBatchMetrics(handler: string, total: number, successful: number, failed: number): void;
  recordDynamoDBRead(operation: string, itemCount?: number): void;
  recordDynamoDBWrite(operation: string, itemCount?: number): void;
  recordDynamoDBThrottle(operation: string, capacityConsumed: number): void;
  recordDynamoDBLatency(operation: string, durationMs: number): void;
}

export interface IReminderService {
  createReminder(title: string, date: string | number): Promise<Reminder>;
  updateReminder(
    id: string,
    updates: { title?: string; date?: string | number }
  ): Promise<Reminder>;
  deleteReminder(id: string): Promise<void>;
  listReminders(
    limit?: number,
    lastEvaluatedKey?: string,
    sort?: 'asc' | 'desc'
  ): Promise<PaginatedResult<Reminder>>;
  processDueReminders(): Promise<{ successful: number; failed: number; skipped: number }>;
  cleanupOldReminders(daysOld?: number): Promise<{ deleted: number; failed: number }>;
}
