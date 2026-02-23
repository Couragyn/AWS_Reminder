export interface LogContext {
  requestId?: string;
  userId?: string;
  handlerName?: string;
  httpMethod?: string;
  path?: string;
  sourceIp?: string;
  [key: string]: string | number | boolean | undefined;
}

export class Logger {
  private context: LogContext = {};

  setContext(context: LogContext): void {
    this.context = { ...this.context, ...context };
  }

  getContext(): LogContext {
    return this.context;
  }

  clearContext(): void {
    this.context = {};
  }

  info(message: string, data?: any): void {
    this.log('INFO', message, data);
  }

  error(message: string, error?: any, data?: any): void {
    this.log('ERROR', message, {
      ...data,
      error:
        error instanceof Error
          ? {
              message: error.message,
              stack: error.stack,
              name: error.name,
            }
          : error,
    });
  }

  warn(message: string, data?: any): void {
    this.log('WARN', message, data);
  }

  debug(message: string, data?: any): void {
    this.log('DEBUG', message, data);
  }

  private log(level: string, message: string, data?: any): void {
    const logEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...this.context,
      ...(data && { data }),
    };

    if (level === 'ERROR') {
      console.error(JSON.stringify(logEntry));
    } else if (level === 'WARN') {
      console.warn(JSON.stringify(logEntry));
    } else {
      console.log(JSON.stringify(logEntry));
    }
  }
}

export const logger = new Logger();
