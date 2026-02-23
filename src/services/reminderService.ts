import {
  IReminderService,
  IDatabaseService,
  IEmailService,
  ILogger,
  IMetrics,
  Reminder,
  PaginatedResult,
} from './interfaces';
import { getAWSErrorType } from '../utils/awsErrors';
import { DeadLetterService } from './deadLetterService';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { withConditionalRetry } from '../utils/retry';

export class ReminderService implements IReminderService {
  private deadLetterService: DeadLetterService;

  constructor(
    private db: IDatabaseService,
    private email: IEmailService,
    private logger: ILogger,
    private metrics: IMetrics,
    dynamoClient?: DynamoDBClient
  ) {
    this.deadLetterService = new DeadLetterService(dynamoClient || new DynamoDBClient({}), logger);
  }

  async createReminder(title: string, date: string | number): Promise<Reminder> {
    this.logger.info('Creating reminder', { title, date });

    try {
      const reminder = await this.db.createReminder(title, date);
      this.metrics.recordReminderCreated('ReminderService');

      this.logger.info('Reminder created successfully', { reminderId: reminder.id });
      return reminder;
    } catch (error) {
      this.logger.error('Error creating reminder', error, { title });
      throw error;
    }
  }

  async updateReminder(
    id: string,
    updates: { title?: string; date?: string | number }
  ): Promise<Reminder> {
    this.logger.info('Updating reminder', { id, updates });

    try {
      const reminder = await this.db.updateReminder(id, {
        title: updates.title,
        scheduledDate: updates.date,
      });

      this.logger.info('Reminder updated successfully', { reminderId: id });
      return reminder;
    } catch (error) {
      this.logger.error('Error updating reminder', error, { id });
      throw error;
    }
  }

  async deleteReminder(id: string): Promise<void> {
    this.logger.info('Deleting reminder', { id });

    try {
      await this.db.deleteReminder(id);
      this.metrics.recordReminderDeleted('ReminderService');

      this.logger.info('Reminder deleted successfully', { id });
    } catch (error) {
      this.logger.error('Error deleting reminder', error, { id });
      throw error;
    }
  }

  async listReminders(
    limit?: number,
    lastEvaluatedKey?: string,
    sort?: 'asc' | 'desc'
  ): Promise<PaginatedResult<Reminder>> {
    this.logger.info('Listing reminders', { limit, sort, hasLastKey: !!lastEvaluatedKey });

    try {
      const result = await this.db.listReminders(limit, lastEvaluatedKey, sort);
      this.logger.info('Reminders listed', { count: result.items.length, hasMore: result.hasMore });
      return result;
    } catch (error) {
      this.logger.error('Error listing reminders', error);
      throw error;
    }
  }

  async processDueReminders(): Promise<{ successful: number; failed: number; skipped: number }> {
    this.logger.info('Processing due reminders');

    try {
      const dueReminders = await this.db.getDueReminders();
      this.logger.info(`Found ${dueReminders.length} due reminders`);

      if (dueReminders.length === 0) {
        this.logger.info('No due reminders to process');
        return { successful: 0, failed: 0, skipped: 0 };
      }

      const concurrency = Math.max(1, parseInt(process.env.SES_SEND_CONCURRENCY || '5', 10));

      const processReminder = async (reminder: Reminder) => {
        let emailSent = false;
        let emailRecorded = false;
        let markedAsSent = false;
        let lockAcquired = false;
        let sendRequestId: string | null = null;
        try {
          // simple lock to avoid duplicate sends if multiple lambdas run at once
          lockAcquired = await this.db.acquireProcessingLock(reminder.id, 600000);

          if (!lockAcquired) {
            this.logger.info(`Skipping reminder - lock held by another process`, {
              reminderId: reminder.id,
            });
            return { success: true, skipped: true };
          }

          if (reminder.emailSentAt) {
            await withConditionalRetry(() =>
              this.db.markReminderAsSent(reminder.id, reminder.scheduledDate)
            );
            markedAsSent = true;

            this.logger.info(`Finalized reminder previously emailed`, {
              reminderId: reminder.id,
              title: reminder.title,
            });

            return { success: true, skipped: false };
          }

          if (reminder.emailSendRequestId) {
            this.logger.warn('Found in-flight email send request; reconciling without re-send', {
              reminderId: reminder.id,
              requestId: reminder.emailSendRequestId,
              requestedAt: reminder.emailSendRequestedAt,
            });

            await withConditionalRetry(() =>
              this.db.recordEmailSent(
                reminder.id,
                Date.now(),
                reminder.emailSendRequestId as string
              )
            );
            emailRecorded = true;

            await withConditionalRetry(() =>
              this.db.markReminderAsSent(reminder.id, reminder.scheduledDate)
            );
            markedAsSent = true;

            this.logger.info(`Finalized reminder with existing send request`, {
              reminderId: reminder.id,
              title: reminder.title,
            });

            return { success: true, skipped: false };
          }

          const requestId = `send-${reminder.id}-${Date.now()}`;
          sendRequestId = requestId;
          await withConditionalRetry(() =>
            this.db.recordEmailSendRequest(reminder.id, requestId, Date.now())
          );

          await this.email.sendReminderEmail(reminder.title, reminder.scheduledDate);
          emailSent = true;

          await withConditionalRetry(() =>
            this.db.recordEmailSent(reminder.id, Date.now(), requestId)
          );
          emailRecorded = true;

          await withConditionalRetry(() =>
            this.db.markReminderAsSent(reminder.id, reminder.scheduledDate)
          );
          markedAsSent = true;

          this.logger.info(`Successfully processed reminder`, {
            reminderId: reminder.id,
            title: reminder.title,
          });

          return { success: true, skipped: false };
        } catch (error) {
          this.logger.error(`Failed to process reminder`, error, {
            reminderId: reminder.id,
            title: reminder.title,
          });

          if (emailSent === false && sendRequestId) {
            try {
              await this.db.clearEmailSendRequest(reminder.id, sendRequestId);
            } catch (clearError) {
              this.logger.warn('Failed to clear email send request after error', {
                reminderId: reminder.id,
              });
            }
          }

          try {
            const errorType = getAWSErrorType(error);
            const errorMsg = error instanceof Error ? error.message : 'UNKNOWN_ERROR';

            try {
              await this.deadLetterService.storeFailedReminder(
                reminder.id,
                reminder.title,
                reminder.scheduledDate,
                errorMsg,
                errorType,
                1
              );

              this.logger.info(`Stored failed reminder in DLQ`, {
                reminderId: reminder.id,
                errorType,
              });
            } catch (dlqError) {
              this.logger.error(`Failed to store in dead letter queue`, dlqError, {
                reminderId: reminder.id,
              });
              throw dlqError;
            }
          } catch (databaseError) {
            this.logger.error(`Failed to handle reminder error`, databaseError, {
              reminderId: reminder.id,
            });
          }

          this.metrics.recordError(
            'processDueReminders',
            error instanceof Error ? error.message : 'UNKNOWN_ERROR'
          );

          return { success: false, skipped: false };
        } finally {
          if (lockAcquired && !markedAsSent && !emailSent) {
            try {
              await this.db.releaseProcessingLock(reminder.id);
            } catch (unlockError) {
              // Log but don't re-throw: lock release failures are infrastructure issues,
              // not reminder processing failures. Don't let them mask successful operations.
              this.logger.error(`Failed to release lock`, unlockError, { reminderId: reminder.id });
            }
          }
          if (lockAcquired && emailSent && !emailRecorded) {
            this.logger.warn('Email sent but failed to persist send marker; lock retained', {
              reminderId: reminder.id,
            });
          }
        }
      };

      const results: Array<{ success: boolean; skipped: boolean }> = [];
      for (let i = 0; i < dueReminders.length; i += concurrency) {
        const batch = dueReminders.slice(i, i + concurrency);
        const batchResults = await Promise.all(batch.map(processReminder));
        results.push(...batchResults);
      }
      const successful = results.filter((r) => r.success && !r.skipped).length;
      const failed = results.filter((r) => !r.success).length;
      const skipped = results.filter((r) => r.skipped).length;

      this.metrics.recordBatchMetrics(
        'processDueReminders',
        dueReminders.length,
        successful,
        failed
      );

      this.logger.info(
        `Processed ${dueReminders.length} reminders: ${successful} successful, ${failed} failed, ${skipped} skipped`
      );

      return { successful, failed, skipped };
    } catch (error) {
      this.logger.error('Error processing reminders', error);
      this.metrics.recordError('processDueReminders', 'HANDLER_ERROR');
      throw error;
    }
  }

  async cleanupOldReminders(daysOld: number = 0): Promise<{ deleted: number; failed: number }> {
    this.logger.info('Cleaning up old reminders', { daysOld });

    try {
      const oldReminders = await this.db.getOldReminders(daysOld);
      this.logger.info(`Found ${oldReminders.length} old reminders to clean up`);

      if (oldReminders.length === 0) {
        this.logger.info('No old reminders to clean up');
        return { deleted: 0, failed: 0 };
      }

      // Process deletions concurrently
      const deletionPromises = oldReminders.map(async (reminder) => {
        try {
          await this.db.deleteReminder(reminder.id);
          this.logger.info(`Successfully deleted old reminder`, { reminderId: reminder.id });
          return { success: true };
        } catch (error) {
          this.logger.error(`Failed to delete reminder`, error, { reminderId: reminder.id });
          this.metrics.recordError(
            'cleanupOldReminders',
            error instanceof Error ? error.message : 'UNKNOWN_ERROR'
          );
          return { success: false };
        }
      });

      const results = await Promise.all(deletionPromises);
      const deleted = results.filter((r) => r.success).length;
      const failed = results.filter((r) => !r.success).length;

      this.metrics.recordBatchMetrics('cleanupOldReminders', oldReminders.length, deleted, failed);

      this.logger.info(`Cleanup completed: ${deleted} successful, ${failed} failed`);

      return { deleted, failed };
    } catch (error) {
      this.logger.error('Error cleaning up reminders', error);
      this.metrics.recordError('cleanupOldReminders', 'HANDLER_ERROR');
      throw error;
    }
  }
}
