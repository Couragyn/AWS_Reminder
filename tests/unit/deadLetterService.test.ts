import {
  DynamoDBClient,
  PutItemCommandInput,
  DeleteItemCommandInput,
  QueryCommandInput,
} from '@aws-sdk/client-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import {
  PutItemCommand,
  QueryCommand,
  DeleteItemCommand,
  GetItemCommand,
} from '@aws-sdk/client-dynamodb';
import { DeadLetterService } from '../../src/services/deadLetterService';
import { Logger } from '../../src/utils/logger';
import { globalCircuitBreakerRegistry } from '../../src/utils/circuitBreaker';

const dynamoMock = mockClient(DynamoDBClient);

describe('DeadLetterService', () => {
  let service: DeadLetterService;
  let mockLogger: Logger;

  beforeEach(() => {
    dynamoMock.reset();
    globalCircuitBreakerRegistry.resetAll();
    const client = new DynamoDBClient({});
    mockLogger = new Logger();
    service = new DeadLetterService(client, mockLogger, 'test-dlq-table');
  });

  describe('storeFailedReminder', () => {
    it('should store failed reminder with error details', async () => {
      dynamoMock.on(PutItemCommand).resolves({});

      await service.storeFailedReminder(
        'reminder-123',
        'Test Reminder',
        1645000000000,
        'Failed to send email',
        'THROTTLED',
        1
      );

      const calls = dynamoMock.calls();
      expect(calls).toHaveLength(1);
      const putCall = calls[0];
      const input = putCall.args[0].input as PutItemCommandInput;
      expect(input.TableName).toBe('test-dlq-table');
      expect(input.Item?.originalReminderId?.S).toBe('reminder-123');
      expect(input.Item?.title?.S).toBe('Test Reminder');
      expect(input.Item?.failureReason?.S).toBe('Failed to send email');
      expect(input.Item?.errorCode?.S).toBe('THROTTLED');
    });

    it('should include TTL in stored item', async () => {
      dynamoMock.on(PutItemCommand).resolves({});

      await service.storeFailedReminder('reminder-123', 'Test', Date.now(), 'Error', 'TEST_ERROR');

      const putCall = dynamoMock.call(0);
      const input = putCall.args[0].input as PutItemCommandInput;
      expect(input.Item?.ttl).toBeDefined();
      const ttl = parseInt(input.Item?.ttl?.N || '0', 10);
      expect(ttl).toBeGreaterThan(Math.floor(Date.now() / 1000));
    });

    it('should handle store failures gracefully', async () => {
      const error = new Error('DynamoDB error');
      dynamoMock.on(PutItemCommand).rejects(error);

      await expect(
        service.storeFailedReminder('reminder-123', 'Test', Date.now(), 'Error', 'TEST')
      ).rejects.toThrow('DynamoDB error');
    });
  });

  describe('getFailedReminderRecords', () => {
    it('should retrieve failed reminder records', async () => {
      const now = Date.now();
      dynamoMock.on(QueryCommand).resolves({
        Items: [
          {
            id: { S: 'dlq-123' },
            originalReminderId: { S: 'reminder-123' },
            title: { S: 'Test' },
            scheduledDate: { N: now.toString() },
            failureReason: { S: 'Error' },
            errorCode: { S: 'THROTTLED' },
            failedAt: { N: now.toString() },
            attempts: { N: '1' },
            lastAttemptTime: { N: now.toString() },
          },
        ],
      });

      const records = await service.getFailedReminderRecords('reminder-123');

      expect(records).toHaveLength(1);
      expect(records[0].originalReminderId).toBe('reminder-123');
      expect(records[0].title).toBe('Test');
      expect(records[0].errorCode).toBe('THROTTLED');
    });

    it('should return empty array when no records found', async () => {
      dynamoMock.on(QueryCommand).resolves({ Items: [] });

      const records = await service.getFailedReminderRecords('reminder-999');

      expect(records).toEqual([]);
    });

    it('should query by originalReminderId', async () => {
      dynamoMock.on(QueryCommand).resolves({ Items: [] });

      await service.getFailedReminderRecords('reminder-123');

      const call = dynamoMock.call(0);
      const input = call.args[0].input as QueryCommandInput;
      expect(input.KeyConditionExpression).toContain('originalReminderId');
      expect(input.ExpressionAttributeValues?.[':reminderId']?.S).toBe('reminder-123');
    });
  });

  describe('deleteFailedReminder', () => {
    it('should delete failed reminder record', async () => {
      dynamoMock.on(DeleteItemCommand).resolves({});

      await service.deleteFailedReminder('dlq-123');

      const call = dynamoMock.call(0);
      const input = call.args[0].input as DeleteItemCommandInput;
      expect(input.TableName).toBe('test-dlq-table');
      expect(input.Key?.id?.S).toBe('dlq-123');
    });

    it('should handle delete failures', async () => {
      dynamoMock.on(DeleteItemCommand).rejects(new Error('Delete failed'));

      await expect(service.deleteFailedReminder('dlq-123')).rejects.toThrow('Delete failed');
    });
  });

  describe('getAllFailedReminders', () => {
    it('should retrieve all failed reminders with pagination', async () => {
      const now = Date.now();
      dynamoMock.on(QueryCommand).resolves({
        Items: [
          {
            id: { S: 'dlq-1' },
            originalReminderId: { S: 'reminder-1' },
            title: { S: 'Reminder 1' },
            scheduledDate: { N: now.toString() },
            failureReason: { S: 'Error 1' },
            errorCode: { S: 'CODE1' },
            failedAt: { N: now.toString() },
            attempts: { N: '1' },
            lastAttemptTime: { N: now.toString() },
          },
        ],
        LastEvaluatedKey: { id: { S: 'dlq-1' } },
      });

      const result = await service.getAllFailedReminders(100);

      expect(result.items).toHaveLength(1);
      expect(result.items[0].originalReminderId).toBe('reminder-1');
      expect(result.lastEvaluatedKey).toBeDefined();
    });

    it('should return empty when no failures exist', async () => {
      dynamoMock.on(QueryCommand).resolves({ Items: [] });

      const result = await service.getAllFailedReminders(100);

      expect(result.items).toEqual([]);
      expect(result.lastEvaluatedKey).toBeUndefined();
    });

    it('should handle missing Items field', async () => {
      dynamoMock.on(QueryCommand).resolves({});

      const result = await service.getAllFailedReminders(100);

      expect(result.items).toEqual([]);
      expect(result.lastEvaluatedKey).toBeUndefined();
    });
  });

  describe('retryFailedReminder', () => {
    it('should retry and delete failed reminder', async () => {
      const now = Date.now();
      const storeToMainQueue = jest.fn().mockResolvedValue(undefined);
      dynamoMock.on(GetItemCommand).resolves({
        Item: {
          id: { S: 'dlq-123' },
          originalReminderId: { S: 'reminder-123' },
          title: { S: 'Test' },
          scheduledDate: { N: now.toString() },
          failureReason: { S: 'Error' },
          errorCode: { S: 'THROTTLED' },
          failedAt: { N: now.toString() },
          attempts: { N: '1' },
          lastAttemptTime: { N: now.toString() },
        },
      });
      dynamoMock.on(DeleteItemCommand).resolves({});

      await service.retryFailedReminder('dlq-123', storeToMainQueue);

      expect(storeToMainQueue).toHaveBeenCalledWith(
        'reminder-123',
        'Test',
        new Date(now).toISOString()
      );
      expect(dynamoMock.commandCalls(DeleteItemCommand)).toHaveLength(1);
    });

    it('should throw when DLQ record is missing', async () => {
      const storeToMainQueue = jest.fn().mockResolvedValue(undefined);
      dynamoMock.on(GetItemCommand).resolves({});

      await expect(service.retryFailedReminder('dlq-404', storeToMainQueue)).rejects.toThrow(
        'Failed reminder not found'
      );
    });

    it('should throw when DLQ record cannot be mapped', async () => {
      const storeToMainQueue = jest.fn().mockResolvedValue(undefined);
      dynamoMock.on(GetItemCommand).resolves({
        Item: {
          id: { S: 'dlq-123' },
          originalReminderId: { S: 'reminder-123' },
          // title missing to trigger mapping error
          scheduledDate: { N: Date.now().toString() },
          failureReason: { S: 'Error' },
          errorCode: { S: 'THROTTLED' },
          failedAt: { N: Date.now().toString() },
          attempts: { N: '1' },
          lastAttemptTime: { N: Date.now().toString() },
        },
      });

      await expect(service.retryFailedReminder('dlq-123', storeToMainQueue)).rejects.toThrow(
        'Invalid DynamoDB item: missing or invalid title'
      );
    });

    it('should propagate errors from storeToMainQueue', async () => {
      const storeToMainQueue = jest.fn().mockRejectedValue(new Error('Store failed'));
      const now = Date.now();
      dynamoMock.on(GetItemCommand).resolves({
        Item: {
          id: { S: 'dlq-123' },
          originalReminderId: { S: 'reminder-123' },
          title: { S: 'Test' },
          scheduledDate: { N: now.toString() },
          failureReason: { S: 'Error' },
          errorCode: { S: 'THROTTLED' },
          failedAt: { N: now.toString() },
          attempts: { N: '1' },
          lastAttemptTime: { N: now.toString() },
        },
      });

      await expect(service.retryFailedReminder('dlq-123', storeToMainQueue)).rejects.toThrow(
        'Store failed'
      );

      expect(dynamoMock.commandCalls(DeleteItemCommand)).toHaveLength(0);
    });
  });

  describe('Error Handling - Transient Errors', () => {
    it('should propagate throttling errors from DynamoDB', async () => {
      const throttleError = new Error('ProvisionedThroughputExceededException');
      (throttleError as any).__type = 'ProvisionedThroughputExceededException';
      dynamoMock.on(PutItemCommand).rejects(throttleError);

      await expect(
        service.storeFailedReminder('reminder-123', 'Test', Date.now(), 'Error', 'THROTTLED')
      ).rejects.toBeDefined();
    });

    it('should propagate service unavailable errors', async () => {
      const serviceError = new Error('ServiceUnavailableException');
      (serviceError as any).__type = 'ServiceUnavailableException';
      dynamoMock.on(PutItemCommand).rejects(serviceError);

      await expect(
        service.storeFailedReminder('reminder-123', 'Test', Date.now(), 'Error', 'SERVICE_ERROR')
      ).rejects.toBeDefined();
    });

    it('should propagate network errors', async () => {
      const networkError = new Error('Network timeout');
      dynamoMock.on(PutItemCommand).rejects(networkError);

      await expect(
        service.storeFailedReminder('reminder-123', 'Test', Date.now(), 'Error', 'NETWORK_ERROR')
      ).rejects.toThrow('Network timeout');
    });
  });

  describe('Error Handling - Query Operations', () => {
    it('should handle query failures for getFailedReminderRecords', async () => {
      const queryError = new Error('Query failed');
      dynamoMock.on(QueryCommand).rejects(queryError);

      await expect(service.getFailedReminderRecords('reminder-123')).rejects.toThrow(
        'Query failed'
      );
    });

    it('should handle query failures for getAllFailedReminders', async () => {
      const queryError = new Error('Query failed');
      dynamoMock.on(QueryCommand).rejects(queryError);

      await expect(service.getAllFailedReminders(100)).rejects.toThrow('Query failed');
    });

    it('should handle missing items in response', async () => {
      dynamoMock.on(QueryCommand).resolves({
        // No Items property
      });

      const records = await service.getFailedReminderRecords('reminder-123');
      expect(records).toEqual([]);
    });
  });

  describe('Error Handling - Delete Operations', () => {
    it('should handle conditional check failures on delete', async () => {
      const conditionError = new Error('ConditionalCheckFailedException');
      (conditionError as any).__type = 'ConditionalCheckFailedException';
      dynamoMock.on(DeleteItemCommand).rejects(conditionError);

      await expect(service.deleteFailedReminder('dlq-123')).rejects.toBeDefined();
    });

    it('should handle access denied on delete', async () => {
      const accessError = new Error('AccessDeniedException');
      (accessError as any).__type = 'AccessDeniedException';
      dynamoMock.on(DeleteItemCommand).rejects(accessError);

      await expect(service.deleteFailedReminder('dlq-123')).rejects.toBeDefined();
    });

    it('should handle throttling on delete', async () => {
      const throttleError = new Error('ProvisionedThroughputExceededException');
      (throttleError as any).__type = 'ProvisionedThroughputExceededException';
      dynamoMock.on(DeleteItemCommand).rejects(throttleError);

      await expect(service.deleteFailedReminder('dlq-123')).rejects.toBeDefined();
    });
  });

  describe('Error Handling - Edge Cases', () => {
    it('should handle malformed DynamoDB response on store', async () => {
      dynamoMock.on(PutItemCommand).resolves({
        $metadata: undefined,
      });

      // Should still complete successfully (DynamoDB put returns void)
      await expect(
        service.storeFailedReminder('reminder-123', 'Test', Date.now(), 'Error', 'TEST')
      ).resolves.toBeUndefined();
    });

    it('should handle very large TTL values', async () => {
      dynamoMock.on(PutItemCommand).resolves({});

      const farFutureDate = Date.now() + 100 * 365 * 24 * 60 * 60 * 1000; // 100 years

      await service.storeFailedReminder('reminder-123', 'Test', farFutureDate, 'Error', 'TEST');

      const call = dynamoMock.call(0);
      const input = call.args[0].input as PutItemCommandInput;
      const ttl = parseInt(input.Item?.ttl?.N || '0', 10);
      expect(ttl).toBeGreaterThan(0);
    });

    it('should handle empty error reason string', async () => {
      dynamoMock.on(PutItemCommand).resolves({});

      await service.storeFailedReminder('reminder-123', 'Test', Date.now(), '', 'TEST');

      const call = dynamoMock.call(0);
      const input = call.args[0].input as PutItemCommandInput;
      expect(input.Item?.failureReason?.S).toBe('');
    });

    it('should handle special characters in reminder title', async () => {
      dynamoMock.on(PutItemCommand).resolves({});

      const specialTitle = 'Test <>&"\'™ Reminder';

      await service.storeFailedReminder('reminder-123', specialTitle, Date.now(), 'Error', 'TEST');

      const call = dynamoMock.call(0);
      const input = call.args[0].input as PutItemCommandInput;
      expect(input.Item?.title?.S).toBe(specialTitle);
    });

    it('should handle high attempt count', async () => {
      dynamoMock.on(PutItemCommand).resolves({});

      await service.storeFailedReminder('reminder-123', 'Test', Date.now(), 'Error', 'TEST', 999);

      const call = dynamoMock.call(0);
      const input = call.args[0].input as PutItemCommandInput;
      expect(input.Item?.attempts?.N).toBe('999');
    });

    it.each([
      ['id', 'Invalid DynamoDB item: missing or invalid id'],
      ['originalReminderId', 'Invalid DynamoDB item: missing or invalid originalReminderId'],
      ['title', 'Invalid DynamoDB item: missing or invalid title'],
      ['scheduledDate', 'Invalid DynamoDB item: missing or invalid scheduledDate'],
      ['failureReason', 'Invalid DynamoDB item: missing or invalid failureReason'],
      ['errorCode', 'Invalid DynamoDB item: missing or invalid errorCode'],
      ['failedAt', 'Invalid DynamoDB item: missing or invalid failedAt'],
      ['attempts', 'Invalid DynamoDB item: missing or invalid attempts'],
      ['lastAttemptTime', 'Invalid DynamoDB item: missing or invalid lastAttemptTime'],
    ])('should throw when %s is missing', async (missingField, message) => {
      const now = Date.now();
      const baseItem: Record<string, any> = {
        id: { S: 'dlq-123' },
        originalReminderId: { S: 'reminder-123' },
        title: { S: 'Test' },
        scheduledDate: { N: now.toString() },
        failureReason: { S: 'Error' },
        errorCode: { S: 'THROTTLED' },
        failedAt: { N: now.toString() },
        attempts: { N: '1' },
        lastAttemptTime: { N: now.toString() },
      };

      delete baseItem[missingField];

      dynamoMock.on(QueryCommand).resolves({
        Items: [baseItem],
      });

      await expect(service.getFailedReminderRecords('reminder-123')).rejects.toThrow(message);
    });
  });

  describe('Error Handling - Logging on Errors', () => {
    it('should handle errors gracefully when store fails', async () => {
      const error = new Error('Store failed');
      dynamoMock.on(PutItemCommand).rejects(error);

      await expect(
        service.storeFailedReminder('reminder-123', 'Test', Date.now(), 'Error', 'TEST')
      ).rejects.toThrow('Store failed');
    });

    it('should handle errors gracefully when query fails', async () => {
      const error = new Error('Query failed');
      dynamoMock.on(QueryCommand).rejects(error);

      await expect(service.getFailedReminderRecords('reminder-123')).rejects.toThrow(
        'Query failed'
      );
    });
  });
});
