import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import { IEmailService, ILogger, IMetrics } from './interfaces';
import { withConditionalRetry } from '../utils/retry';
import { getAWSErrorType, toReminderError, isSESConfigurationError } from '../utils/awsErrors';
import { CircuitBreaker, globalCircuitBreakerRegistry } from '../utils/circuitBreaker';
import { SESValidationService } from './sesValidationService';

export class SESEmailService implements IEmailService {
  private senderEmail: string;
  private recipientEmail: string;
  private circuitBreaker: CircuitBreaker;
  private sesValidator: SESValidationService;
  private lastValidationAt: number = 0;
  private validationIntervalMs: number;

  constructor(
    private client: SESClient,
    private logger: ILogger,
    private metrics: IMetrics,
    senderEmail?: string,
    recipientEmail?: string
  ) {
    this.senderEmail = senderEmail || process.env.SENDER_EMAIL || 'noreply@example.com';
    this.recipientEmail =
      recipientEmail !== undefined ? recipientEmail : process.env.RECIPIENT_EMAIL || '';
    this.circuitBreaker = globalCircuitBreakerRegistry.getOrCreate('SES', {
      failureThreshold: 5,
      successThreshold: 2,
      timeout: 30000,
    });
    this.sesValidator = new SESValidationService(client, logger);
    this.validationIntervalMs = Math.max(
      60000,
      parseInt(process.env.SES_VALIDATION_INTERVAL_MS || '900000', 10)
    );

    if (!this.recipientEmail) {
      const errorMsg = 'RECIPIENT_EMAIL environment variable is not configured';
      this.logger.error(errorMsg);
      throw new Error(errorMsg);
    }
  }

  async sendReminderEmail(title: string, scheduledDate: number): Promise<void> {
    const dateString = new Date(scheduledDate).toLocaleString();

    try {
      await this.circuitBreaker.execute(async () => {
        await this.ensureSesValidation();

        await withConditionalRetry(
          async () => {
            const params = {
              Source: this.senderEmail,
              Destination: {
                ToAddresses: [this.recipientEmail],
              },
              Message: {
                Subject: {
                  Data: `Reminder: ${title}`,
                },
                Body: {
                  Html: {
                    Data: `
                      <html>
                        <body>
                          <h2>Reminder: ${this.escapeHtml(title)}</h2>
                          <p>This is your scheduled reminder.</p>
                          <p><strong>Scheduled Date:</strong> ${this.escapeHtml(dateString)}</p>
                          <hr />
                          <p>This email was sent by AWS Reminder Service.</p>
                        </body>
                      </html>
                    `,
                  },
                  Text: {
                    Data: `Reminder: ${this.escapeHtml(title)}\n\nThis is your scheduled reminder.\n\nScheduled Date: ${this.escapeHtml(dateString)}`,
                  },
                },
              },
            };

            await this.client.send(new SendEmailCommand(params));
          },
          {
            maxRetries: 3,
            initialDelayMs: 100,
            maxDelayMs: 3000,
          }
        );
      });

      this.logger.info(`Email sent successfully for reminder: ${title}`, {
        recipientEmail: this.recipientEmail,
      });
      this.metrics.recordReminderSent(true, 'SESEmailService');
    } catch (error) {
      this.logger.error(`Failed to send email for reminder: ${title}`, error);

      const errorType = getAWSErrorType(error);
      const errorMsg = error instanceof Error ? error.message : 'UNKNOWN_ERROR';
      this.metrics.recordEmailFailure(errorMsg);

      if (isSESConfigurationError(error)) {
        this.logger.error('SES configuration error - verify email identities', {
          senderEmail: this.senderEmail,
          recipientEmail: this.recipientEmail,
        });
      }

      throw toReminderError(error, `Failed to send email: ${errorMsg}`);
    }
  }

  private escapeHtml(text: string): string {
    const map: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;',
    };
    return text.replace(/[&<>"']/g, (m) => map[m]);
  }

  private async ensureSesValidation(): Promise<void> {
    const now = Date.now();
    if (now - this.lastValidationAt < this.validationIntervalMs) {
      return;
    }

    const validation = await this.sesValidator.validateEmailConfiguration(
      this.senderEmail,
      this.recipientEmail
    );
    this.lastValidationAt = now;
    if (validation.errors.length > 0) {
      this.logger.warn('SES validation issues', { errors: validation.errors });
    }
  }
}
