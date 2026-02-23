import {
  AWSErrorType,
  getAWSErrorType,
  isRetryableAWSError,
  isPermanentAWSError,
  toReminderError,
  isSESConfigurationError,
  isDynamoDBError,
} from '../../src/utils/awsErrors';

describe('AWS Error Handling', () => {
  describe('getAWSErrorType', () => {
    it('should detect DynamoDB validation errors', () => {
      const error = new Error('ValidationException');
      (error as any).Code = 'ValidationException';

      expect(getAWSErrorType(error)).toBe(AWSErrorType.VALIDATION);
    });

    it('should detect throttling errors', () => {
      const error = new Error('ThrottlingException');
      (error as any).__type = 'ThrottlingException';

      expect(getAWSErrorType(error)).toBe(AWSErrorType.THROTTLED);
    });

    it('should detect SES message rejected errors', () => {
      const error = new Error('MessageRejected');
      (error as any).Code = 'MessageRejected';

      expect(getAWSErrorType(error)).toBe(AWSErrorType.MESSAGE_REJECTED);
    });

    it('should return UNKNOWN for unrecognized errors', () => {
      const error = Object.create(null); // Create object without .name property

      expect(getAWSErrorType(error)).toBe(AWSErrorType.UNKNOWN);
    });

    it('should handle errors with full type paths', () => {
      const error = new Error('ServiceUnavailable');
      (error as any).__type = 'com.amazon.coral.service#ServiceUnavailableException';

      expect(getAWSErrorType(error)).toBe(AWSErrorType.SERVICE_UNAVAILABLE);
    });
  });

  describe('isRetryableAWSError', () => {
    it('should identify throttling as retryable', () => {
      const error = new Error('ThrottlingException');
      (error as any).Code = 'ThrottlingException';

      expect(isRetryableAWSError(error)).toBe(true);
    });

    it('should identify service unavailable as retryable', () => {
      const error = new Error('ServiceUnavailableException');
      (error as any).Code = 'ServiceUnavailableException';

      expect(isRetryableAWSError(error)).toBe(true);
    });

    it('should not identify validation errors as retryable', () => {
      const error = new Error('ValidationException');
      (error as any).Code = 'ValidationException';

      expect(isRetryableAWSError(error)).toBe(false);
    });

    it('should not identify message rejected as retryable', () => {
      const error = new Error('MessageRejected');
      (error as any).Code = 'MessageRejected';

      expect(isRetryableAWSError(error)).toBe(false);
    });
  });

  describe('isPermanentAWSError', () => {
    it('should identify validation as permanent', () => {
      const error = new Error('ValidationException');
      (error as any).Code = 'ValidationException';

      expect(isPermanentAWSError(error)).toBe(true);
    });

    it('should identify not found as permanent', () => {
      const error = new Error('ResourceNotFoundException');
      (error as any).Code = 'ResourceNotFoundException';

      expect(isPermanentAWSError(error)).toBe(true);
    });

    it('should not identify throttling as permanent', () => {
      const error = new Error('ThrottlingException');
      (error as any).Code = 'ThrottlingException';

      expect(isPermanentAWSError(error)).toBe(false);
    });
  });

  describe('toReminderError', () => {
    it('should convert validation error to 400', () => {
      const error = new Error('ValidationException');
      (error as any).Code = 'ValidationException';

      const reminderError = toReminderError(error, 'Custom message');

      expect(reminderError.statusCode).toBe(400);
      expect(reminderError.code).toBe(AWSErrorType.VALIDATION);
    });

    it('should convert throttling to 503', () => {
      const error = new Error('ThrottlingException');
      (error as any).Code = 'ThrottlingException';

      const reminderError = toReminderError(error, 'Throttled');

      expect(reminderError.statusCode).toBe(503);
    });

    it('should convert message rejected to 422', () => {
      const error = new Error('MessageRejected');
      (error as any).Code = 'MessageRejected';

      const reminderError = toReminderError(error, 'Email rejected');

      expect(reminderError.statusCode).toBe(422);
    });

    it('should use provided message', () => {
      const error = new Error('Original');
      const customMessage = 'Custom error message';

      const reminderError = toReminderError(error, customMessage);

      expect(reminderError.message).toBe(customMessage);
    });
  });

  describe('isSESConfigurationError', () => {
    it('should identify mail from domain not verified', () => {
      const error = new Error('MailFromDomainNotVerified');
      (error as any).Code = 'MailFromDomainNotVerified';

      expect(isSESConfigurationError(error)).toBe(true);
    });

    it('should identify config set not exists', () => {
      const error = new Error('ConfigurationSetDoesNotExistException');
      (error as any).Code = 'ConfigurationSetDoesNotExistException';

      expect(isSESConfigurationError(error)).toBe(true);
    });

    it('should not identify other errors as SES configuration', () => {
      const error = new Error('ValidationException');
      (error as any).Code = 'ValidationException';

      expect(isSESConfigurationError(error)).toBe(false);
    });
  });

  describe('isDynamoDBError', () => {
    it('should identify throttling as DynamoDB error', () => {
      const error = new Error('ThrottlingException');
      (error as any).Code = 'ThrottlingException';

      expect(isDynamoDBError(error)).toBe(true);
    });

    it('should identify validation as DynamoDB error', () => {
      const error = new Error('ValidationException');
      (error as any).Code = 'ValidationException';

      expect(isDynamoDBError(error)).toBe(true);
    });

    it('should not identify message rejected as DynamoDB error', () => {
      const error = new Error('MessageRejected');
      (error as any).Code = 'MessageRejected';

      expect(isDynamoDBError(error)).toBe(false);
    });
  });
});
