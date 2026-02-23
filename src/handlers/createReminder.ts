import { APIGatewayProxyHandler } from 'aws-lambda';
import { getServiceContainer } from '../services/container';
import { CreateReminderSchema, validateInput } from '../utils/schemas';
import { withHandler, parseBody, successResponse, errorResponse, getRequestId } from './utilities';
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
    handlerName: 'createReminder',
    httpMethod: event.httpMethod,
    path: event.path,
  });

  try {
    const body = parseBody(event);
    if (!body) {
      logger.warn('Empty request body');
      return errorResponse(400, 'Request body is empty', 'EMPTY_BODY', requestId);
    }

    const validation = validateInput(CreateReminderSchema, body);
    if (!validation.success) {
      logger.warn('Validation failed', { errors: validation.errors });
      return errorResponse(400, 'Validation failed', 'VALIDATION_ERROR', requestId);
    }

    const reminder = await withHandler(
      () => reminderService.createReminder(validation.data.title, validation.data.date),
      'createReminder',
      logger,
      metrics
    );

    logger.info('Reminder created successfully', { reminderId: reminder.id });
    return successResponse(201, {
      success: true,
      reminder: toReminderDTO(reminder),
    });
  } catch (error) {
    logger.error('Handler error', error);

    if (isReminderError(error)) {
      return errorResponse(error.statusCode, error.message, error.code, requestId);
    }

    return errorResponse(500, 'Failed to create reminder', 'INTERNAL_SERVER_ERROR', requestId);
  } finally {
    logger.clearContext();
  }
};
