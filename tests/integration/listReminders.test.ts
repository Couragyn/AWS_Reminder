import { handler } from '../../src/handlers/listReminders';
import {
  createMockAPIGatewayEvent,
  createMockContext,
  createSampleReminders,
  resetTestHelpers,
} from '../helpers/fixtures';
import { executeHandler } from '../helpers/integrationHelpers';
import { setupMockedContainer, resetAllMocks, ContainerMocks } from '../helpers/setupContainer';

describe('listReminders Handler', () => {
  let mocks: ContainerMocks;
  let mockDb: ReturnType<typeof setupMockedContainer>['mockDb'];
  let mockLogger: ReturnType<typeof setupMockedContainer>['mockLogger'];

  beforeEach(() => {
    resetTestHelpers();
    mocks = setupMockedContainer();
    mockDb = mocks.mockDb;
    mockLogger = mocks.mockLogger;
  });

  afterEach(() => {
    resetAllMocks(mocks);
  });

  it('should list reminders successfully', async () => {
    const reminders = createSampleReminders(5);
    reminders.forEach((r) => mockDb.reminders.set(r.id, r));

    const event = createMockAPIGatewayEvent({
      httpMethod: 'GET',
      path: '/reminders',
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body);
    expect(body.success).toBe(true);
    expect(body.reminders).toBeDefined();
    expect(Array.isArray(body.reminders)).toBe(true);
  });

  it('should return empty array when no reminders exist', async () => {
    const event = createMockAPIGatewayEvent({
      httpMethod: 'GET',
      path: '/reminders',
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body);
    expect(body.reminders).toHaveLength(0);
  });

  it('should paginate through reminders correctly', async () => {
    const reminders = createSampleReminders(15);
    reminders.forEach((r) => mockDb.reminders.set(r.id, r));

    const firstPageEvent = createMockAPIGatewayEvent({
      httpMethod: 'GET',
      path: '/reminders',
      queryStringParameters: { limit: '5' },
    });

    const firstResult = await executeHandler(handler, firstPageEvent, createMockContext());
    expect(firstResult.statusCode).toBe(200);

    const firstBody = JSON.parse(firstResult.body);
    expect(firstBody.reminders.length).toBe(5);
    expect(firstBody.pagination.hasMore).toBe(true);
    expect(firstBody.pagination.lastEvaluatedKey).toBeDefined();

    const firstIds = firstBody.reminders.map((r: any) => r.id);
    expect(new Set(firstIds).size).toBe(5); // All IDs should be unique
  });

  it('should retrieve subsequent pages using cursor', async () => {
    const reminders = createSampleReminders(15);
    reminders.forEach((r) => mockDb.reminders.set(r.id, r));

    const firstPageEvent = createMockAPIGatewayEvent({
      httpMethod: 'GET',
      path: '/reminders',
      queryStringParameters: { limit: '5' },
    });
    const firstResult = await executeHandler(handler, firstPageEvent, createMockContext());
    const firstBody = JSON.parse(firstResult.body);
    const firstIds = firstBody.reminders.map((r: any) => r.id);

    const secondPageEvent = createMockAPIGatewayEvent({
      httpMethod: 'GET',
      path: '/reminders',
      queryStringParameters: {
        limit: '5',
        lastEvaluatedKey: firstBody.pagination.lastEvaluatedKey,
      },
    });

    const secondResult = await executeHandler(handler, secondPageEvent, createMockContext());
    expect(secondResult.statusCode).toBe(200);

    const secondBody = JSON.parse(secondResult.body);
    expect(secondBody.reminders.length).toBe(5);
    expect(secondBody.pagination.hasMore).toBe(true);

    const secondIds = secondBody.reminders.map((r: any) => r.id);
    expect(firstIds.some((id: string) => secondIds.includes(id))).toBe(false);
  });

  it('should indicate last page correctly', async () => {
    const reminders = createSampleReminders(15);
    reminders.forEach((r) => mockDb.reminders.set(r.id, r));

    let lastEvaluatedKey: string | undefined;
    let pageCount = 0;

    do {
      const event = createMockAPIGatewayEvent({
        httpMethod: 'GET',
        path: '/reminders',
        queryStringParameters: lastEvaluatedKey ? { limit: '5', lastEvaluatedKey } : { limit: '5' },
      });

      const result = await executeHandler(handler, event, createMockContext());
      const body = JSON.parse(result.body);
      pageCount++;
      lastEvaluatedKey = body.pagination.lastEvaluatedKey;

      if (pageCount === 3) {
        expect(body.pagination.hasMore).toBe(false);
        expect(body.pagination.lastEvaluatedKey).toBeUndefined();
      } else {
        expect(body.pagination.hasMore).toBe(true);
      }
    } while (lastEvaluatedKey);

    expect(pageCount).toBe(3);
  });

  it('should return empty array when requesting beyond last page', async () => {
    const reminders = createSampleReminders(5);
    reminders.forEach((r) => mockDb.reminders.set(r.id, r));

    const firstPageEvent = createMockAPIGatewayEvent({
      httpMethod: 'GET',
      path: '/reminders',
      queryStringParameters: { limit: '5' },
    });
    const firstResult = await executeHandler(handler, firstPageEvent, createMockContext());
    const firstBody = JSON.parse(firstResult.body);

    if (firstBody.pagination.lastEvaluatedKey) {
      const nextPageEvent = createMockAPIGatewayEvent({
        httpMethod: 'GET',
        path: '/reminders',
        queryStringParameters: {
          limit: '5',
          lastEvaluatedKey: firstBody.pagination.lastEvaluatedKey,
        },
      });

      const nextResult = await executeHandler(handler, nextPageEvent, createMockContext());
      const nextBody = JSON.parse(nextResult.body);
      expect(nextBody.reminders.length).toBe(0);
      expect(nextBody.pagination.hasMore).toBe(false);
    } else {
      // If no cursor returned, we got all items
      expect(firstBody.reminders.length).toBe(5);
      expect(firstBody.pagination.hasMore).toBe(false);
    }
  });

  it('should use default pagination values when not specified', async () => {
    const reminders = createSampleReminders(5);
    reminders.forEach((r) => mockDb.reminders.set(r.id, r));

    const event = createMockAPIGatewayEvent({
      httpMethod: 'GET',
      path: '/reminders',
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(200);
    const listCalls = mockDb.calls.filter((c) => c.method === 'listReminders');
    expect(listCalls).toHaveLength(1);

    const listCall = listCalls[0];
    expect(listCall.limit).toBe(20);
    expect(listCall.lastEvaluatedKey).toBeUndefined();
  });

  it('should include pagination info in response', async () => {
    const event = createMockAPIGatewayEvent({
      httpMethod: 'GET',
      path: '/reminders',
    });

    const result = await executeHandler(handler, event, createMockContext());

    const body = JSON.parse(result.body);
    expect(body.pagination).toBeDefined();
    expect(body.pagination).toHaveProperty('limit');
    expect(body.pagination).toHaveProperty('hasMore');
    expect(typeof body.pagination.limit).toBe('number');
    expect(typeof body.pagination.hasMore).toBe('boolean');
  });

  it('should return 400 for invalid limit', async () => {
    const event = createMockAPIGatewayEvent({
      httpMethod: 'GET',
      path: '/reminders',
      queryStringParameters: { limit: '500' }, // Over max
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('should return 400 for invalid pagination key', async () => {
    const event = createMockAPIGatewayEvent({
      httpMethod: 'GET',
      path: '/reminders',
      queryStringParameters: { lastEvaluatedKey: 'not-base64' },
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('should format reminder dates as ISO strings', async () => {
    const reminders = createSampleReminders(1);
    reminders.forEach((r) => mockDb.reminders.set(r.id, r));

    const event = createMockAPIGatewayEvent({
      httpMethod: 'GET',
      path: '/reminders',
    });

    const result = await executeHandler(handler, event, createMockContext());

    const body = JSON.parse(result.body);
    expect(body.reminders[0].scheduledDate).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(body.reminders[0].createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('should handle database errors gracefully', async () => {
    mockDb.listReminders = jest.fn().mockRejectedValue(new Error('Database error'));

    const event = createMockAPIGatewayEvent({
      httpMethod: 'GET',
      path: '/reminders',
    });

    const result = await executeHandler(handler, event, createMockContext());

    expect(result.statusCode).toBe(500);
    const body = JSON.parse(result.body);
    expect(body.code).toBe('INTERNAL_SERVER_ERROR');
  });

  describe('Sorting', () => {
    function verifySortOrder(reminders: any[], order: 'asc' | 'desc'): boolean {
      for (let i = 1; i < reminders.length; i++) {
        const prevDate = new Date(reminders[i - 1].scheduledDate).getTime();
        const currDate = new Date(reminders[i].scheduledDate).getTime();
        if (order === 'asc') {
          if (prevDate > currDate) return false;
        } else {
          if (prevDate < currDate) return false;
        }
      }
      return true;
    }

    it('should default to ascending sort when sort parameter is not provided', async () => {
      const reminders = createSampleReminders(3);
      reminders.forEach((r) => mockDb.reminders.set(r.id, r));

      const event = createMockAPIGatewayEvent({
        httpMethod: 'GET',
        path: '/reminders',
      });

      const result = await executeHandler(handler, event, createMockContext());

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(verifySortOrder(body.reminders, 'asc')).toBe(true);
    });

    it('should reject invalid sort parameter', async () => {
      const event = createMockAPIGatewayEvent({
        httpMethod: 'GET',
        path: '/reminders',
        queryStringParameters: { sort: 'invalid' },
      });

      const result = await executeHandler(handler, event, createMockContext());

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.code).toBe('VALIDATION_ERROR');
    });

    it('should sort reminders in ascending order', async () => {
      const reminders = createSampleReminders(3);
      reminders.forEach((r) => mockDb.reminders.set(r.id, r));

      const event = createMockAPIGatewayEvent({
        httpMethod: 'GET',
        path: '/reminders',
        queryStringParameters: { sort: 'asc' },
      });

      const result = await executeHandler(handler, event, createMockContext());

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(verifySortOrder(body.reminders, 'asc')).toBe(true);
    });

    it('should sort reminders in descending order', async () => {
      const reminders = createSampleReminders(3);
      reminders.forEach((r) => mockDb.reminders.set(r.id, r));

      const event = createMockAPIGatewayEvent({
        httpMethod: 'GET',
        path: '/reminders',
        queryStringParameters: { sort: 'desc' },
      });

      const result = await executeHandler(handler, event, createMockContext());

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(verifySortOrder(body.reminders, 'desc')).toBe(true);
    });
  });
});
