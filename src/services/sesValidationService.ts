import {
  SESClient,
  GetAccountSendingEnabledCommand,
  GetIdentityVerificationAttributesCommand,
} from '@aws-sdk/client-ses';
import { ILogger } from './interfaces';

export interface SESValidationResult {
  senderVerified: boolean;
  recipientVerified: boolean;
  sandboxMode: boolean;
  sendingEnabled: boolean;
  errors: string[];
}

export class SESValidationService {
  private validationCache: Map<string, { result: SESValidationResult; timestamp: number }> =
    new Map();
  private cacheTimeoutMs: number;

  constructor(
    private sesClient: SESClient,
    private logger: ILogger,
    cacheTimeoutMs?: number
  ) {
    // Default 5 minutes, but allow override
    this.cacheTimeoutMs = cacheTimeoutMs ?? 5 * 60 * 1000;
  }

  async validateEmailConfiguration(
    senderEmail: string,
    recipientEmail: string
  ): Promise<SESValidationResult> {
    const cacheKey = `${senderEmail}:${recipientEmail}`;
    const cached = this.validationCache.get(cacheKey);

    if (cached && Date.now() - cached.timestamp < this.cacheTimeoutMs) {
      this.logger.debug('Using cached SES validation result', { cacheKey });
      return cached.result;
    }

    const errors: string[] = [];
    const result: SESValidationResult = {
      senderVerified: false,
      recipientVerified: false,
      sandboxMode: false,
      sendingEnabled: true,
      errors: [],
    };

    try {
      try {
        const statusResponse = await this.sesClient.send(new GetAccountSendingEnabledCommand({}));
        result.sendingEnabled = statusResponse.Enabled ?? true;
        // Sandbox mode is indicated when sending is disabled or account restrictions are in place
        result.sandboxMode = !result.sendingEnabled;

        if (!result.sendingEnabled) {
          errors.push('SES account sending is disabled');
        }
      } catch (error) {
        // Some credential levels don't allow this check
        this.logger.warn('Could not verify SES sending status', error);
      }

      try {
        result.senderVerified = await this.isIdentityVerified(senderEmail);
        if (!result.senderVerified) {
          errors.push(`Sender email not verified: ${senderEmail}`);
          this.logger.warn('Sender email not verified in SES', { senderEmail });
        }
      } catch (error) {
        errors.push(`Unable to check sender email verification: ${senderEmail}`);
        this.logger.warn('Could not verify sender email in SES', { senderEmail });
      }

      // Check recipient verification (required in sandbox mode, optional in production)
      try {
        result.recipientVerified = await this.isIdentityVerified(recipientEmail);
        if (!result.recipientVerified && result.sandboxMode) {
          errors.push(`Recipient email not verified: ${recipientEmail}`);
          this.logger.warn('Recipient email not verified in SES (required in sandbox mode)', {
            recipientEmail,
          });
        }
      } catch (error) {
        // Only report errors for recipient verification if in sandbox mode (it's required there)
        if (result.sandboxMode) {
          errors.push(`Unable to check recipient email verification: ${recipientEmail}`);
        }
        this.logger.warn('Could not verify recipient email in SES', { recipientEmail });
      }

      result.errors = errors;

      this.validationCache.set(cacheKey, {
        result: { ...result },
        timestamp: Date.now(),
      });

      if (errors.length > 0) {
        this.logger.warn('SES validation issues detected', { senderEmail, recipientEmail, errors });
      }

      return result;
    } catch (error) {
      this.logger.error('Error during SES validation', error);
      return {
        ...result,
        errors: [...errors, 'SES validation check failed'],
      };
    }
  }

  private async isIdentityVerified(email: string): Promise<boolean> {
    const response = await this.sesClient.send(
      new GetIdentityVerificationAttributesCommand({
        Identities: [email],
      })
    );

    const attributes = response.VerificationAttributes?.[email];
    return attributes?.VerificationStatus === 'Success';
  }

  async isSESReady(senderEmail: string, recipientEmail: string): Promise<boolean> {
    const result = await this.validateEmailConfiguration(senderEmail, recipientEmail);
    return (
      result.senderVerified &&
      result.sendingEnabled &&
      (result.sandboxMode ? result.recipientVerified : true) &&
      result.errors.length === 0
    );
  }

  clearCache(): void {
    this.validationCache.clear();
    this.logger.debug('Cleared SES validation cache');
  }

  getCacheSize(): number {
    return this.validationCache.size;
  }
}
