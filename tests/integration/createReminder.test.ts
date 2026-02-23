import { handler } from '../../src/handlers/createReminder';
import {
  createMockAPIGatewayEvent,
  createMockContext,
  sampleRequestBodies,
  invalidRequestBodies,
  resetTestHelpers,
} from '../helpers/fixtures';
import { executeHandler } from '../helpers/integrationHelpers';
import { setupMockedContainer, resetAllMocks, ContainerMocks } from '../helpers/setupContainer';

describe('createReminder Handler', () => {
  let mocks: ContainerMocks;
  let mockDb: ReturnType<typeof setupMockedContainer>['mockDb'];
  let mockLogger: ReturnType<typeof setupMockedContainer>['mockLogger'];
  let mockMetrics: ReturnType<typeof setupMockedContainer>['mockMetrics'];

  beforeEach(() => {
    resetTestHelpers();
    mocks = setupMockedContainer();
    mockDb = mocks.mockDb;
    mockLogger = mocks.mockLogger;
    mockMetrics = mocks.mockMetrics;
  });

  afterEach(() => {
    resetAllMocks(mocks);
  });

  it('should create reminder successfully with valid input', async () => {
    const event = createMockAPIGatewayEvent({
      httpMethod: 'POST',
      path: '/reminders',
      body: JSON.stringify(sampleRequestBodies.createReminder),
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(201);
    const body = JSON.parse(result.body);
    expect(body.success).toBe(true);
    expect(body.reminder).toBeDefined();
    expect(body.reminder.title).toBe(sampleRequestBodies.createReminder.title);
  });

  it('should create reminder with timestamp date', async () => {
    const event = createMockAPIGatewayEvent({
      httpMethod: 'POST',
      path: '/reminders',
      body: JSON.stringify(sampleRequestBodies.createReminderTimestamp),
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(201);
    const body = JSON.parse(result.body);
    expect(body.success).toBe(true);
    expect(body.reminder.title).toBe(sampleRequestBodies.createReminderTimestamp.title);
  });

  it('should return 400 for empty request body', async () => {
    const event = createMockAPIGatewayEvent({
      httpMethod: 'POST',
      path: '/reminders',
      body: null,
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.code).toBe('EMPTY_BODY');
    expect(body.error).toContain('empty');
  });

  it.each([
    ['missing title', invalidRequestBodies.missingTitle],
    ['empty title', invalidRequestBodies.emptyTitle],
    ['past date', invalidRequestBodies.pastDate],
    ['invalid date format', invalidRequestBodies.invalidDate],
    ['missing date', invalidRequestBodies.missingDate],
  ])('should return 400 for %s', async (_description, requestBody) => {
    const event = createMockAPIGatewayEvent({
      httpMethod: 'POST',
      path: '/reminders',
      body: JSON.stringify(requestBody),
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('should return 400 for invalid JSON body', async () => {
    const event = createMockAPIGatewayEvent({
      httpMethod: 'POST',
      path: '/reminders',
      body: '{"title": "Bad JSON",',
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('should handle database errors gracefully', async () => {
    mockDb.createReminder = jest.fn().mockRejectedValue(new Error('Database connection failed'));

    const event = createMockAPIGatewayEvent({
      httpMethod: 'POST',
      path: '/reminders',
      body: JSON.stringify(sampleRequestBodies.createReminder),
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(500);
    const body = JSON.parse(result.body);
    expect(body.code).toBe('INTERNAL_SERVER_ERROR');
    expect(body.error).toBeDefined();
  });

  it('should log context information', async () => {
    const event = createMockAPIGatewayEvent({
      httpMethod: 'POST',
      path: '/reminders',
      body: JSON.stringify(sampleRequestBodies.createReminder),
    });

    await executeHandler(handler, event, createMockContext());

    expect(mockLogger.logs.some((l) => l.context.handlerName === 'createReminder')).toBe(true);
    expect(mockLogger.logs.some((l) => l.message.includes('Reminder created'))).toBe(true);
  });
});
