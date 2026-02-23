interface MetricData {
  metricName: string;
  value: number;
  unit: string;
  timestamp?: Date;
  dimensions?: Record<string, string>;
}

class CloudWatchMetrics {
  private namespace = process.env.METRICS_NAMESPACE || 'aws-reminder';

  emit(data: MetricData): void {
    // just logging for now, cloudwatch insights can parse this
    const metric = {
      _aws: {
        CloudWatchMetrics: {
          namespace: this.namespace,
          dimensions: Object.keys(data.dimensions || {}),
          metrics: [
            {
              name: data.metricName,
              unit: data.unit,
            },
          ],
        },
      },
      [data.metricName]: data.value,
      ...(data.dimensions && data.dimensions),
    };

    console.log(JSON.stringify(metric));
  }

  recordReminderCreated(handler: string): void {
    this.emit({
      metricName: 'ReminderCreated',
      value: 1,
      unit: 'Count',
      dimensions: {
        handler,
        service: 'reminder-api',
      },
    });
  }

  recordReminderSent(success: boolean, handler: string): void {
    this.emit({
      metricName: 'ReminderSent',
      value: success ? 1 : 0,
      unit: 'Count',
      dimensions: {
        handler,
        status: success ? 'success' : 'failure',
      },
    });
  }

  recordReminderDeleted(handler: string): void {
    this.emit({
      metricName: 'ReminderDeleted',
      value: 1,
      unit: 'Count',
      dimensions: { handler },
    });
  }

  recordLatency(handler: string, durationMs: number): void {
    this.emit({
      metricName: 'APILatency',
      value: durationMs,
      unit: 'Milliseconds',
      dimensions: { handler },
    });
  }

  recordError(handler: string, errorCode: string): void {
    this.emit({
      metricName: 'APIError',
      value: 1,
      unit: 'Count',
      dimensions: {
        handler,
        errorCode,
      },
    });
  }

  recordEmailFailure(reason: string): void {
    this.emit({
      metricName: 'EmailSendFailure',
      value: 1,
      unit: 'Count',
      dimensions: {
        reason,
        service: 'email',
      },
    });
  }

  recordBatchMetrics(handler: string, total: number, successful: number, failed: number): void {
    this.emit({
      metricName: 'BatchProcessed',
      value: total,
      unit: 'Count',
      dimensions: {
        handler,
        status: 'total',
      },
    });
    this.emit({
      metricName: 'BatchSuccessful',
      value: successful,
      unit: 'Count',
      dimensions: { handler },
    });
    this.emit({
      metricName: 'BatchFailed',
      value: failed,
      unit: 'Count',
      dimensions: { handler },
    });
  }

  recordDynamoDBRead(operation: string, itemCount: number = 1): void {
    this.emit({
      metricName: 'DynamoDBRead',
      value: itemCount,
      unit: 'Count',
      dimensions: { operation },
    });
  }

  recordDynamoDBWrite(operation: string, itemCount: number = 1): void {
    this.emit({
      metricName: 'DynamoDBWrite',
      value: itemCount,
      unit: 'Count',
      dimensions: { operation },
    });
  }

  recordDynamoDBThrottle(operation: string, capacityConsumed: number): void {
    this.emit({
      metricName: 'DynamoDBConsumedCapacity',
      value: capacityConsumed,
      unit: 'Count',
      dimensions: { operation },
    });
  }

  recordDynamoDBLatency(operation: string, durationMs: number): void {
    this.emit({
      metricName: 'DynamoDBLatency',
      value: durationMs,
      unit: 'Milliseconds',
      dimensions: { operation },
    });
  }
}

export { CloudWatchMetrics };
export const metrics = new CloudWatchMetrics();
