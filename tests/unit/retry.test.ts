import { withRetry, withConditionalRetry, isRetryableError } from '../../src/utils/retry';

describe('Retry Logic', () => {
  describe('isRetryableError', () => {
    it('should identify timeout as retryable', () => {
      const error = new Error('timeout occurred');
      expect(isRetryableError(error)).toBe(true);
    });

    it('should identify connection refused as retryable', () => {
      const error = new Error('ECONNREFUSED');
      expect(isRetryableError(error)).toBe(true);
    });

    it('should identify network error as retryable', () => {
      const error = new Error('NetworkingError');
      expect(isRetryableError(error)).toBe(true);
    });

    it('should not identify validation error as retryable', () => {
      const error = new Error('ValidationException');
      expect(isRetryableError(error)).toBe(false);
    });

    it('should handle non-Error types', () => {
      expect(isRetryableError(null)).toBe(false);
      expect(isRetryableError(undefined)).toBe(false);
      expect(isRetryableError('string error')).toBe(false);
    });

    it('should identify AWS service unavailable as retryable', () => {
      const error = new Error('ServiceUnavailableException');
      (error as any).Code = 'ServiceUnavailableException';
      expect(isRetryableError(error)).toBe(true);
    });

    it('should identify DynamoDB throttling as retryable', () => {
      const error = new Error('ThrottlingException');
      (error as any).Code = 'ThrottlingException';
      expect(isRetryableError(error)).toBe(true);
    });
  });

  describe('withRetry', () => {
    it('should succeed on first attempt', async () => {
      const fn = jest.fn().mockResolvedValue('success');

      const result = await withRetry(fn);

      expect(result).toBe('success');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should retry on failure and succeed', async () => {
      const fn = jest
        .fn()
        .mockRejectedValueOnce(new Error('Fail'))
        .mockResolvedValueOnce('success');

      const result = await withRetry(fn, { maxRetries: 2 });

      expect(result).toBe('success');
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('should call onRetry callback', async () => {
      const onRetry = jest.fn();
      const fn = jest
        .fn()
        .mockRejectedValueOnce(new Error('Fail'))
        .mockResolvedValueOnce('success');

      await withRetry(fn, { maxRetries: 1 }, onRetry);

      expect(onRetry).toHaveBeenCalledWith(1, expect.any(Error));
    });

    it('should throw after max retries exceeded', async () => {
      const error = new Error('Permanent failure');
      const fn = jest.fn().mockRejectedValue(error);

      await expect(withRetry(fn, { maxRetries: 2 })).rejects.toThrow('Permanent failure');

      expect(fn).toHaveBeenCalledTimes(3);
    });

    it('should use exponential backoff', async () => {
      jest.useFakeTimers();
      const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0);
      const setTimeoutSpy = jest.spyOn(global, 'setTimeout');
      const fn = jest
        .fn()
        .mockRejectedValueOnce(new Error('Fail'))
        .mockRejectedValueOnce(new Error('Fail'))
        .mockResolvedValueOnce('success');

      const promise = withRetry(fn, { maxRetries: 2, initialDelayMs: 50 });
      await jest.runAllTimersAsync();
      await promise;

      // Verify delays increase exponentially: 50, 100, ...
      const delay1 = setTimeoutSpy.mock.calls[0]?.[1] as number;
      const delay2 = setTimeoutSpy.mock.calls[1]?.[1] as number;
      expect(delay1).toBe(50);
      expect(delay2).toBe(100);
      expect(delay2).toBeGreaterThan(delay1);
      setTimeoutSpy.mockRestore();
      randomSpy.mockRestore();
      jest.useRealTimers();
    });

    it('should cap maximum delay', async () => {
      jest.useFakeTimers();
      const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0);
      const setTimeoutSpy = jest.spyOn(global, 'setTimeout');
      const fn = jest
        .fn()
        .mockRejectedValueOnce(new Error('Fail'))
        .mockRejectedValueOnce(new Error('Fail'))
        .mockResolvedValueOnce('success');

      const promise = withRetry(fn, {
        maxRetries: 2,
        initialDelayMs: 100,
        maxDelayMs: 200,
        backoffMultiplier: 10,
      });
      await jest.runAllTimersAsync();
      await promise;

      // Verify: 100ms, then would be 1000ms but capped at 200ms
      const delay1 = setTimeoutSpy.mock.calls[0]?.[1] as number;
      const delay2 = setTimeoutSpy.mock.calls[1]?.[1] as number;
      expect(delay1).toBe(100);
      expect(delay2).toBe(200);
      expect(delay2).toBeLessThanOrEqual(200);
      setTimeoutSpy.mockRestore();
      randomSpy.mockRestore();
      jest.useRealTimers();
    });
  });

  describe('withConditionalRetry', () => {
    it('should succeed on first attempt', async () => {
      const fn = jest.fn().mockResolvedValue('success');

      const result = await withConditionalRetry(fn);

      expect(result).toBe('success');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should retry on retryable error', async () => {
      jest.useFakeTimers();
      const fn = jest
        .fn()
        .mockRejectedValueOnce(new Error('ECONNREFUSED'))
        .mockResolvedValueOnce('success');

      const promise = withConditionalRetry(fn, { maxRetries: 1, initialDelayMs: 10 });
      await jest.runAllTimersAsync();
      const result = await promise;

      expect(result).toBe('success');
      expect(fn).toHaveBeenCalledTimes(2);
      jest.useRealTimers();
    });

    it('should NOT retry on permanent AWS error', async () => {
      const error = new Error('ValidationException');
      (error as any).Code = 'ValidationException';
      const fn = jest.fn().mockRejectedValue(error);

      await expect(withConditionalRetry(fn)).rejects.toThrow('ValidationException');

      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should NOT retry on non-retryable error', async () => {
      const fn = jest.fn().mockRejectedValue(new Error('Custom error'));

      await expect(withConditionalRetry(fn)).rejects.toThrow('Custom error');

      expect(fn).toHaveBeenCalledTimes(1);
    });
  });
});
