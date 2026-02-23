import {
  DynamoDBClient,
  PutItemCommand,
  QueryCommand,
  DeleteItemCommand,
  GetItemCommand,
  PutItemCommandInput,
  QueryCommandInput,
  DeleteItemCommandInput,
  GetItemCommandInput,
} from '@aws-sdk/client-dynamodb';
import { ILogger } from './interfaces';
import { CircuitBreaker, globalCircuitBreakerRegistry } from '../utils/circuitBreaker';

export interface FailedReminder {
  id: string;
  originalReminderId: string;
  title: string;
  scheduledDate: number;
  failureReason: string;
  errorCode: string;
  failedAt: number;
  attempts: number;
  lastAttemptTime: number;
}

export class DeadLetterService {
  private tableName: string;
  private readonly listPartitionKey = 'DLQ';
  private circuitBreaker: CircuitBreaker;

  constructor(
    private dynamoClient: DynamoDBClient,
    private logger: ILogger,
    tableName?: string
  ) {
    this.tableName = tableName || process.env.DEAD_LETTER_TABLE || 'reminders-dead-letter-dev';
    this.circuitBreaker = globalCircuitBreakerRegistry.getOrCreate('DynamoDB-DLQ', {
      failureThreshold: 5,
      successThreshold: 3,
      timeout: 30000,
    });
  }

  async storeFailedReminder(
    reminderId: string,
    title: string,
    scheduledDate: number,
    reason: string,
    errorCode: string,
    attempts: number = 1
  ): Promise<void> {
    const dlqId = `dlq-${reminderId}-${Date.now()}`;
    const now = Date.now();

    const params: PutItemCommandInput = {
      TableName: this.tableName,
      Item: {
        id: { S: dlqId },
        pk: { S: this.listPartitionKey },
        originalReminderId: { S: reminderId },
        title: { S: title },
        scheduledDate: { N: scheduledDate.toString() },
        failureReason: { S: reason },
        errorCode: { S: errorCode },
        failedAt: { N: now.toString() },
        attempts: { N: attempts.toString() },
        lastAttemptTime: { N: now.toString() },
        // TTL: keep for 30 days (2592000 seconds)
        ttl: { N: (Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60).toString() },
      },
    };

    try {
      await this.circuitBreaker.execute(() => this.dynamoClient.send(new PutItemCommand(params)));
      this.logger.info('Stored failed reminder in dead letter queue', {
        reminderId,
        dlqId,
        errorCode,
      });
    } catch (error) {
      this.logger.error('Failed to store in dead letter queue', error, {
        reminderId,
        reason,
      });
      throw error;
    }
  }

  async getFailedReminderRecords(originalReminderId: string): Promise<FailedReminder[]> {
    const params: QueryCommandInput = {
      TableName: this.tableName,
      IndexName: 'OriginalReminderIdIndex',
      KeyConditionExpression: 'originalReminderId = :reminderId',
      ExpressionAttributeValues: {
        ':reminderId': { S: originalReminderId },
      },
    };

    try {
      const result = await this.circuitBreaker.execute(() =>
        this.dynamoClient.send(new QueryCommand(params))
      );

      if (!result.Items) {
        return [];
      }

      return result.Items.map((item) => this.mapDynamoDBItemToFailedReminder(item));
    } catch (error) {
      this.logger.error('Failed to query dead letter queue', error, {
        originalReminderId,
      });
      throw error;
    }
  }

  async getAllFailedReminders(limit: number = 100): Promise<{
    items: FailedReminder[];
    lastEvaluatedKey?: Record<string, any>;
  }> {
    const params: QueryCommandInput = {
      TableName: this.tableName,
      IndexName: 'FailedAtIndex',
      KeyConditionExpression: '#pk = :pk',
      ExpressionAttributeNames: {
        '#pk': 'pk',
      },
      ExpressionAttributeValues: {
        ':pk': { S: this.listPartitionKey },
      },
      Limit: limit,
    };

    try {
      const result = await this.circuitBreaker.execute(() =>
        this.dynamoClient.send(new QueryCommand(params))
      );

      return {
        items: result.Items
          ? result.Items.map((item) => this.mapDynamoDBItemToFailedReminder(item))
          : [],
        lastEvaluatedKey: result.LastEvaluatedKey,
      };
    } catch (error) {
      this.logger.error('Failed to list dead letter queue', error);
      throw error;
    }
  }

  async deleteFailedReminder(dlqId: string): Promise<void> {
    const params: DeleteItemCommandInput = {
      TableName: this.tableName,
      Key: {
        id: { S: dlqId },
      },
    };

    try {
      await this.circuitBreaker.execute(() =>
        this.dynamoClient.send(new DeleteItemCommand(params))
      );
      this.logger.info('Deleted failed reminder record from dead letter queue', { dlqId });
    } catch (error) {
      this.logger.error('Failed to delete from dead letter queue', error, { dlqId });
      throw error;
    }
  }

  async retryFailedReminder(
    dlqId: string,
    storeToMainQueue: (id: string, title: string, date: string) => Promise<void>
  ): Promise<void> {
    const params: GetItemCommandInput = {
      TableName: this.tableName,
      Key: {
        id: { S: dlqId },
      },
    };

    let result;
    try {
      result = await this.circuitBreaker.execute(() =>
        this.dynamoClient.send(new GetItemCommand(params))
      );
    } catch (error) {
      this.logger.error('Failed to fetch failed reminder from DLQ', error, { dlqId });
      throw error;
    }

    if (!result.Item) {
      throw new Error(`Failed reminder not found: ${dlqId}`);
    }

    let record: FailedReminder;
    try {
      record = this.mapDynamoDBItemToFailedReminder(result.Item);
    } catch (mappingError) {
      this.logger.error('Failed to map DLQ item to failed reminder', mappingError, { dlqId });
      throw mappingError;
    }

    try {
      await storeToMainQueue(
        record.originalReminderId,
        record.title,
        new Date(record.scheduledDate).toISOString()
      );

      await this.deleteFailedReminder(dlqId);

      this.logger.info('Retried failed reminder', {
        originalReminderId: record.originalReminderId,
        dlqId,
      });
    } catch (error) {
      this.logger.error('Failed to retry failed reminder', error, { dlqId });
      throw error;
    }
  }

  private mapDynamoDBItemToFailedReminder(item: Record<string, any>): FailedReminder {
    if (!item.id?.S) {
      throw new Error('Invalid DynamoDB item: missing or invalid id');
    }
    if (!item.originalReminderId?.S) {
      throw new Error('Invalid DynamoDB item: missing or invalid originalReminderId');
    }
    if (!item.title?.S) {
      throw new Error('Invalid DynamoDB item: missing or invalid title');
    }
    if (!item.scheduledDate?.N) {
      throw new Error('Invalid DynamoDB item: missing or invalid scheduledDate');
    }
    if (!item.failureReason?.S) {
      throw new Error('Invalid DynamoDB item: missing or invalid failureReason');
    }
    if (!item.errorCode?.S) {
      throw new Error('Invalid DynamoDB item: missing or invalid errorCode');
    }
    if (!item.failedAt?.N) {
      throw new Error('Invalid DynamoDB item: missing or invalid failedAt');
    }
    if (!item.attempts?.N) {
      throw new Error('Invalid DynamoDB item: missing or invalid attempts');
    }
    if (!item.lastAttemptTime?.N) {
      throw new Error('Invalid DynamoDB item: missing or invalid lastAttemptTime');
    }

    return {
      id: item.id.S,
      originalReminderId: item.originalReminderId.S,
      title: item.title.S,
      scheduledDate: parseInt(item.scheduledDate.N, 10),
      failureReason: item.failureReason.S,
      errorCode: item.errorCode.S,
      failedAt: parseInt(item.failedAt.N, 10),
      attempts: parseInt(item.attempts.N, 10),
      lastAttemptTime: parseInt(item.lastAttemptTime.N, 10),
    };
  }
}
