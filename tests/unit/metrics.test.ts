import { CloudWatchMetrics } from '../../src/utils/metrics';

describe('CloudWatchMetrics', () => {
  let metrics: CloudWatchMetrics;
  let consoleSpy: jest.SpyInstance;

  beforeEach(() => {
    metrics = new CloudWatchMetrics();
    consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleSpy.mockRestore();
  });

  describe('Reminder Metrics', () => {
    it('should record reminder created metric', () => {
      metrics.recordReminderCreated('testHandler');

      expect(consoleSpy).toHaveBeenCalled();
      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric.ReminderCreated).toBe(1);
      expect(metric._aws.CloudWatchMetrics.metrics[0].name).toBe('ReminderCreated');
      expect(metric._aws.CloudWatchMetrics.metrics[0].unit).toBe('Count');
    });

    it('should record reminder sent metric with success status', () => {
      metrics.recordReminderSent(true, 'testHandler');

      expect(consoleSpy).toHaveBeenCalled();
      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric.ReminderSent).toBe(1);
      expect(metric.status).toBe('success');
    });

    it('should record reminder sent metric with failure status', () => {
      metrics.recordReminderSent(false, 'testHandler');

      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric.ReminderSent).toBe(0);
      expect(metric.status).toBe('failure');
    });

    it('should record reminder deleted metric', () => {
      metrics.recordReminderDeleted('testHandler');

      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric.ReminderDeleted).toBe(1);
    });
  });

  describe('API Metrics', () => {
    it('should record latency metric', () => {
      metrics.recordLatency('listReminders', 125);

      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric.APILatency).toBe(125);
      expect(metric._aws.CloudWatchMetrics.metrics[0].unit).toBe('Milliseconds');
    });

    it('should record error metric', () => {
      metrics.recordError('createReminder', 'VALIDATION_ERROR');

      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric.APIError).toBe(1);
      expect(metric.errorCode).toBe('VALIDATION_ERROR');
    });
  });

  describe('Email Metrics', () => {
    it('should record email failure metric', () => {
      metrics.recordEmailFailure('SES_RATE_EXCEEDED');

      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric.EmailSendFailure).toBe(1);
      expect(metric.reason).toBe('SES_RATE_EXCEEDED');
    });
  });

  describe('Batch Metrics', () => {
    it('should record batch processing metrics', () => {
      metrics.recordBatchMetrics('processReminders', 100, 95, 5);

      const calls = consoleSpy.mock.calls;
      expect(calls.length).toBe(3);

      const totalMetric = JSON.parse(calls[0][0]);
      expect(totalMetric.BatchProcessed).toBe(100);
      expect(totalMetric.status).toBe('total');

      const successMetric = JSON.parse(calls[1][0]);
      expect(successMetric.BatchSuccessful).toBe(95);

      const failedMetric = JSON.parse(calls[2][0]);
      expect(failedMetric.BatchFailed).toBe(5);
    });

    it('should record batch with zero failures', () => {
      metrics.recordBatchMetrics('processReminders', 50, 50, 0);

      const calls = consoleSpy.mock.calls;
      const failedMetric = JSON.parse(calls[2][0]);
      expect(failedMetric.BatchFailed).toBe(0);
    });
  });

  describe('DynamoDB Metrics', () => {
    it('should record DynamoDB read metric', () => {
      metrics.recordDynamoDBRead('listReminders', 5);

      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric.DynamoDBRead).toBe(5);
      expect(metric.operation).toBe('listReminders');
      expect(metric._aws.CloudWatchMetrics.metrics[0].name).toBe('DynamoDBRead');
      expect(metric._aws.CloudWatchMetrics.metrics[0].unit).toBe('Count');
    });

    it('should record DynamoDB read metric with default item count', () => {
      metrics.recordDynamoDBRead('getReminder');

      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric.DynamoDBRead).toBe(1);
    });

    it('should record DynamoDB write metric', () => {
      metrics.recordDynamoDBWrite('createReminder', 1);

      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric.DynamoDBWrite).toBe(1);
      expect(metric.operation).toBe('createReminder');
      expect(metric._aws.CloudWatchMetrics.metrics[0].name).toBe('DynamoDBWrite');
    });

    it('should record DynamoDB write metric with default item count', () => {
      metrics.recordDynamoDBWrite('deleteReminder');

      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric.DynamoDBWrite).toBe(1);
    });

    it('should record DynamoDB throttle metric', () => {
      metrics.recordDynamoDBThrottle('processReminders', 10);

      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric.DynamoDBConsumedCapacity).toBe(10);
      expect(metric.operation).toBe('processReminders');
      expect(metric._aws.CloudWatchMetrics.metrics[0].name).toBe('DynamoDBConsumedCapacity');
    });

    it('should record DynamoDB latency metric', () => {
      metrics.recordDynamoDBLatency('updateReminder', 250);

      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric.DynamoDBLatency).toBe(250);
      expect(metric.operation).toBe('updateReminder');
      expect(metric._aws.CloudWatchMetrics.metrics[0].unit).toBe('Milliseconds');
    });
  });

  describe('Metric Structure', () => {
    it('should emit metrics in CloudWatch Insights format', () => {
      metrics.recordReminderCreated('handler');

      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric._aws).toBeDefined();
      expect(metric._aws.CloudWatchMetrics).toBeDefined();
      expect(metric._aws.CloudWatchMetrics.namespace).toBeDefined();
      expect(metric._aws.CloudWatchMetrics.metrics).toBeDefined();
      expect(Array.isArray(metric._aws.CloudWatchMetrics.metrics)).toBe(true);
    });

    it('should include dimensions in metrics', () => {
      metrics.recordError('testHandler', 'TEST_ERROR');

      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric._aws.CloudWatchMetrics.dimensions).toBeDefined();
      expect(metric.handler).toBeDefined();
      expect(metric.errorCode).toBeDefined();
    });

    it('should use correct namespace', () => {
      metrics.recordReminderCreated('handler');

      const output = consoleSpy.mock.calls[0][0];
      const metric = JSON.parse(output);

      expect(metric._aws.CloudWatchMetrics.namespace).toBe('aws-reminder');
    });
  });
});
