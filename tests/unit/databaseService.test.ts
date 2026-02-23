import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import {
  PutItemCommand,
  GetItemCommand,
  UpdateItemCommand,
  DeleteItemCommand,
  QueryCommand,
  PutItemCommandInput,
  QueryCommandInput,
  UpdateItemCommandInput,
  ConditionalCheckFailedException,
} from '@aws-sdk/client-dynamodb';
import { DynamoDBService } from '../../src/services/databaseService';
import { ValidationError, NotFoundError } from '../../src/utils/errors';
import { MockMetrics } from '../helpers/mocks';
import { globalCircuitBreakerRegistry } from '../../src/utils/circuitBreaker';

const dynamoMock = mockClient(DynamoDBClient);

describe('DynamoDBService', () => {
  let service: DynamoDBService;
  const testTableName = 'test-reminders';

  beforeEach(() => {
    dynamoMock.reset();
    globalCircuitBreakerRegistry.resetAll();
    const client = new DynamoDBClient({});
    service = new DynamoDBService(client, testTableName);
  });

  describe('createReminder', () => {
    it('should create a reminder successfully', async () => {
      dynamoMock.on(PutItemCommand).resolves({});

      const futureDate = new Date(Date.now() + 86400000).toISOString();
      const result = await service.createReminder('Test Reminder', futureDate);

      expect(result).toBeDefined();
      expect(result.id).toBeDefined();
      expect(result.title).toBe('Test Reminder');
      expect(result.status).toBe('pending');
      expect(result.sent).toBe(false);
      expect(dynamoMock.calls()).toHaveLength(1);
    });

    it('should reject past dates', async () => {
      const pastDate = new Date(Date.now() - 86400000).toISOString();

      await expect(service.createReminder('Test', pastDate)).rejects.toThrow(ValidationError);
      await expect(service.createReminder('Test', pastDate)).rejects.toThrow(
        'Scheduled date must be in the future'
      );
    });

    it('should reject invalid dates', async () => {
      await expect(service.createReminder('Test', 'not-a-date')).rejects.toThrow(ValidationError);
      await expect(service.createReminder('Test', 'not-a-date')).rejects.toThrow(
        'Scheduled date must be a valid date'
      );
    });

    it('should include status in created item', async () => {
      dynamoMock.on(PutItemCommand).resolves({});

      const futureDate = new Date(Date.now() + 86400000).toISOString();
      await service.createReminder('Test', futureDate);

      const putCall = dynamoMock.call(0);
      const input = putCall.args[0].input as PutItemCommandInput;
      expect(input.Item?.status).toEqual({ S: 'pending' });
      expect(input.Item?.pk).toEqual({ S: 'REMINDER' });
    });
  });

  describe('getReminder', () => {
    it('should return null when reminder not found', async () => {
      dynamoMock.on(GetItemCommand).resolves({});

      const result = await service.getReminder('non-existent-id');

      expect(result).toBeNull();
    });

    it('should return a reminder when found', async () => {
      const now = Date.now();
      dynamoMock.on(GetItemCommand).resolves({
        Item: {
          id: { S: 'test-123' },
          pk: { S: 'REMINDER' },
          title: { S: 'Test Reminder' },
          scheduledDate: { N: now.toString() },
          createdAt: { N: now.toString() },
          sent: { N: '0' },
          status: { S: 'pending' },
        },
      });

      const result = await service.getReminder('test-123');

      expect(result).toBeDefined();
      expect(result?.id).toBe('test-123');
      expect(result?.title).toBe('Test Reminder');
      expect(result?.status).toBe('pending');
    });

    it('should throw when stored item is invalid', async () => {
      dynamoMock.on(GetItemCommand).resolves({
        Item: {
          id: { S: 'test-123' },
          // pk missing to trigger validation
          title: { S: 'Test Reminder' },
          scheduledDate: { N: Date.now().toString() },
          createdAt: { N: Date.now().toString() },
        },
      });

      await expect(service.getReminder('test-123')).rejects.toThrow(
        'Invalid DynamoDB item: missing or invalid pk'
      );
    });
  });

  describe('updateReminder', () => {
    it('should update a reminder successfully', async () => {
      const now = Date.now();
      const futureDate = new Date(now + 86400000).toISOString();

      dynamoMock.on(GetItemCommand).resolves({
        Item: {
          id: { S: 'test-123' },
          pk: { S: 'REMINDER' },
          title: { S: 'Old Title' },
          scheduledDate: { N: now.toString() },
          createdAt: { N: now.toString() },
          sent: { N: '0' },
          status: { S: 'pending' },
        },
      });

      dynamoMock.on(UpdateItemCommand).resolves({
        Attributes: {
          id: { S: 'test-123' },
          pk: { S: 'REMINDER' },
          title: { S: 'New Title' },
          scheduledDate: { N: new Date(futureDate).getTime().toString() },
          createdAt: { N: now.toString() },
          sent: { N: '0' },
          status: { S: 'pending' },
        },
      });

      const result = await service.updateReminder('test-123', {
        title: 'New Title',
        scheduledDate: futureDate,
      });

      expect(result.title).toBe('New Title');
    });

    it('should throw NotFoundError when reminder does not exist', async () => {
      dynamoMock.on(GetItemCommand).resolves({});

      await expect(service.updateReminder('non-existent', { title: 'Test' })).rejects.toThrow(
        NotFoundError
      );
    });

    it('should prevent updating sent reminders', async () => {
      dynamoMock.on(GetItemCommand).resolves({
        Item: {
          id: { S: 'test-123' },
          pk: { S: 'REMINDER' },
          title: { S: 'Sent Reminder' },
          scheduledDate: { N: Date.now().toString() },
          createdAt: { N: Date.now().toString() },
          sent: { N: '1' },
          status: { S: 'sent' },
        },
      });

      await expect(service.updateReminder('test-123', { title: 'New' })).rejects.toThrow(
        ValidationError
      );
    });

    it('should reject past dates in updates', async () => {
      const now = Date.now();
      dynamoMock.on(GetItemCommand).resolves({
        Item: {
          id: { S: 'test-123' },
          pk: { S: 'REMINDER' },
          title: { S: 'Test' },
          scheduledDate: { N: (now + 86400000).toString() },
          createdAt: { N: now.toString() },
          sent: { N: '0' },
          status: { S: 'pending' },
        },
      });

      const pastDate = new Date(now - 86400000).toISOString();
      await expect(service.updateReminder('test-123', { scheduledDate: pastDate })).rejects.toThrow(
        ValidationError
      );
    });

    it('should reject invalid dates in updates', async () => {
      const now = Date.now();
      dynamoMock.on(GetItemCommand).resolves({
        Item: {
          id: { S: 'test-123' },
          pk: { S: 'REMINDER' },
          title: { S: 'Test' },
          scheduledDate: { N: (now + 86400000).toString() },
          createdAt: { N: now.toString() },
          sent: { N: '0' },
          status: { S: 'pending' },
        },
      });

      await expect(
        service.updateReminder('test-123', { scheduledDate: 'not-a-date' })
      ).rejects.toThrow('Scheduled date must be a valid date');
    });

    it('should return existing reminder when no updates provided', async () => {
      const now = Date.now();
      dynamoMock.on(GetItemCommand).resolves({
        Item: {
          id: { S: 'test-123' },
          pk: { S: 'REMINDER' },
          title: { S: 'Existing' },
          scheduledDate: { N: (now + 86400000).toString() },
          createdAt: { N: now.toString() },
          sent: { N: '0' },
          status: { S: 'pending' },
        },
      });

      const result = await service.updateReminder('test-123', {});

      expect(result.title).toBe('Existing');
      expect(dynamoMock.calls()).toHaveLength(1);
    });
  });

  describe('deleteReminder', () => {
    it('should delete a reminder successfully', async () => {
      dynamoMock.on(GetItemCommand).resolves({
        Item: {
          id: { S: 'test-123' },
          pk: { S: 'REMINDER' },
          title: { S: 'Test' },
          scheduledDate: { N: Date.now().toString() },
          createdAt: { N: Date.now().toString() },
          sent: { N: '0' },
          status: { S: 'pending' },
        },
      });

      dynamoMock.on(DeleteItemCommand).resolves({});

      await service.deleteReminder('test-123');

      expect(dynamoMock.calls()).toHaveLength(2); // Get + Delete
    });

    it('should throw NotFoundError when reminder does not exist', async () => {
      dynamoMock.on(GetItemCommand).resolves({});

      await expect(service.deleteReminder('non-existent')).rejects.toThrow(NotFoundError);
    });
  });

  describe('listReminders', () => {
    it('should return paginated results', async () => {
      const now = Date.now();
      dynamoMock.on(QueryCommand).resolves({
        Items: [
          {
            id: { S: 'test-1' },
            pk: { S: 'REMINDER' },
            title: { S: 'Reminder 1' },
            scheduledDate: { N: now.toString() },
            createdAt: { N: now.toString() },
            sent: { N: '0' },
            status: { S: 'pending' },
          },
        ],
        LastEvaluatedKey: { id: { S: 'test-1' } },
      });

      const result = await service.listReminders(20);

      const queryCall = dynamoMock.call(0);
      const input = queryCall.args[0].input as QueryCommandInput;
      expect(input.IndexName).toBe('AllRemindersIndex');
      expect(input.KeyConditionExpression).toContain('#pk');
      expect(input.ExpressionAttributeValues?.[':pk']).toEqual({ S: 'REMINDER' });
      expect(result.items).toHaveLength(1);
      expect(result.hasMore).toBe(true);
      expect(result.lastEvaluatedKey).toBeDefined();
    });

    it('should handle empty results', async () => {
      dynamoMock.on(QueryCommand).resolves({});

      const result = await service.listReminders();

      expect(result.items).toHaveLength(0);
      expect(result.hasMore).toBe(false);
    });

    it('should reject invalid pagination key', async () => {
      await expect(service.listReminders(20, 'not-base64')).rejects.toThrow(ValidationError);
    });

    it('should use descending sort when requested', async () => {
      dynamoMock.on(QueryCommand).resolves({ Items: [] });

      await service.listReminders(20, undefined, 'desc');

      const queryCall = dynamoMock.call(0);
      const input = queryCall.args[0].input as QueryCommandInput;
      expect(input.ScanIndexForward).toBe(false);
    });
  });

  describe('getDueReminders', () => {
    it('should query using status and scheduledDate', async () => {
      dynamoMock.on(QueryCommand).resolves({
        Items: [],
      });

      await service.getDueReminders();

      const queryCall = dynamoMock.call(0);
      const input = queryCall.args[0].input as QueryCommandInput;
      expect(input.IndexName).toBe('StatusScheduledDateIndex');
      expect(input.KeyConditionExpression).toContain('status');
      expect(input.KeyConditionExpression).toContain('scheduledDate');
    });

    it('should return due reminders', async () => {
      const now = Date.now();
      const pastTime = now - 3600000;

      dynamoMock.on(QueryCommand).resolves({
        Items: [
          {
            id: { S: 'due-1' },
            pk: { S: 'REMINDER' },
            title: { S: 'Due Reminder' },
            scheduledDate: { N: pastTime.toString() },
            createdAt: { N: now.toString() },
            sent: { N: '0' },
            status: { S: 'pending' },
          },
        ],
      });

      const result = await service.getDueReminders();

      expect(result).toHaveLength(1);
      expect(result[0].status).toBe('pending');
    });
  });

  describe('getOldReminders', () => {
    it('should query for sent reminders older than specified days', async () => {
      dynamoMock.on(QueryCommand).resolves({
        Items: [],
      });

      await service.getOldReminders(7);

      const queryCall = dynamoMock.call(0);
      const input = queryCall.args[0].input as QueryCommandInput;
      expect(input.IndexName).toBe('StatusScheduledDateIndex');
      expect(input.ExpressionAttributeValues?.[':status']).toEqual({ S: 'sent' });
    });
  });

  describe('markReminderAsSent', () => {
    it('should update reminder to sent status with TTL', async () => {
      dynamoMock.on(UpdateItemCommand).resolves({});

      await service.markReminderAsSent('test-123', Date.now());

      const updateCall = dynamoMock.call(0);
      const input = updateCall.args[0].input as UpdateItemCommandInput;

      expect(input.UpdateExpression).toContain('sent = :sent');
      expect(input.UpdateExpression).toContain('status = :status');
      expect(input.UpdateExpression).toContain('ttl = :ttl');
      expect(input.ExpressionAttributeValues?.[':status']).toEqual({ S: 'sent' });
    });

    it('should remove processingLock when marking as sent', async () => {
      dynamoMock.on(UpdateItemCommand).resolves({});

      await service.markReminderAsSent('test-123', Date.now());

      const updateCall = dynamoMock.call(0);
      const input = updateCall.args[0].input as UpdateItemCommandInput;
      expect(input.UpdateExpression).toContain('REMOVE processingLock');
    });
  });

  describe('acquireProcessingLock', () => {
    it('should acquire lock successfully when not held', async () => {
      dynamoMock.on(UpdateItemCommand).resolves({});

      const result = await service.acquireProcessingLock('test-123', 120000);

      expect(result).toBe(true);
      const updateCall = dynamoMock.call(0);
      const input = updateCall.args[0].input as UpdateItemCommandInput;
      expect(input.ConditionExpression).toContain('processingLock');
    });

    it('should fail to acquire lock when already held', async () => {
      const conditionError = new ConditionalCheckFailedException({
        message: 'ConditionalCheckFailedException',
        $metadata: {},
      });
      dynamoMock.on(UpdateItemCommand).rejects(conditionError);

      const result = await service.acquireProcessingLock('test-123', 120000);

      expect(result).toBe(false);
    });

    it('should set status to processing when acquiring lock', async () => {
      dynamoMock.on(UpdateItemCommand).resolves({});

      await service.acquireProcessingLock('test-123', 120000);

      const updateCall = dynamoMock.call(0);
      const input = updateCall.args[0].input as UpdateItemCommandInput;
      expect(input.ExpressionAttributeValues?.[':processing']).toEqual({
        S: 'processing',
      });
    });

    it('should rethrow unexpected lock errors', async () => {
      dynamoMock.on(UpdateItemCommand).rejects(new Error('Lock failed'));

      await expect(service.acquireProcessingLock('test-123', 120000)).rejects.toThrow(
        'Lock failed'
      );
    });
  });

  describe('releaseProcessingLock', () => {
    it('should remove lock and reset status to pending', async () => {
      dynamoMock.on(UpdateItemCommand).resolves({});

      await service.releaseProcessingLock('test-123');

      const updateCall = dynamoMock.call(0);
      const input = updateCall.args[0].input as UpdateItemCommandInput;
      expect(input.UpdateExpression).toContain('REMOVE processingLock');
      expect(input.ExpressionAttributeValues?.[':pending']).toEqual({
        S: 'pending',
      });
    });
  });

  describe('Metrics Recording', () => {
    let mockMetrics: MockMetrics;
    let serviceWithMetrics: DynamoDBService;

    beforeEach(() => {
      mockMetrics = new MockMetrics();
      serviceWithMetrics = new DynamoDBService(new DynamoDBClient({}), testTableName, mockMetrics);
    });

    it('should record write metric when creating reminder', async () => {
      dynamoMock.on(PutItemCommand).resolves({});

      const futureDate = new Date(Date.now() + 86400000).toISOString();
      await serviceWithMetrics.createReminder('Test', futureDate);

      const writeMetric = mockMetrics.recorded.find((m) => m.type === 'dynamoDBWrite');
      expect(writeMetric).toBeDefined();
      expect(writeMetric?.operation).toBe('createReminder');
      expect(writeMetric?.itemCount).toBe(1);
    });

    it('should record write metric when deleting reminder', async () => {
      dynamoMock.on(GetItemCommand).resolves({
        Item: {
          id: { S: 'test-123' },
          pk: { S: 'REMINDER' },
          title: { S: 'Test' },
          scheduledDate: { N: Date.now().toString() },
          createdAt: { N: Date.now().toString() },
          sent: { N: '0' },
          status: { S: 'pending' },
        },
      });
      dynamoMock.on(DeleteItemCommand).resolves({});

      await serviceWithMetrics.deleteReminder('test-123');

      const writeMetric = mockMetrics.recorded.find((m) => m.type === 'dynamoDBWrite');
      expect(writeMetric).toBeDefined();
      expect(writeMetric?.operation).toBe('deleteReminder');
    });

    it('should record read metric when listing reminders', async () => {
      const now = Date.now();
      dynamoMock.on(QueryCommand).resolves({
        Items: [
          {
            id: { S: 'test-1' },
            pk: { S: 'REMINDER' },
            title: { S: 'Reminder 1' },
            scheduledDate: { N: now.toString() },
            createdAt: { N: now.toString() },
            sent: { N: '0' },
            status: { S: 'pending' },
          },
          {
            id: { S: 'test-2' },
            pk: { S: 'REMINDER' },
            title: { S: 'Reminder 2' },
            scheduledDate: { N: now.toString() },
            createdAt: { N: now.toString() },
            sent: { N: '0' },
            status: { S: 'pending' },
          },
        ],
        Count: 2,
      });

      await serviceWithMetrics.listReminders(20, undefined, 'asc');

      const readMetric = mockMetrics.recorded.find((m) => m.type === 'dynamoDBRead');
      expect(readMetric).toBeDefined();
      expect(readMetric?.operation).toBe('listReminders');
      expect(readMetric?.itemCount).toBe(2);
    });

    it('should handle metrics when metrics instance is not provided', async () => {
      dynamoMock.on(PutItemCommand).resolves({});
      const serviceWithoutMetrics = new DynamoDBService(
        new DynamoDBClient({}),
        testTableName
        // No metrics provided
      );

      const futureDate = new Date(Date.now() + 86400000).toISOString();
      const result = await serviceWithoutMetrics.createReminder('Test', futureDate);

      expect(result).toBeDefined();
      expect(result.title).toBe('Test');
    });
  });
});
