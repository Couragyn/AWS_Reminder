import { ReminderError } from './errors';

export enum AWSErrorType {
  // DynamoDB
  VALIDATION = 'ValidationException',
  THROTTLED = 'ThrottlingException',
  RESOURCE_NOT_FOUND = 'ResourceNotFoundException',
  PROVISIONED_THROUGHPUT = 'ProvisionedThroughputExceededException',
  CONDITIONAL_FAILED = 'ConditionalCheckFailedException',
  TRANSACTION_FAILED = 'TransactionConflictException',

  // SES
  MESSAGE_REJECTED = 'MessageRejected',
  MAIL_FROM_DOMAIN_NOT_VERIFIED = 'MailFromDomainNotVerified',
  CONFIG_SET_NOT_EXISTS = 'ConfigurationSetDoesNotExistException',
  ACCOUNT_NOT_VERIFIED = 'AccountNotVerified',

  // Common service errors
  SERVICE_UNAVAILABLE = 'ServiceUnavailableException',
  INTERNAL_FAILURE = 'InternalFailure',
  REQUEST_LIMIT = 'RequestLimitExceededException',
  TIMEOUT = 'TimeoutError',
  NETWORK = 'NetworkingError',
  NOT_FOUND = 'NotFound',
  ACCESS_DENIED = 'AccessDenied',
  INVALID_PARAMETER = 'InvalidParameterException',

  UNKNOWN = 'UNKNOWN',
}

export interface AWSError extends Error {
  Code?: string;
  __type?: string;
  name: string;
  message: string;
}

export function getAWSErrorType(error: unknown): AWSErrorType {
  if (!error || typeof error !== 'object') {
    return AWSErrorType.UNKNOWN;
  }

  const err = error as Record<string, any>;

  const code = err.Code || err.__type || err.name || err.code || err.constructor?.name || '';

  if (!code) {
    return AWSErrorType.UNKNOWN;
  }

  // Match against known AWS error types
  const codeStr = String(code);

  // Extract just the error name if it has a full type like "com.amazon.coral.service#ServiceUnavailableException"
  const errorName = codeStr.includes('#') ? codeStr.split('#')[1] : codeStr;

  return Object.values(AWSErrorType).includes(errorName as any)
    ? (errorName as AWSErrorType)
    : AWSErrorType.UNKNOWN;
}

export function isRetryableAWSError(error: unknown): boolean {
  const errorType = getAWSErrorType(error);

  const retryableErrors = [
    AWSErrorType.THROTTLED,
    AWSErrorType.PROVISIONED_THROUGHPUT,
    AWSErrorType.SERVICE_UNAVAILABLE,
    AWSErrorType.REQUEST_LIMIT,
    AWSErrorType.TIMEOUT,
    AWSErrorType.NETWORK,
    AWSErrorType.INTERNAL_FAILURE,
  ];

  return retryableErrors.includes(errorType);
}

export function isPermanentAWSError(error: unknown): boolean {
  const errorType = getAWSErrorType(error);

  const permanentErrors = [
    AWSErrorType.VALIDATION,
    AWSErrorType.RESOURCE_NOT_FOUND,
    AWSErrorType.CONDITIONAL_FAILED,
    AWSErrorType.MESSAGE_REJECTED,
    AWSErrorType.MAIL_FROM_DOMAIN_NOT_VERIFIED,
    AWSErrorType.CONFIG_SET_NOT_EXISTS,
    AWSErrorType.ACCOUNT_NOT_VERIFIED,
    AWSErrorType.ACCESS_DENIED,
    AWSErrorType.INVALID_PARAMETER,
  ];

  return permanentErrors.includes(errorType);
}

export function toReminderError(error: unknown, message: string): ReminderError {
  const errorType = getAWSErrorType(error);

  const errorStatusMap: Record<AWSErrorType, [number, string]> = {
    [AWSErrorType.VALIDATION]: [400, 'Validation failed'],
    [AWSErrorType.THROTTLED]: [503, 'Service temporarily overloaded'],
    [AWSErrorType.RESOURCE_NOT_FOUND]: [404, 'Resource not found'],
    [AWSErrorType.PROVISIONED_THROUGHPUT]: [503, 'Database throughput exceeded'],
    [AWSErrorType.CONDITIONAL_FAILED]: [409, 'Conflict - condition failed'],
    [AWSErrorType.TRANSACTION_FAILED]: [409, 'Transaction conflict'],
    [AWSErrorType.MESSAGE_REJECTED]: [422, 'Email rejected by SES'],
    [AWSErrorType.MAIL_FROM_DOMAIN_NOT_VERIFIED]: [422, 'Sender email not verified in SES'],
    [AWSErrorType.CONFIG_SET_NOT_EXISTS]: [422, 'SES configuration missing'],
    [AWSErrorType.ACCOUNT_NOT_VERIFIED]: [422, 'AWS account not verified for SES'],
    [AWSErrorType.SERVICE_UNAVAILABLE]: [503, 'AWS service unavailable'],
    [AWSErrorType.INTERNAL_FAILURE]: [500, 'AWS internal error'],
    [AWSErrorType.REQUEST_LIMIT]: [503, 'Rate limit exceeded'],
    [AWSErrorType.TIMEOUT]: [504, 'Request timeout'],
    [AWSErrorType.NETWORK]: [503, 'Network error'],
    [AWSErrorType.NOT_FOUND]: [404, 'Resource not found'],
    [AWSErrorType.ACCESS_DENIED]: [403, 'Access denied'],
    [AWSErrorType.INVALID_PARAMETER]: [400, 'Invalid parameter'],
    [AWSErrorType.UNKNOWN]: [500, 'Internal server error'],
  };

  const [statusCode, defaultMessage] = errorStatusMap[errorType] || [500, 'Internal server error'];
  return new ReminderError(message || defaultMessage, statusCode, String(errorType));
}

export function isSESConfigurationError(error: unknown): boolean {
  const errorType = getAWSErrorType(error);
  return [
    AWSErrorType.MAIL_FROM_DOMAIN_NOT_VERIFIED,
    AWSErrorType.CONFIG_SET_NOT_EXISTS,
    AWSErrorType.ACCOUNT_NOT_VERIFIED,
  ].includes(errorType);
}

export function isDynamoDBError(error: unknown): boolean {
  const errorType = getAWSErrorType(error);
  return [
    AWSErrorType.THROTTLED,
    AWSErrorType.PROVISIONED_THROUGHPUT,
    AWSErrorType.VALIDATION,
    AWSErrorType.CONDITIONAL_FAILED,
  ].includes(errorType);
}
