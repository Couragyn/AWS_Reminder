import {
  SESClient,
  GetAccountSendingEnabledCommand,
  GetIdentityVerificationAttributesCommand,
} from '@aws-sdk/client-ses';
import { mockClient } from 'aws-sdk-client-mock';
import { SESValidationService } from '../../src/services/sesValidationService';
import { Logger } from '../../src/utils/logger';

const sesMock = mockClient(SESClient);

describe('SESValidationService', () => {
  let service: SESValidationService;
  let mockLogger: Logger;

  beforeEach(() => {
    sesMock.reset();
    const client = new SESClient({});
    mockLogger = new Logger();
    service = new SESValidationService(client, mockLogger);
  });

  describe('validateEmailConfiguration', () => {
    it('should validate both sender and recipient emails', async () => {
      sesMock.on(GetAccountSendingEnabledCommand).resolves({ Enabled: true });
      sesMock.on(GetIdentityVerificationAttributesCommand).resolves({
        VerificationAttributes: {
          'sender@example.com': { VerificationStatus: 'Success' },
          'recipient@example.com': { VerificationStatus: 'Success' },
        },
      });

      const result = await service.validateEmailConfiguration(
        'sender@example.com',
        'recipient@example.com'
      );

      expect(result.senderVerified).toBe(true);
      expect(result.recipientVerified).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should report sender email not verified', async () => {
      sesMock.on(GetAccountSendingEnabledCommand).resolves({ Enabled: true });
      sesMock.on(GetIdentityVerificationAttributesCommand).resolves({
        VerificationAttributes: {
          'unverified@example.com': { VerificationStatus: 'Pending' },
          'verified@example.com': { VerificationStatus: 'Success' },
        },
      });

      const result = await service.validateEmailConfiguration(
        'unverified@example.com',
        'verified@example.com'
      );

      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some((e) => e.includes('Sender email not verified'))).toBe(true);
    });

    it('should NOT report recipient email not verified in production mode', async () => {
      sesMock.on(GetAccountSendingEnabledCommand).resolves({ Enabled: true });
      sesMock.on(GetIdentityVerificationAttributesCommand).resolves({
        VerificationAttributes: {
          'sender@example.com': { VerificationStatus: 'Success' },
          'unverified-recipient@example.com': { VerificationStatus: 'Failed' },
        },
      });

      const result = await service.validateEmailConfiguration(
        'sender@example.com',
        'unverified-recipient@example.com'
      );

      expect(result.sandboxMode).toBe(false);
      expect(result.errors.some((e) => e.includes('Recipient email not verified'))).toBe(false);
    });

    it('should report recipient email not verified in sandbox mode', async () => {
      sesMock.on(GetAccountSendingEnabledCommand).resolves({ Enabled: false });
      sesMock.on(GetIdentityVerificationAttributesCommand).resolves({
        VerificationAttributes: {
          'sender@example.com': { VerificationStatus: 'Success' },
          'unverified-recipient@example.com': { VerificationStatus: 'Failed' },
        },
      });

      const result = await service.validateEmailConfiguration(
        'sender@example.com',
        'unverified-recipient@example.com'
      );

      expect(result.sandboxMode).toBe(true);
      expect(result.errors.some((e) => e.includes('Recipient email not verified'))).toBe(true);
    });

    it('should include sending enabled status', async () => {
      sesMock.on(GetAccountSendingEnabledCommand).resolves({ Enabled: false });
      sesMock.on(GetIdentityVerificationAttributesCommand).resolves({
        VerificationAttributes: {
          'sender@example.com': { VerificationStatus: 'Success' },
          'recipient@example.com': { VerificationStatus: 'Success' },
        },
      });

      const result = await service.validateEmailConfiguration(
        'sender@example.com',
        'recipient@example.com'
      );

      expect(result.sendingEnabled).toBe(false);
      expect(result.errors.some((e) => e.includes('sending is disabled'))).toBe(true);
    });

    it('should handle verification API errors gracefully', async () => {
      sesMock.on(GetAccountSendingEnabledCommand).rejects(new Error('API error'));
      sesMock.on(GetIdentityVerificationAttributesCommand).resolves({
        VerificationAttributes: {
          'sender@example.com': { VerificationStatus: 'Success' },
          'recipient@example.com': { VerificationStatus: 'Success' },
        },
      });

      const result = await service.validateEmailConfiguration(
        'sender@example.com',
        'recipient@example.com'
      );

      expect(result.senderVerified).toBe(true);
      expect(result.recipientVerified).toBe(true);
    });

    it('should cache validation results', async () => {
      sesMock.on(GetAccountSendingEnabledCommand).resolves({ Enabled: true });
      sesMock.on(GetIdentityVerificationAttributesCommand).resolves({
        VerificationAttributes: {
          'sender@test.com': { VerificationStatus: 'Success' },
          'recipient@test.com': { VerificationStatus: 'Success' },
        },
      });

      const result1 = await service.validateEmailConfiguration(
        'sender@test.com',
        'recipient@test.com'
      );
      const firstCallCount = sesMock.calls().length;

      const result2 = await service.validateEmailConfiguration(
        'sender@test.com',
        'recipient@test.com'
      );
      const secondCallCount = sesMock.calls().length;

      expect(secondCallCount).toBe(firstCallCount);

      // Verify same results are returned from cache
      expect(result2.senderVerified).toBe(result1.senderVerified);
      expect(result2.recipientVerified).toBe(result1.recipientVerified);
      expect(result2.errors).toEqual(result1.errors);
    });

    it('should return different validation for different email combinations', async () => {
      sesMock.on(GetAccountSendingEnabledCommand).resolves({ Enabled: true });
      sesMock.on(GetIdentityVerificationAttributesCommand).resolves({
        VerificationAttributes: {
          'sender1@example.com': { VerificationStatus: 'Success' },
          'recipient1@example.com': { VerificationStatus: 'Success' },
          'sender2@example.com': { VerificationStatus: 'Success' },
          'recipient2@example.com': { VerificationStatus: 'Success' },
        },
      });

      const result1 = await service.validateEmailConfiguration(
        'sender1@example.com',
        'recipient1@example.com'
      );
      const result2 = await service.validateEmailConfiguration(
        'sender2@example.com',
        'recipient2@example.com'
      );

      // Both should be valid, but they should be separate cache entries
      expect(result1.errors).toHaveLength(0);
      expect(result2.errors).toHaveLength(0);
      expect(service.getCacheSize()).toBe(2);
    });
  });

  describe('isSESReady', () => {
    it('should return true when SES is properly configured', async () => {
      sesMock.on(GetAccountSendingEnabledCommand).resolves({ Enabled: true });
      sesMock.on(GetIdentityVerificationAttributesCommand).resolves({
        VerificationAttributes: {
          'sender@example.com': { VerificationStatus: 'Success' },
          'recipient@example.com': { VerificationStatus: 'Success' },
        },
      });

      const ready = await service.isSESReady('sender@example.com', 'recipient@example.com');

      expect(ready).toBe(true);
    });

    it('should return false when sender is not verified', async () => {
      sesMock.on(GetAccountSendingEnabledCommand).resolves({ Enabled: true });
      sesMock.on(GetIdentityVerificationAttributesCommand).resolves({
        VerificationAttributes: {
          'unverified@example.com': { VerificationStatus: 'Pending' },
          'recipient@example.com': { VerificationStatus: 'Success' },
        },
      });

      const ready = await service.isSESReady('unverified@example.com', 'recipient@example.com');

      expect(ready).toBe(false);
    });

    it('should return false when configuration has errors', async () => {
      sesMock.on(GetAccountSendingEnabledCommand).resolves({ Enabled: true });
      sesMock.on(GetIdentityVerificationAttributesCommand).rejects(new Error('Error'));

      const ready = await service.isSESReady('sender@example.com', 'recipient@example.com');

      expect(ready).toBe(false);
    });
  });

  describe('clearCache', () => {
    it('should clear validation cache', async () => {
      sesMock.on(GetAccountSendingEnabledCommand).resolves({ Enabled: true });
      sesMock.on(GetIdentityVerificationAttributesCommand).resolves({
        VerificationAttributes: {
          'sender@example.com': { VerificationStatus: 'Success' },
          'recipient@example.com': { VerificationStatus: 'Success' },
        },
      });

      await service.validateEmailConfiguration('sender@example.com', 'recipient@example.com');
      expect(service.getCacheSize()).toBe(1);

      service.clearCache();
      expect(service.getCacheSize()).toBe(0);
    });
  });

  describe('getCacheSize', () => {
    it('should return cache size', async () => {
      sesMock.on(GetAccountSendingEnabledCommand).resolves({ Enabled: true });
      sesMock.on(GetIdentityVerificationAttributesCommand).resolves({
        VerificationAttributes: {
          'sender1@example.com': { VerificationStatus: 'Success' },
          'recipient1@example.com': { VerificationStatus: 'Success' },
          'sender2@example.com': { VerificationStatus: 'Success' },
          'recipient2@example.com': { VerificationStatus: 'Success' },
        },
      });

      expect(service.getCacheSize()).toBe(0);

      await service.validateEmailConfiguration('sender1@example.com', 'recipient1@example.com');
      expect(service.getCacheSize()).toBe(1);

      await service.validateEmailConfiguration('sender2@example.com', 'recipient2@example.com');
      expect(service.getCacheSize()).toBe(2);
    });
  });
});
