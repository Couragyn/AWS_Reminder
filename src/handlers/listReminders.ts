import { APIGatewayProxyHandler } from 'aws-lambda';
import { getServiceContainer } from '../services/container';
import { validateInput, PaginationSchema } from '../utils/schemas';
import {
  withHandler,
  successResponse,
  errorResponse,
  getQueryParameter,
  getRequestId,
} from './utilities';
import { isReminderError } from '../utils/errors';
import { toReminderDTO } from '../utils/dtos';

export const handler: APIGatewayProxyHandler = async (event, _context) => {
  const requestId = getRequestId(event);
  const container = getServiceContainer();
  const logger = container.getLogger();
  const metrics = container.getMetrics();
  const reminderService = container.getReminderService();

  logger.setContext({
    requestId,
    handlerName: 'listReminders',
    httpMethod: event.httpMethod,
    path: event.path,
  });

  try {
    const limitParam = getQueryParameter(event, 'limit');
    const lastEvaluatedKey = getQueryParameter(event, 'lastEvaluatedKey');
    const sortParam = getQueryParameter(event, 'sort');

    const paginationValidation = validateInput(PaginationSchema, {
      limit: limitParam,
      lastEvaluatedKey,
      sort: sortParam,
    });
    if (!paginationValidation.success) {
      logger.warn('Invalid pagination parameters', { limit: limitParam, lastEvaluatedKey });
      return errorResponse(400, 'Invalid pagination parameters', 'VALIDATION_ERROR', requestId);
    }

    const limit = paginationValidation.data.limit;
    const sort = paginationValidation.data.sort || 'asc';

    logger.info('Listing reminders', { limit, sort, hasLastKey: !!lastEvaluatedKey });

    const result = await withHandler(
      () => reminderService.listReminders(limit, lastEvaluatedKey, sort),
      'listReminders',
      logger,
      metrics
    );

    logger.info('Reminders fetched successfully', {
      returned: result.items.length,
      hasMore: result.hasMore,
    });

    return successResponse(200, {
      success: true,
      reminders: result.items.map(toReminderDTO),
      pagination: {
        limit,
        hasMore: result.hasMore,
        lastEvaluatedKey: result.lastEvaluatedKey,
      },
    });
  } catch (error) {
    logger.error('Handler error', error);

    if (isReminderError(error)) {
      return errorResponse(error.statusCode, error.message, error.code, requestId);
    }

    return errorResponse(500, 'Failed to list reminders', 'INTERNAL_SERVER_ERROR', requestId);
  } finally {
    logger.clearContext();
  }
};
