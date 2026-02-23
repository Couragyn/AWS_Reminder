import { handler } from '../../src/handlers/updateReminder';
import {
  createMockAPIGatewayEvent,
  createMockContext,
  sampleRequestBodies,
  resetTestHelpers,
} from '../helpers/fixtures';
import { executeHandler } from '../helpers/integrationHelpers';
import { setupMockedContainer, resetAllMocks, ContainerMocks } from '../helpers/setupContainer';

describe('updateReminder Handler', () => {
  let mocks: ContainerMocks;
  let mockDb: ReturnType<typeof setupMockedContainer>['mockDb'];

  beforeEach(() => {
    resetTestHelpers();
    mocks = setupMockedContainer();
    mockDb = mocks.mockDb;
  });

  afterEach(() => {
    resetAllMocks(mocks);
  });

  it('should return 400 for invalid JSON body', async () => {
    const event = createMockAPIGatewayEvent({
      httpMethod: 'PATCH',
      path: '/reminders/test-id',
      pathParameters: { id: 'test-id' },
      body: '{"title": "Bad JSON",',
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('should return 400 for empty update payload', async () => {
    const reminder = await mockDb.createReminder(
      'Original Title',
      new Date(Date.now() + 86400000).toISOString()
    );

    const event = createMockAPIGatewayEvent({
      httpMethod: 'PATCH',
      path: `/reminders/${reminder.id}`,
      pathParameters: { id: reminder.id },
      body: JSON.stringify({}),
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('should update reminder successfully with valid input', async () => {
    const reminder = await mockDb.createReminder(
      'Original Title',
      new Date(Date.now() + 86400000).toISOString()
    );

    const event = createMockAPIGatewayEvent({
      httpMethod: 'PATCH',
      path: `/reminders/${reminder.id}`,
      pathParameters: { id: reminder.id },
      body: JSON.stringify(sampleRequestBodies.updateReminder),
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body);
    expect(body.success).toBe(true);
    expect(body.reminder).toBeDefined();
    expect(body.reminder.title).toBe(sampleRequestBodies.updateReminder.title);
  });

  it('should update reminder date using timestamp', async () => {
    const reminder = await mockDb.createReminder(
      'Original Title',
      new Date(Date.now() + 86400000).toISOString()
    );

    const event = createMockAPIGatewayEvent({
      httpMethod: 'PATCH',
      path: `/reminders/${reminder.id}`,
      pathParameters: { id: reminder.id },
      body: JSON.stringify(sampleRequestBodies.updateReminderTimestamp),
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body);
    expect(body.success).toBe(true);
  });

  it('should return 400 when ID parameter is missing', async () => {
    const event = createMockAPIGatewayEvent({
      httpMethod: 'PATCH',
      path: '/reminders/',
      pathParameters: {},
      body: JSON.stringify(sampleRequestBodies.updateReminder),
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.code).toBe('MISSING_ID');
  });

  it('should return 404 when reminder not found', async () => {
    const event = createMockAPIGatewayEvent({
      httpMethod: 'PATCH',
      path: '/reminders/non-existent-id',
      pathParameters: { id: 'non-existent-id' },
      body: JSON.stringify(sampleRequestBodies.updateReminder),
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(404);
    const body = JSON.parse(result.body);
    expect(body.code).toBe('NOT_FOUND');
  });

  it('should return 400 when trying to update a sent reminder', async () => {
    const reminder = await mockDb.createReminder(
      'Original Title',
      new Date(Date.now() + 86400000).toISOString()
    );

    await mockDb.markReminderAsSent(reminder.id, reminder.scheduledDate);

    const event = createMockAPIGatewayEvent({
      httpMethod: 'PATCH',
      path: `/reminders/${reminder.id}`,
      pathParameters: { id: reminder.id },
      body: JSON.stringify(sampleRequestBodies.updateReminder),
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.code).toBe('VALIDATION_ERROR');
    expect(body.error).toContain('sent');
  });

  it('should return 400 when trying to update with a past date', async () => {
    const reminder = await mockDb.createReminder(
      'Original Title',
      new Date(Date.now() + 86400000).toISOString()
    );

    const event = createMockAPIGatewayEvent({
      httpMethod: 'PATCH',
      path: `/reminders/${reminder.id}`,
      pathParameters: { id: reminder.id },
      body: JSON.stringify({
        title: 'Updated Title',
        date: new Date(Date.now() - 86400000).toISOString(), // Past date
      }),
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });
});
