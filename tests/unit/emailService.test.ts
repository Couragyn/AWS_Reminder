import { SESClient, SendEmailCommand, SendEmailCommandInput } from '@aws-sdk/client-ses';
import { mockClient } from 'aws-sdk-client-mock';
import { SESEmailService } from '../../src/services/emailService';
import { MockLogger, MockMetrics } from '../helpers/mocks';
import { globalCircuitBreakerRegistry } from '../../src/utils/circuitBreaker';

const sesMock = mockClient(SESClient);

describe('SESEmailService', () => {
  let service: SESEmailService;
  let mockLogger: MockLogger;
  let mockMetrics: MockMetrics;
  const testSender = 'test@example.com';
  const testRecipient = 'recipient@example.com';

  beforeEach(() => {
    sesMock.reset();
    globalCircuitBreakerRegistry.resetAll();
    mockLogger = new MockLogger();
    mockMetrics = new MockMetrics();

    const client = new SESClient({});
    service = new SESEmailService(client, mockLogger, mockMetrics, testSender, testRecipient);
  });

  afterEach(() => {
    mockLogger.reset();
    mockMetrics.reset();
  });

  describe('sendReminderEmail', () => {
    it('should send email successfully', async () => {
      sesMock.on(SendEmailCommand).resolves({ MessageId: 'test-message-id' });

      const title = 'Test Reminder';
      const scheduledDate = Date.now();

      await service.sendReminderEmail(title, scheduledDate);

      const sendEmailCalls = sesMock.calls().filter((c) => c.firstArg instanceof SendEmailCommand);
      const call = sendEmailCalls[sendEmailCalls.length - 1];
      const input = call.args[0].input as SendEmailCommandInput;
      expect(input.Source).toBe(testSender);
      expect(input.Destination?.ToAddresses).toContain(testRecipient);
    });

    it('should include title in email subject', async () => {
      sesMock.on(SendEmailCommand).resolves({ MessageId: 'test-message-id' });

      const title = 'Important Meeting';
      await service.sendReminderEmail(title, Date.now());

      const sendEmailCalls = sesMock.calls().filter((c) => c.firstArg instanceof SendEmailCommand);
      const call = sendEmailCalls[sendEmailCalls.length - 1];
      const input = call.args[0].input as SendEmailCommandInput;
      expect(input.Message?.Subject?.Data).toContain(title);
    });

    it('should include HTML and text body with actual email content', async () => {
      sesMock.on(SendEmailCommand).resolves({ MessageId: 'test-message-id' });

      const title = 'Test Reminder';
      await service.sendReminderEmail(title, Date.now());

      const sendEmailCalls = sesMock.calls().filter((c) => c.firstArg instanceof SendEmailCommand);
      const call = sendEmailCalls[sendEmailCalls.length - 1];
      const input = call.args[0].input as SendEmailCommandInput;
      const htmlBody = input.Message?.Body?.Html?.Data || '';
      const textBody = input.Message?.Body?.Text?.Data || '';

      expect(htmlBody).toBeDefined();
      expect(htmlBody.length).toBeGreaterThan(0);
      expect(textBody).toBeDefined();
      expect(textBody.length).toBeGreaterThan(0);
      expect(htmlBody).toContain(title);
      expect(textBody).toContain(title);
    });

    it('should escape HTML in title', async () => {
      sesMock.on(SendEmailCommand).resolves({ MessageId: 'test-message-id' });

      const maliciousTitle = '<script>alert("xss")</script>';
      await service.sendReminderEmail(maliciousTitle, Date.now());

      const sendEmailCalls = sesMock.calls().filter((c) => c.firstArg instanceof SendEmailCommand);
      const call = sendEmailCalls[sendEmailCalls.length - 1];
      const input = call.args[0].input as SendEmailCommandInput;
      const htmlBody = input.Message?.Body?.Html?.Data;
      expect(htmlBody).not.toContain('<script>');
      expect(htmlBody).toContain('&lt;script&gt;');
    });

    it('should format date correctly in email body', async () => {
      sesMock.on(SendEmailCommand).resolves({ MessageId: 'test-message-id' });

      const testDate = new Date('2025-12-25T10:30:00Z');
      const timestamp = testDate.getTime();
      await service.sendReminderEmail('Test', timestamp);

      const sendEmailCalls = sesMock.calls().filter((c) => c.firstArg instanceof SendEmailCommand);
      const call = sendEmailCalls[sendEmailCalls.length - 1];
      const input = call.args[0].input as SendEmailCommandInput;
      const htmlBody = input.Message?.Body?.Html?.Data || '';
      const textBody = input.Message?.Body?.Text?.Data || '';

      expect(htmlBody).toContain('Scheduled Date');
      expect(textBody).toContain('Scheduled Date');
      expect(htmlBody).not.toContain(timestamp.toString());
      expect(textBody).not.toContain(timestamp.toString());
    });

    it('should log success', async () => {
      sesMock.on(SendEmailCommand).resolves({ MessageId: 'test-message-id' });

      await service.sendReminderEmail('Test', Date.now());

      const infoLogs = mockLogger.logs.filter((l) => l.level === 'INFO');
      expect(infoLogs.some((l) => l.message.includes('Email sent successfully'))).toBe(true);
    });

    it('should record success metric', async () => {
      sesMock.on(SendEmailCommand).resolves({ MessageId: 'test-message-id' });

      await service.sendReminderEmail('Test', Date.now());

      expect(mockMetrics.recorded).toContainEqual({
        type: 'reminderSent',
        success: true,
        handler: 'SESEmailService',
      });
    });

    it('should throw error when recipient email is not configured', () => {
      expect(() => {
        new SESEmailService(new SESClient({}), mockLogger, mockMetrics, testSender, '');
      }).toThrow('RECIPIENT_EMAIL environment variable is not configured');
    });

    it('should record failure metric when send fails', async () => {
      const sendError = new Error('MessageRejected');
      sendError.name = 'MessageRejected';
      sesMock.on(SendEmailCommand).rejects(sendError);

      await expect(service.sendReminderEmail('Test', Date.now())).rejects.toThrow();

      expect(mockMetrics.recorded.some((r) => r.type === 'emailFailure')).toBe(true);
    });

    it('should retry on transient failures', async () => {
      jest.useFakeTimers();
      const throttlingError = new Error('Throttling');
      throttlingError.name = 'ThrottlingException';

      sesMock
        .on(SendEmailCommand)
        .rejectsOnce(throttlingError)
        .resolves({ MessageId: 'test-message-id' });

      const promise = service.sendReminderEmail('Test', Date.now());
      await jest.runAllTimersAsync();
      await promise;

      const sendEmailCalls = sesMock.calls().filter((c) => c.firstArg instanceof SendEmailCommand);
      expect(sendEmailCalls).toHaveLength(2);
      jest.useRealTimers();
    });

    it('should fail after max retries', async () => {
      jest.useFakeTimers();
      const throttlingError = new Error('Throttling');
      throttlingError.name = 'ThrottlingException';
      sesMock.on(SendEmailCommand).rejects(throttlingError);

      const expectation = expect(service.sendReminderEmail('Test', Date.now())).rejects.toThrow();
      await jest.runAllTimersAsync();
      await expectation;

      const sendEmailCalls = sesMock.calls().filter((c) => c.firstArg instanceof SendEmailCommand);
      expect(sendEmailCalls).toHaveLength(4); // 1 initial + 3 retries
      expect(mockLogger.logs.some((l) => l.level === 'ERROR')).toBe(true);
      expect(mockMetrics.recorded.some((r) => r.type === 'emailFailure')).toBe(true);
      jest.useRealTimers();
    });
  });

  describe('escapeHtml', () => {
    it('should escape special HTML characters', async () => {
      sesMock.on(SendEmailCommand).resolves({ MessageId: 'test-message-id' });

      const dangerousChars = '& < > " \'';
      await service.sendReminderEmail(dangerousChars, Date.now());

      const sendEmailCalls = sesMock.calls().filter((c) => c.firstArg instanceof SendEmailCommand);
      const call = sendEmailCalls[sendEmailCalls.length - 1];
      const input = call.args[0].input as SendEmailCommandInput;
      const htmlBody = input.Message?.Body?.Html?.Data || '';

      expect(htmlBody).toContain('&amp;');
      expect(htmlBody).toContain('&lt;');
      expect(htmlBody).toContain('&gt;');
      expect(htmlBody).toContain('&quot;');
      expect(htmlBody).toContain('&#039;');
    });
  });
});
