import { ScheduledHandler } from 'aws-lambda';
import { getServiceContainer } from '../services/container';

export const handler: ScheduledHandler = async (_event, _context) => {
  const container = getServiceContainer();
  const logger = container.getLogger();
  const reminderService = container.getReminderService();

  logger.setContext({ handlerName: 'processReminders' });

  try {
    logger.info('Processing due reminders');

    await reminderService.processDueReminders();

    logger.info('Successfully completed processing due reminders');
  } catch (error) {
    logger.error('Error processing reminders', error);
    throw error;
  } finally {
    logger.clearContext();
  }
};
