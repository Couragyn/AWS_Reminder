import { isRetryableAWSError, isPermanentAWSError } from './awsErrors';

export interface RetryOptions {
  maxRetries?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  backoffMultiplier?: number;
  jitterFactor?: number;
}

const DEFAULT_OPTIONS: RetryOptions = {
  maxRetries: 3,
  initialDelayMs: 100,
  maxDelayMs: 5000,
  backoffMultiplier: 2,
  jitterFactor: 0.1,
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function calculateDelay(attempt: number, options: RetryOptions = DEFAULT_OPTIONS): number {
  const mergedOptions = { ...DEFAULT_OPTIONS, ...options };
  const exponentialDelay =
    (mergedOptions.initialDelayMs || 100) * Math.pow(mergedOptions.backoffMultiplier || 2, attempt);
  const cappedDelay = Math.min(exponentialDelay, mergedOptions.maxDelayMs || 5000);

  const jitter = cappedDelay * (mergedOptions.jitterFactor || 0.1) * Math.random();

  return cappedDelay + jitter;
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = DEFAULT_OPTIONS,
  onRetry?: (attempt: number, error: Error) => void
): Promise<T> {
  const mergedOptions = { ...DEFAULT_OPTIONS, ...options };
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < (mergedOptions.maxRetries || 3) + 1; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      if (attempt === (mergedOptions.maxRetries || 3)) {
        throw lastError;
      }

      const delay = calculateDelay(attempt, mergedOptions);
      if (onRetry) {
        onRetry(attempt + 1, lastError);
      }

      await sleep(delay);
    }
  }

  throw new Error('Retry loop exited unexpectedly');
}

export function isRetryableError(error: unknown): boolean {
  if (!error) {
    return false;
  }

  if (isRetryableAWSError(error)) {
    return true;
  }

  if (!(error instanceof Error)) {
    return false;
  }

  const retryablePatterns = [
    'timeout',
    'econnrefused',
    'econnreset',
    'etimedout',
    'ehostunreach',
    'enetunreach',
    'networkingerror',
  ];

  const message = error.message.toLowerCase();
  return retryablePatterns.some((pattern) => message.includes(pattern));
}

export async function withConditionalRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = DEFAULT_OPTIONS
): Promise<T> {
  const mergedOptions = { ...DEFAULT_OPTIONS, ...options };
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < (mergedOptions.maxRetries || 3) + 1; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      if (isPermanentAWSError(error)) {
        throw lastError;
      }

      if (!isRetryableError(lastError) || attempt === (mergedOptions.maxRetries || 3)) {
        throw lastError;
      }

      const delay = calculateDelay(attempt, mergedOptions);
      await sleep(delay);
    }
  }

  throw new Error('Conditional retry loop exited unexpectedly');
}
