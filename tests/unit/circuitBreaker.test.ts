import { CircuitBreaker, CircuitBreakerState } from '../../src/utils/circuitBreaker';

describe('CircuitBreaker', () => {
  let breaker: CircuitBreaker;

  beforeEach(() => {
    breaker = new CircuitBreaker('test-service', {
      failureThreshold: 3,
      successThreshold: 2,
      timeout: 100,
    });
  });

  describe('initialization', () => {
    it('should start in CLOSED state', () => {
      expect(breaker.getState()).toBe(CircuitBreakerState.CLOSED);
    });

    it('should have zero failures initially', () => {
      const metrics = breaker.getMetrics();
      expect(metrics.failures).toBe(0);
      expect(metrics.successes).toBe(0);
    });
  });

  describe('successful calls', () => {
    it('should increment success count on success', async () => {
      const result = await breaker.execute(async () => 'success');

      expect(result).toBe('success');
      const metrics = breaker.getMetrics();
      expect(metrics.successes).toBe(1);
    });

    it('should return successful value', async () => {
      const value = { id: 123, name: 'test' };
      const result = await breaker.execute(async () => value);

      expect(result).toEqual(value);
    });
  });

  describe('failing calls', () => {
    it('should transition to OPEN after threshold failures', async () => {
      const error = new Error('Test error');

      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(async () => {
            throw error;
          });
        } catch {
          // Expected
        }
      }

      expect(breaker.getState()).toBe(CircuitBreakerState.OPEN);
    });

    it('should reject calls when OPEN', async () => {
      const error = new Error('Test error');

      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(async () => {
            throw error;
          });
        } catch {
          // Expected
        }
      }

      await expect(breaker.execute(async () => 'success')).rejects.toThrow(
        /Circuit breaker is OPEN/
      );
    });

    it('should move to HALF_OPEN after timeout', async () => {
      const error = new Error('Test error');

      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(async () => {
            throw error;
          });
        } catch {
          // Expected
        }
      }

      expect(breaker.getState()).toBe(CircuitBreakerState.OPEN);

      await new Promise((resolve) => setTimeout(resolve, 150));

      const result = await breaker.execute(async () => 'ok');

      expect(result).toBe('ok');
      expect(breaker.getState()).toBe(CircuitBreakerState.HALF_OPEN);
    });
  });

  describe('HALF_OPEN state', () => {
    it('should transition to CLOSED on success threshold', async () => {
      const testBreaker = new CircuitBreaker('test-service', {
        failureThreshold: 3,
        successThreshold: 2,
        timeout: 100,
        halfOpenRequests: 2,
      });

      const error = new Error('Test error');

      for (let i = 0; i < 3; i++) {
        try {
          await testBreaker.execute(async () => {
            throw error;
          });
        } catch {
          // Expected
        }
      }

      await new Promise((resolve) => setTimeout(resolve, 150));

      const result1 = await testBreaker.execute(async () => 'success1');
      expect(result1).toBe('success1');

      const result2 = await testBreaker.execute(async () => 'success2');
      expect(result2).toBe('success2');

      expect(testBreaker.getState()).toBe(CircuitBreakerState.CLOSED);
    });

    it('should return to OPEN on failure in HALF_OPEN', async () => {
      const error = new Error('Test error');

      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(async () => {
            throw error;
          });
        } catch {
          // Expected
        }
      }

      await new Promise((resolve) => setTimeout(resolve, 150));

      await expect(
        breaker.execute(async () => {
          throw error;
        })
      ).rejects.toThrow('Test error');

      expect(breaker.getState()).toBe(CircuitBreakerState.OPEN);
    });
  });

  describe('reset', () => {
    it('should reset to CLOSED state', async () => {
      const error = new Error('Test error');

      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(async () => {
            throw error;
          });
        } catch {
          // Expected
        }
      }

      expect(breaker.getState()).toBe(CircuitBreakerState.OPEN);

      breaker.reset();

      expect(breaker.getState()).toBe(CircuitBreakerState.CLOSED);
      const metrics = breaker.getMetrics();
      expect(metrics.failures).toBe(0);
      expect(metrics.successes).toBe(0);
    });
  });

  describe('getStatus', () => {
    it('should return status string', () => {
      const status = breaker.getStatus();

      expect(status).toContain('test-service');
      expect(status).toContain(CircuitBreakerState.CLOSED);
    });
  });
});
