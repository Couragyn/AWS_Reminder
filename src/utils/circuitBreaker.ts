export enum CircuitBreakerState {
  CLOSED = 'CLOSED',
  OPEN = 'OPEN',
  HALF_OPEN = 'HALF_OPEN',
}

export interface CircuitBreakerConfig {
  failureThreshold?: number;
  successThreshold?: number;
  timeout?: number;
  halfOpenRequests?: number;
}

interface CircuitBreakerMetrics {
  failures: number;
  successes: number;
  lastFailureTime: number | null;
  totalRequests: number;
  lastOpenTime: number | null;
}

export class CircuitBreaker {
  private state: CircuitBreakerState = CircuitBreakerState.CLOSED;
  private metrics: CircuitBreakerMetrics = {
    failures: 0,
    successes: 0,
    lastFailureTime: null,
    totalRequests: 0,
    lastOpenTime: null,
  };

  private config: Required<CircuitBreakerConfig>;
  private halfOpenRequestCount = 0;

  constructor(
    private serviceName: string,
    config: CircuitBreakerConfig = {}
  ) {
    this.config = {
      failureThreshold: config.failureThreshold ?? 5,
      successThreshold: config.successThreshold ?? 2,
      timeout: config.timeout ?? 30000,
      halfOpenRequests: config.halfOpenRequests ?? 2,
    };
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === CircuitBreakerState.OPEN) {
      if (this.shouldAttemptReset()) {
        this.state = CircuitBreakerState.HALF_OPEN;
        this.metrics.successes = 0;
        this.metrics.failures = 0;
        this.halfOpenRequestCount = 0;
      } else {
        throw new Error(
          `Circuit breaker is OPEN for ${this.serviceName}. Service temporarily unavailable.`
        );
      }
    }

    if (
      this.state === CircuitBreakerState.HALF_OPEN &&
      this.halfOpenRequestCount >= this.config.halfOpenRequests
    ) {
      throw new Error(
        `Circuit breaker is HALF_OPEN for ${this.serviceName}. Max requests exceeded.`
      );
    }

    try {
      if (this.state === CircuitBreakerState.HALF_OPEN) {
        this.halfOpenRequestCount++;
      }

      const result = await fn();

      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  private onSuccess(): void {
    this.metrics.totalRequests++;
    this.metrics.successes++;

    if (this.state === CircuitBreakerState.HALF_OPEN) {
      if (this.metrics.successes >= this.config.successThreshold) {
        this.resetCircuitBreaker();
      }
    }
  }

  private onFailure(): void {
    this.metrics.totalRequests++;
    this.metrics.lastFailureTime = Date.now();

    if (this.state === CircuitBreakerState.CLOSED) {
      this.metrics.failures++;
      if (this.metrics.failures >= this.config.failureThreshold) {
        this.openCircuitBreaker();
      }
    } else if (this.state === CircuitBreakerState.HALF_OPEN) {
      this.openCircuitBreaker();
    }
  }

  private openCircuitBreaker(): void {
    this.state = CircuitBreakerState.OPEN;
    this.metrics.lastOpenTime = Date.now();
    this.halfOpenRequestCount = 0;
  }

  private resetCircuitBreaker(): void {
    this.state = CircuitBreakerState.CLOSED;
    this.metrics.failures = 0;
    this.metrics.successes = 0;
    this.halfOpenRequestCount = 0;
  }

  private shouldAttemptReset(): boolean {
    const lastOpenTime = this.metrics.lastOpenTime || 0;
    return Date.now() - lastOpenTime >= this.config.timeout;
  }

  getState(): CircuitBreakerState {
    return this.state;
  }

  getMetrics() {
    return { ...this.metrics };
  }

  reset(): void {
    this.state = CircuitBreakerState.CLOSED;
    this.metrics = {
      failures: 0,
      successes: 0,
      lastFailureTime: null,
      totalRequests: 0,
      lastOpenTime: null,
    };
    this.halfOpenRequestCount = 0;
  }

  getStatus(): string {
    return `${this.serviceName}: ${this.state} (failures: ${this.metrics.failures}, successes: ${this.metrics.successes})`;
  }
}

export class CircuitBreakerRegistry {
  private breakers: Map<string, CircuitBreaker> = new Map();

  getOrCreate(serviceName: string, config?: CircuitBreakerConfig): CircuitBreaker {
    if (!this.breakers.has(serviceName)) {
      this.breakers.set(serviceName, new CircuitBreaker(serviceName, config));
    }
    return this.breakers.get(serviceName)!;
  }

  get(serviceName: string): CircuitBreaker | undefined {
    return this.breakers.get(serviceName);
  }

  getAll(): Map<string, CircuitBreaker> {
    return new Map(this.breakers);
  }

  resetAll(): void {
    this.breakers.forEach((breaker) => breaker.reset());
  }

  getAllStatus(): string[] {
    return Array.from(this.breakers.values()).map((b) => b.getStatus());
  }
}

export const globalCircuitBreakerRegistry = new CircuitBreakerRegistry();
