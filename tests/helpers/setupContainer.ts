import { ServiceContainer } from '../../src/services/container';
import { MockLogger, MockMetrics, MockDatabaseService, MockEmailService } from './mocks';

export interface ContainerMocks {
  mockDb: MockDatabaseService;
  mockEmail: MockEmailService;
  mockLogger: MockLogger;
  mockMetrics: MockMetrics;
  mockContainer: ServiceContainer;
}

export function setupMockedContainer(): ContainerMocks {
  const mockDb = new MockDatabaseService();
  const mockEmail = new MockEmailService();
  const mockLogger = new MockLogger();
  const mockMetrics = new MockMetrics();

  const mockContainer = new ServiceContainer(mockDb, mockEmail, mockLogger, mockMetrics);
  jest
    .spyOn(require('../../src/services/container'), 'getServiceContainer')
    .mockReturnValue(mockContainer);

  return {
    mockDb,
    mockEmail,
    mockLogger,
    mockMetrics,
    mockContainer,
  };
}

export function resetAllMocks(mocks: ContainerMocks): void {
  mocks.mockDb.reset();
  mocks.mockEmail.reset();
  mocks.mockLogger.reset();
  mocks.mockMetrics.reset();
  jest.restoreAllMocks();
}
