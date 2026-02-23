import { handler } from '../../src/handlers/deleteReminder';
import {
  createMockAPIGatewayEvent,
  createMockContext,
  createSampleReminder,
  resetTestHelpers,
} from '../helpers/fixtures';
import { executeHandler } from '../helpers/integrationHelpers';
import { setupMockedContainer, resetAllMocks, ContainerMocks } from '../helpers/setupContainer';
import { NotFoundError } from '../../src/utils/errors';

describe('deleteReminder Handler', () => {
  let mocks: ContainerMocks;
  let mockDb: ReturnType<typeof setupMockedContainer>['mockDb'];
  let mockMetrics: ReturnType<typeof setupMockedContainer>['mockMetrics'];

  beforeEach(() => {
    resetTestHelpers();
    mocks = setupMockedContainer();
    mockDb = mocks.mockDb;
    mockMetrics = mocks.mockMetrics;
  });

  afterEach(() => {
    resetAllMocks(mocks);
  });

  it('should delete reminder successfully', async () => {
    const reminder = createSampleReminder();
    mockDb.reminders.set(reminder.id, reminder);

    const event = createMockAPIGatewayEvent({
      httpMethod: 'DELETE',
      path: `/reminders/${reminder.id}`,
      pathParameters: { id: reminder.id },
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body);
    expect(body.success).toBe(true);
    expect(mockDb.reminders.has(reminder.id)).toBe(false);
  });

  it('should return 400 for missing id parameter', async () => {
    const event = createMockAPIGatewayEvent({
      httpMethod: 'DELETE',
      path: '/reminders/',
      pathParameters: null,
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.error).toContain('ID');
  });

  it('should return 404 for non-existent reminder', async () => {
    const event = createMockAPIGatewayEvent({
      httpMethod: 'DELETE',
      path: '/reminders/non-existent-id',
      pathParameters: { id: 'non-existent-id' },
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(404);
    const body = JSON.parse(result.body);
    expect(body.code).toBe('NOT_FOUND');
  });

  it('should record metrics on successful deletion', async () => {
    const reminder = createSampleReminder();
    mockDb.reminders.set(reminder.id, reminder);

    const event = createMockAPIGatewayEvent({
      httpMethod: 'DELETE',
      path: `/reminders/${reminder.id}`,
      pathParameters: { id: reminder.id },
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(
      mockMetrics.recorded.some(
        (m) => m.type === 'reminderDeleted' && m.handler === 'ReminderService'
      )
    ).toBe(true);
  });
});
