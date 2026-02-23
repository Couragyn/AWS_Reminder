import { APIGatewayProxyHandler } from 'aws-lambda';
import { getServiceContainer } from '../services/container';
import {
  withHandler,
  successResponse,
  errorResponse,
  getPathParameter,
  getRequestId,
} from './utilities';
import { isReminderError } from '../utils/errors';

export const handler: APIGatewayProxyHandler = async (event, _context) => {
  const requestId = getRequestId(event);
  const container = getServiceContainer();
  const logger = container.getLogger();
  const metrics = container.getMetrics();
  const reminderService = container.getReminderService();

  logger.setContext({
    requestId,
    handlerName: 'deleteReminder',
    httpMethod: event.httpMethod,
    path: event.path,
  });

  try {
    const id = getPathParameter(event, 'id');
    if (!id) {
      logger.warn('Missing id parameter');
      return errorResponse(400, 'ID parameter is required', 'MISSING_ID', requestId);
    }

    logger.info('Deleting reminder', { reminderId: id });

    await withHandler(() => reminderService.deleteReminder(id), 'deleteReminder', logger, metrics);

    logger.info('Reminder deleted successfully', { reminderId: id });
    return successResponse(200, {
      success: true,
      message: 'Reminder deleted successfully',
    });
  } catch (error) {
    logger.error('Handler error', error);

    if (isReminderError(error)) {
      return errorResponse(error.statusCode, error.message, error.code, requestId);
    }

    return errorResponse(500, 'Failed to delete reminder', 'INTERNAL_SERVER_ERROR', requestId);
  } finally {
    logger.clearContext();
  }
};
