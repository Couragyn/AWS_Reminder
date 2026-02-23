import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { ILogger, IMetrics } from '../services/interfaces';
import { isReminderError, ValidationError } from '../utils/errors';
import { ErrorResponseDTO } from '../utils/dtos';

export async function withHandler<T>(
  handler: () => Promise<T>,
  handlerName: string,
  logger: ILogger,
  metrics: IMetrics
): Promise<T> {
  const startTime = Date.now();

  try {
    return await handler();
  } catch (error) {
    if (isReminderError(error)) {
      metrics.recordError(handlerName, error.code);
    } else {
      metrics.recordError(handlerName, 'INTERNAL_SERVER_ERROR');
    }
    throw error;
  } finally {
    metrics.recordLatency(handlerName, Date.now() - startTime);
  }
}

export function parseBody(event: APIGatewayProxyEvent): Record<string, any> | null {
  if (!event.body) {
    return null;
  }

  if (typeof event.body === 'string') {
    try {
      return JSON.parse(event.body);
    } catch {
      throw new ValidationError('Invalid JSON body');
    }
  }

  return event.body as Record<string, any>;
}

export function successResponse(
  statusCode: number,
  body: Record<string, any>
): APIGatewayProxyResult {
  return {
    statusCode,
    body: JSON.stringify(body),
    headers: {
      'Content-Type': 'application/json',
    },
  };
}

export function errorResponse(
  statusCode: number,
  error: string,
  code: string,
  requestId?: string
): APIGatewayProxyResult {
  const response: ErrorResponseDTO = {
    error,
    code,
    timestamp: new Date().toISOString(),
    requestId,
  };

  return {
    statusCode,
    body: JSON.stringify(response),
    headers: {
      'Content-Type': 'application/json',
    },
  };
}

export function getPathParameter(event: APIGatewayProxyEvent, paramName: string): string | null {
  return event.pathParameters?.[paramName] || null;
}

export function getQueryParameter(
  event: APIGatewayProxyEvent,
  paramName: string,
  defaultValue?: string
): string | undefined {
  return event.queryStringParameters?.[paramName] || defaultValue;
}

export function getRequestId(event: APIGatewayProxyEvent): string {
  return event.requestContext?.requestId || `local-${Date.now()}-${Math.random()}`;
}
