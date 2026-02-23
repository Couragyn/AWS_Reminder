import { APIGatewayProxyHandler } from 'aws-lambda';
import { getServiceContainer } from '../services/container';
import { UpdateReminderSchema, validateInput } from '../utils/schemas';
import {
  withHandler,
  successResponse,
  errorResponse,
  parseBody,
  getPathParameter,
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
    handlerName: 'updateReminder',
    httpMethod: event.httpMethod,
    path: event.path,
  });

  try {
    const id = getPathParameter(event, 'id');
    if (!id) {
      logger.warn('Missing id parameter');
      return errorResponse(400, 'ID parameter is required', 'MISSING_ID', requestId);
    }

    const body = parseBody(event);
    if (!body) {
      logger.warn('Empty request body');
      return errorResponse(400, 'Request body is empty', 'EMPTY_BODY', requestId);
    }

    const validation = validateInput(UpdateReminderSchema, body);
    if (!validation.success) {
      logger.warn('Validation failed', { errors: validation.errors });
      return errorResponse(400, 'Validation failed', 'VALIDATION_ERROR', requestId);
    }

    logger.info('Updating reminder', { reminderId: id });

    const reminder = await withHandler(
      () => reminderService.updateReminder(id, validation.data),
      'updateReminder',
      logger,
      metrics
    );

    logger.info('Reminder updated successfully', { reminderId: id });
    return successResponse(200, {
      success: true,
      reminder: toReminderDTO(reminder),
    });
  } catch (error) {
    logger.error('Handler error', error);

    if (isReminderError(error)) {
      return errorResponse(error.statusCode, error.message, error.code, requestId);
    }

    return errorResponse(500, 'Failed to update reminder', 'INTERNAL_SERVER_ERROR', requestId);
  } finally {
    logger.clearContext();
  }
};
