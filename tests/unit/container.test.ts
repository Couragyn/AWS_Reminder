import {
  ServiceContainer,
  getServiceContainer,
  setServiceContainer,
  resetServiceContainer,
} from '../../src/services/container';
import { MockDatabaseService, MockEmailService, MockLogger, MockMetrics } from '../helpers/mocks';

describe('ServiceContainer', () => {
  afterEach(() => {
    resetServiceContainer();
    jest.clearAllMocks();
  });

  describe('instantiation', () => {
    it('should create container with default implementations', () => {
      const container = new ServiceContainer();

      expect(container.getDatabaseService()).toBeDefined();
      expect(container.getEmailService()).toBeDefined();
      expect(container.getLogger()).toBeDefined();
      expect(container.getMetrics()).toBeDefined();
      expect(container.getReminderService()).toBeDefined();
      expect(typeof container.getDatabaseService().createReminder).toBe('function');
      expect(typeof container.getEmailService().sendReminderEmail).toBe('function');
      expect(typeof container.getLogger().info).toBe('function');
      expect(typeof container.getReminderService().createReminder).toBe('function');
    });

    it('should fail to create container when RECIPIENT_EMAIL not configured', () => {
      const originalRecipient = process.env.RECIPIENT_EMAIL;

      try {
        delete process.env.RECIPIENT_EMAIL;

        expect(() => {
          new ServiceContainer();
        }).toThrow('RECIPIENT_EMAIL environment variable is not configured');
      } finally {
        // Restore original value
        if (originalRecipient) {
          process.env.RECIPIENT_EMAIL = originalRecipient;
        }
      }
    });

    it('should create container with custom mock implementations', () => {
      const mockDb = new MockDatabaseService();
      const mockEmail = new MockEmailService();
      const mockLogger = new MockLogger();
      const mockMetrics = new MockMetrics();

      const container = new ServiceContainer(mockDb, mockEmail, mockLogger, mockMetrics);

      expect(container.getDatabaseService()).toBe(mockDb);
      expect(container.getEmailService()).toBe(mockEmail);
      expect(container.getLogger()).toBe(mockLogger);
      expect(container.getMetrics()).toBe(mockMetrics);
      expect(container.getReminderService()).toBeDefined();
    });

    it('should create reminder service with injected dependencies', () => {
      const mockDb = new MockDatabaseService();
      const mockEmail = new MockEmailService();
      const mockLogger = new MockLogger();
      const mockMetrics = new MockMetrics();

      const container = new ServiceContainer(mockDb, mockEmail, mockLogger, mockMetrics);
      const reminderService = container.getReminderService();

      expect(reminderService).toBeDefined();
      expect(typeof reminderService.createReminder).toBe('function');
      expect(typeof reminderService.updateReminder).toBe('function');
      expect(typeof reminderService.deleteReminder).toBe('function');
    });
  });

  describe('global container singleton', () => {
    it('should return same instance on multiple calls to getServiceContainer', () => {
      const container1 = getServiceContainer();
      const container2 = getServiceContainer();

      expect(container1).toBe(container2);
    });

    it('should set and retrieve custom container', () => {
      const mockDb = new MockDatabaseService();
      const mockEmail = new MockEmailService();
      const mockLogger = new MockLogger();
      const mockMetrics = new MockMetrics();

      const customContainer = new ServiceContainer(mockDb, mockEmail, mockLogger, mockMetrics);
      setServiceContainer(customContainer);

      const retrievedContainer = getServiceContainer();
      expect(retrievedContainer).toBe(customContainer);
      expect(retrievedContainer.getDatabaseService()).toBe(mockDb);
    });

    it('should reset container to null', () => {
      const container1 = getServiceContainer();
      expect(container1).toBeDefined();

      resetServiceContainer();

      const container2 = getServiceContainer();
      expect(container2).toBeDefined();
      expect(container2).not.toBe(container1);
    });

    it('should create new default container after reset', () => {
      getServiceContainer(); // Initialize
      resetServiceContainer();

      const newContainer = getServiceContainer();
      expect(newContainer.getDatabaseService()).toBeDefined();
      expect(newContainer.getEmailService()).toBeDefined();
      expect(newContainer.getLogger()).toBeDefined();
      expect(newContainer.getMetrics()).toBeDefined();
      expect(newContainer.getReminderService()).toBeDefined();
    });
  });

  describe('service wiring', () => {
    it('should wire all services correctly through reminder service', async () => {
      const mockDb = new MockDatabaseService();
      const mockEmail = new MockEmailService();
      const mockLogger = new MockLogger();
      const mockMetrics = new MockMetrics();

      const container = new ServiceContainer(mockDb, mockEmail, mockLogger, mockMetrics);
      const reminderService = container.getReminderService();

      const reminder = await reminderService.createReminder(
        'Test',
        new Date(Date.now() + 86400000).toISOString()
      );

      expect(reminder).toBeDefined();
      expect(reminder.title).toBe('Test');
      expect(mockDb.calls.some((c) => c.method === 'createReminder')).toBe(true);
      expect(mockLogger.logs.some((l) => l.level === 'INFO')).toBe(true);
      expect(mockMetrics.recorded.some((m) => m.type === 'reminderCreated')).toBe(true);
    });

    it('should share container across multiple handler calls', () => {
      const mockDb = new MockDatabaseService();
      const mockEmail = new MockEmailService();
      const mockLogger = new MockLogger();
      const mockMetrics = new MockMetrics();

      const container = new ServiceContainer(mockDb, mockEmail, mockLogger, mockMetrics);
      setServiceContainer(container);

      const service1 = getServiceContainer().getReminderService();
      const service2 = getServiceContainer().getReminderService();

      expect(service1).toBe(service2);
    });
  });
});
