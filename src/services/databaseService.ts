import {
  DynamoDBClient,
  PutItemCommand,
  GetItemCommand,
  DeleteItemCommand,
  QueryCommand,
  UpdateItemCommand,
  PutItemCommandInput,
  UpdateItemCommandInput,
  GetItemCommandInput,
  DeleteItemCommandInput,
  QueryCommandInput,
  ConditionalCheckFailedException,
} from '@aws-sdk/client-dynamodb';
import { v4 as uuidv4 } from 'uuid';
import { IDatabaseService, Reminder, PaginatedResult, IMetrics } from './interfaces';
import { ValidationError, NotFoundError } from '../utils/errors';
import { CircuitBreaker, globalCircuitBreakerRegistry } from '../utils/circuitBreaker';

export class DynamoDBService implements IDatabaseService {
  private tableName: string;
  private circuitBreaker: CircuitBreaker;
  private readonly listPartitionKey = 'REMINDER';
  // DynamoDB index names - configurable via environment variables
  private readonly allRemindersIndexName: string;
  private readonly statusScheduledDateIndexName: string;

  constructor(
    private client: DynamoDBClient,
    tableName?: string,
    private metrics?: IMetrics
  ) {
    this.tableName = tableName || process.env.REMINDERS_TABLE || 'reminders-dev';
    this.allRemindersIndexName = process.env.ALL_REMINDERS_INDEX_NAME || 'AllRemindersIndex';
    this.statusScheduledDateIndexName =
      process.env.STATUS_SCHEDULED_DATE_INDEX_NAME || 'StatusScheduledDateIndex';

    this.circuitBreaker = globalCircuitBreakerRegistry.getOrCreate('DynamoDB', {
      failureThreshold: 5,
      successThreshold: 3,
      timeout: 30000,
    });
  }

  async createReminder(title: string, scheduledDate: string | number): Promise<Reminder> {
    const id = uuidv4();
    const scheduledDateTimestamp =
      typeof scheduledDate === 'number' ? scheduledDate : new Date(scheduledDate).getTime();

    if (Number.isNaN(scheduledDateTimestamp)) {
      throw new ValidationError('Scheduled date must be a valid date');
    }

    if (scheduledDateTimestamp <= Date.now()) {
      throw new ValidationError('Scheduled date must be in the future');
    }

    const reminder: Reminder = {
      id,
      title,
      scheduledDate: scheduledDateTimestamp,
      createdAt: Date.now(),
      sent: false,
      status: 'pending',
    };

    const params: PutItemCommandInput = {
      TableName: this.tableName,
      Item: {
        id: { S: reminder.id },
        pk: { S: this.listPartitionKey },
        title: { S: reminder.title },
        scheduledDate: { N: reminder.scheduledDate.toString() },
        createdAt: { N: reminder.createdAt.toString() },
        sent: { N: '0' },
        status: { S: 'pending' },
      },
    };

    await this.circuitBreaker.execute(() => this.client.send(new PutItemCommand(params)));
    this.metrics?.recordDynamoDBWrite('createReminder', 1);
    return reminder;
  }

  async getReminder(id: string): Promise<Reminder | null> {
    const params: GetItemCommandInput = {
      TableName: this.tableName,
      Key: {
        id: { S: id },
      },
    };

    const result = await this.circuitBreaker.execute(() =>
      this.client.send(new GetItemCommand(params))
    );

    this.metrics?.recordDynamoDBRead('getReminder', result.Item ? 1 : 0);

    if (!result.Item) {
      return null;
    }

    return this.mapDynamoDBItemToReminder(result.Item);
  }

  async updateReminder(
    id: string,
    updates: { title?: string; scheduledDate?: string | number }
  ): Promise<Reminder> {
    const existingReminder = await this.getReminder(id);
    if (!existingReminder) {
      throw new NotFoundError('Reminder not found');
    }

    if (existingReminder.sent) {
      throw new ValidationError('Cannot update a reminder that has been sent');
    }

    const updateParts: string[] = [];
    const expressionValues: Record<string, any> = {};

    if (updates.title !== undefined) {
      updateParts.push('title = :title');
      expressionValues[':title'] = { S: updates.title };
    }

    if (updates.scheduledDate !== undefined) {
      const newDateTimestamp =
        typeof updates.scheduledDate === 'number'
          ? updates.scheduledDate
          : new Date(updates.scheduledDate).getTime();
      if (Number.isNaN(newDateTimestamp)) {
        throw new ValidationError('Scheduled date must be a valid date');
      }
      if (newDateTimestamp <= Date.now()) {
        throw new ValidationError('Scheduled date must be in the future');
      }
      updateParts.push('scheduledDate = :scheduledDate');
      expressionValues[':scheduledDate'] = { N: newDateTimestamp.toString() };
    }

    if (updateParts.length === 0) {
      return existingReminder;
    }

    const updateParams: UpdateItemCommandInput = {
      TableName: this.tableName,
      Key: {
        id: { S: id },
      },
      UpdateExpression: `SET ${updateParts.join(', ')}`,
      ExpressionAttributeValues: expressionValues,
      ReturnValues: 'ALL_NEW',
    };

    const result = await this.circuitBreaker.execute(() =>
      this.client.send(new UpdateItemCommand(updateParams))
    );

    if (!result.Attributes) {
      throw new Error('Failed to update reminder');
    }

    return this.mapDynamoDBItemToReminder(result.Attributes);
  }

  async deleteReminder(id: string): Promise<void> {
    const reminder = await this.getReminder(id);
    if (!reminder) {
      throw new NotFoundError('Reminder not found');
    }

    const deleteParams: DeleteItemCommandInput = {
      TableName: this.tableName,
      Key: {
        id: { S: id },
      },
    };

    await this.circuitBreaker.execute(() => this.client.send(new DeleteItemCommand(deleteParams)));
    this.metrics?.recordDynamoDBWrite('deleteReminder', 1);
  }

  async listReminders(
    limit: number = 20,
    lastEvaluatedKey?: string,
    sort?: 'asc' | 'desc'
  ): Promise<PaginatedResult<Reminder>> {
    let exclusiveStartKey: Record<string, any> | undefined;
    if (lastEvaluatedKey) {
      try {
        exclusiveStartKey = JSON.parse(Buffer.from(lastEvaluatedKey, 'base64').toString());
      } catch {
        throw new ValidationError('Invalid pagination key');
      }
    }

    const scanForward = sort === 'desc' ? false : true;

    const params: QueryCommandInput = {
      TableName: this.tableName,
      IndexName: this.allRemindersIndexName,
      KeyConditionExpression: '#pk = :pk',
      ExpressionAttributeNames: {
        '#pk': 'pk',
      },
      ExpressionAttributeValues: {
        ':pk': { S: this.listPartitionKey },
      },
      Limit: limit,
      ScanIndexForward: scanForward,
      ExclusiveStartKey: exclusiveStartKey,
    };

    const result = await this.circuitBreaker.execute(() =>
      this.client.send(new QueryCommand(params))
    );

    const items = result.Items
      ? result.Items.map((item) => this.mapDynamoDBItemToReminder(item))
      : [];
    this.metrics?.recordDynamoDBRead('listReminders', items.length);

    const nextKey = result.LastEvaluatedKey
      ? Buffer.from(JSON.stringify(result.LastEvaluatedKey)).toString('base64')
      : undefined;

    return {
      items,
      lastEvaluatedKey: nextKey,
      hasMore: !!result.LastEvaluatedKey,
    };
  }

  async getDueReminders(): Promise<Reminder[]> {
    const now = Date.now();

    const pendingParams: QueryCommandInput = {
      TableName: this.tableName,
      IndexName: this.statusScheduledDateIndexName,
      KeyConditionExpression: '#status = :status AND scheduledDate <= :now',
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      ExpressionAttributeValues: {
        ':status': { S: 'pending' },
        ':now': { N: now.toString() },
      },
    };

    const processingParams: QueryCommandInput = {
      TableName: this.tableName,
      IndexName: this.statusScheduledDateIndexName,
      KeyConditionExpression: '#status = :status AND scheduledDate <= :now',
      FilterExpression: 'attribute_not_exists(processingLock) OR processingLock < :now',
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      ExpressionAttributeValues: {
        ':status': { S: 'processing' },
        ':now': { N: now.toString() },
      },
    };

    const [pendingResult, processingResult] = await Promise.all([
      this.circuitBreaker.execute(() => this.client.send(new QueryCommand(pendingParams))),
      this.circuitBreaker.execute(() => this.client.send(new QueryCommand(processingParams))),
    ]);

    const items = [...(pendingResult.Items || []), ...(processingResult.Items || [])];
    if (items.length === 0) {
      return [];
    }

    const reminders = items.map((item) => this.mapDynamoDBItemToReminder(item));
    const uniqueById = new Map<string, Reminder>();
    reminders.forEach((reminder) => uniqueById.set(reminder.id, reminder));

    return Array.from(uniqueById.values());
  }

  async getOldReminders(daysOld: number = 7): Promise<Reminder[]> {
    const cutoffDate = Date.now() - daysOld * 24 * 60 * 60 * 1000;

    const params: QueryCommandInput = {
      TableName: this.tableName,
      IndexName: this.statusScheduledDateIndexName,
      KeyConditionExpression: '#status = :status AND scheduledDate < :cutoffDate',
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      ExpressionAttributeValues: {
        ':status': { S: 'sent' },
        ':cutoffDate': { N: cutoffDate.toString() },
      },
    };

    const result = await this.circuitBreaker.execute(() =>
      this.client.send(new QueryCommand(params))
    );

    if (!result.Items) {
      return [];
    }

    return result.Items.map((item) => this.mapDynamoDBItemToReminder(item));
  }

  async recordEmailSendRequest(id: string, requestId: string, requestedAt: number): Promise<void> {
    const updateParams: UpdateItemCommandInput = {
      TableName: this.tableName,
      Key: {
        id: { S: id },
      },
      UpdateExpression:
        'SET emailSendRequestId = :requestId, emailSendRequestedAt = :requestedAt, #status = :sending',
      ConditionExpression:
        'attribute_not_exists(emailSendRequestId) AND attribute_not_exists(emailSentAt)',
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      ExpressionAttributeValues: {
        ':requestId': { S: requestId },
        ':requestedAt': { N: requestedAt.toString() },
        ':sending': { S: 'processing' },
      },
    };

    await this.circuitBreaker.execute(() => this.client.send(new UpdateItemCommand(updateParams)));
  }

  async clearEmailSendRequest(id: string, requestId: string): Promise<void> {
    const updateParams: UpdateItemCommandInput = {
      TableName: this.tableName,
      Key: {
        id: { S: id },
      },
      UpdateExpression: 'REMOVE emailSendRequestId, emailSendRequestedAt SET #status = :pending',
      ConditionExpression: 'emailSendRequestId = :requestId',
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      ExpressionAttributeValues: {
        ':requestId': { S: requestId },
        ':pending': { S: 'pending' },
      },
    };

    await this.circuitBreaker.execute(() => this.client.send(new UpdateItemCommand(updateParams)));
  }

  async recordEmailSent(id: string, sentAt: number, requestId: string): Promise<void> {
    const updateParams: UpdateItemCommandInput = {
      TableName: this.tableName,
      Key: {
        id: { S: id },
      },
      UpdateExpression:
        'SET emailSentAt = :emailSentAt REMOVE emailSendRequestId, emailSendRequestedAt',
      ConditionExpression: 'emailSendRequestId = :requestId',
      ExpressionAttributeValues: {
        ':emailSentAt': { N: sentAt.toString() },
        ':requestId': { S: requestId },
      },
    };

    await this.circuitBreaker.execute(() => this.client.send(new UpdateItemCommand(updateParams)));
  }

  async markReminderAsSent(id: string, scheduledDate: number): Promise<void> {
    // Make the record eligible for TTL cleanup shortly after the scheduled date
    const ttl = Math.floor(scheduledDate / 1000);

    const updateParams: UpdateItemCommandInput = {
      TableName: this.tableName,
      Key: {
        id: { S: id },
      },
      UpdateExpression:
        'SET sent = :sent, #status = :status, #ttl = :ttl REMOVE processingLock, emailSendRequestId, emailSendRequestedAt',
      ExpressionAttributeNames: {
        '#status': 'status',
        '#ttl': 'ttl',
      },
      ExpressionAttributeValues: {
        ':sent': { N: '1' },
        ':status': { S: 'sent' },
        ':ttl': { N: ttl.toString() },
      },
    };

    await this.circuitBreaker.execute(() => this.client.send(new UpdateItemCommand(updateParams)));
  }

  async acquireProcessingLock(id: string, lockDurationMs: number = 120000): Promise<boolean> {
    const now = Date.now();
    const lockExpiry = now + lockDurationMs;

    try {
      const updateParams: UpdateItemCommandInput = {
        TableName: this.tableName,
        Key: {
          id: { S: id },
        },
        UpdateExpression: 'SET processingLock = :lockExpiry, #status = :processing',
        ConditionExpression: 'attribute_not_exists(processingLock) OR processingLock < :now',
        ExpressionAttributeNames: {
          '#status': 'status',
        },
        ExpressionAttributeValues: {
          ':lockExpiry': { N: lockExpiry.toString() },
          ':now': { N: now.toString() },
          ':processing': { S: 'processing' },
        },
      };

      await this.circuitBreaker.execute(() =>
        this.client.send(new UpdateItemCommand(updateParams))
      );
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        // Lock already held by another process
        return false;
      }
      throw error;
    }
  }

  async releaseProcessingLock(id: string): Promise<void> {
    const updateParams: UpdateItemCommandInput = {
      TableName: this.tableName,
      Key: {
        id: { S: id },
      },
      UpdateExpression: 'REMOVE processingLock SET #status = :pending',
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      ExpressionAttributeValues: {
        ':pending': { S: 'pending' },
      },
    };

    await this.circuitBreaker.execute(() => this.client.send(new UpdateItemCommand(updateParams)));
  }

  private mapDynamoDBItemToReminder(item: Record<string, any>): Reminder {
    if (!item.id?.S) {
      throw new Error('Invalid DynamoDB item: missing or invalid id');
    }
    if (!item.pk?.S) {
      throw new Error('Invalid DynamoDB item: missing or invalid pk (data integrity issue)');
    }
    if (!item.title?.S) {
      throw new Error('Invalid DynamoDB item: missing or invalid title');
    }
    if (!item.scheduledDate?.N) {
      throw new Error('Invalid DynamoDB item: missing or invalid scheduledDate');
    }
    if (!item.createdAt?.N) {
      throw new Error('Invalid DynamoDB item: missing or invalid createdAt');
    }

    const scheduledDateNum = parseInt(item.scheduledDate.N, 10);
    const createdAtNum = parseInt(item.createdAt.N, 10);

    if (Number.isNaN(scheduledDateNum) || Number.isNaN(createdAtNum)) {
      throw new Error('Invalid DynamoDB item: scheduledDate or createdAt is not a valid number');
    }

    return {
      id: item.id.S,
      title: item.title.S,
      scheduledDate: scheduledDateNum,
      createdAt: createdAtNum,
      sent: item.sent?.N ? parseInt(item.sent.N, 10) === 1 : false,
      status: item.status?.S || 'pending',
      processingLock: item.processingLock?.N ? parseInt(item.processingLock.N, 10) : undefined,
      emailSendRequestId: item.emailSendRequestId?.S,
      emailSendRequestedAt: item.emailSendRequestedAt?.N
        ? parseInt(item.emailSendRequestedAt.N, 10)
        : undefined,
      emailSentAt: item.emailSentAt?.N ? parseInt(item.emailSentAt.N, 10) : undefined,
      ttl: item.ttl?.N ? parseInt(item.ttl.N, 10) : undefined,
    };
  }
}
