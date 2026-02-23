import { ScheduledHandler } from 'aws-lambda';
import { getServiceContainer } from '../services/container';

export const handler: ScheduledHandler = async (_event, _context) => {
  const container = getServiceContainer();
  const logger = container.getLogger();
  const reminderService = container.getReminderService();

  logger.setContext({ handlerName: 'cleanupReminders' });

  try {
    logger.info('Cleaning up old reminders');

    await reminderService.cleanupOldReminders();

    logger.info('Successfully completed cleanup of old reminders');
  } catch (error) {
    logger.error('Error cleaning up reminders', error);
    throw error;
  } finally {
    logger.clearContext();
  }
};
