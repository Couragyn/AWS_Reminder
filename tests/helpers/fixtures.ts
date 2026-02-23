import { Reminder } from '../../src/services/interfaces';
import { APIGatewayProxyEvent, Context } from 'aws-lambda';

let sampleReminderCounter = 0;

export function resetTestHelpers(): void {
  sampleReminderCounter = 0;
}

function generateNonce(): string {
  return Math.random().toString(36).slice(2, 11);
}

export function createSampleReminder(overrides?: Partial<Reminder>): Reminder {
  const now = Date.now();
  return {
    id: `test-reminder-${now}-${generateNonce()}-${sampleReminderCounter++}`,
    title: 'Test Reminder',
    scheduledDate: now + 3600000, // 1 hour from now
    createdAt: now,
    sent: false,
    status: 'pending',
    ...overrides,
  };
}

export function createSampleReminders(count: number): Reminder[] {
  const reminders: Reminder[] = [];
  const now = Date.now();
  const nonce = generateNonce();

  for (let i = 0; i < count; i++) {
    reminders.push({
      id: `test-reminder-${now}-${nonce}-${i}-${sampleReminderCounter++}`,
      title: `Test Reminder ${i}`,
      scheduledDate: now + i * 3600000,
      createdAt: now,
      sent: false,
      status: 'pending',
    });
  }

  return reminders;
}

const defaultRequestContext = {
  accountId: '123456789012',
  apiId: 'test-api',
  authorizer: null,
  protocol: 'HTTP/1.1',
  httpMethod: 'GET',
  identity: {
    accessKey: null,
    accountId: null,
    apiKey: null,
    apiKeyId: null,
    caller: null,
    clientCert: null,
    cognitoAuthenticationProvider: null,
    cognitoAuthenticationType: null,
    cognitoIdentityId: null,
    cognitoIdentityPoolId: null,
    principalOrgId: null,
    sourceIp: '127.0.0.1',
    user: null,
    userAgent: 'jest-test',
    userArn: null,
  },
  path: '/',
  stage: 'test',
  requestId: 'test-request-id',
  requestTimeEpoch: Date.now(),
  resourceId: 'test-resource',
  resourcePath: '/',
};

export function createMockAPIGatewayEvent(
  overrides?: Partial<APIGatewayProxyEvent>
): APIGatewayProxyEvent {
  return {
    body: null,
    headers: {},
    multiValueHeaders: {},
    httpMethod: 'GET',
    isBase64Encoded: false,
    path: '/',
    pathParameters: null,
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    stageVariables: null,
    requestContext: defaultRequestContext,
    resource: '/',
    ...overrides,
  } as APIGatewayProxyEvent;
}

export function createMockContext(overrides?: Partial<Context>): Context {
  return {
    callbackWaitsForEmptyEventLoop: false,
    functionName: 'test-function',
    functionVersion: '1',
    invokedFunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:test',
    memoryLimitInMB: '128',
    awsRequestId: 'test-aws-request-id',
    logGroupName: '/aws/lambda/test',
    logStreamName: '2026/02/18/[$LATEST]test',
    getRemainingTimeInMillis: () => 30000,
    done: () => {},
    fail: () => {},
    succeed: () => {},
    ...overrides,
  } as Context;
}

export const sampleRequestBodies = {
  createReminder: {
    title: 'Team Meeting',
    date: new Date(Date.now() + 86400000).toISOString(), // Tomorrow
  },
  createReminderTimestamp: {
    title: 'Timestamp Meeting',
    date: Date.now() + 86400000,
  },
  updateReminder: {
    title: 'Updated Team Meeting',
    date: new Date(Date.now() + 172800000).toISOString(), // 2 days from now
  },
  updateReminderTimestamp: {
    title: 'Updated Timestamp Meeting',
    date: Date.now() + 172800000,
  },
};

export const invalidRequestBodies = {
  emptyTitle: {
    title: '',
    date: new Date(Date.now() + 86400000).toISOString(),
  },
  pastDate: {
    title: 'Past Meeting',
    date: new Date(Date.now() - 86400000).toISOString(), // Yesterday
  },
  invalidDate: {
    title: 'Invalid Date Meeting',
    date: 'not-a-valid-date',
  },
  missingTitle: {
    date: new Date(Date.now() + 86400000).toISOString(),
  },
  missingDate: {
    title: 'Missing Date Meeting',
  },
};
