import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { SESClient } from '@aws-sdk/client-ses';
import { IDatabaseService, IEmailService, ILogger, IMetrics, IReminderService } from './interfaces';
import { DynamoDBService } from './databaseService';
import { SESEmailService } from './emailService';
import { ReminderService } from './reminderService';
import { logger as loggerInstance } from '../utils/logger';
import { metrics as metricsInstance } from '../utils/metrics';

export class ServiceContainer {
  private dbService: IDatabaseService;
  private emailService: IEmailService;
  private reminderService: IReminderService;
  private logger: ILogger;
  private metrics: IMetrics;

  constructor(
    dbService?: IDatabaseService,
    emailService?: IEmailService,
    logger?: ILogger,
    metrics?: IMetrics
  ) {
    // Use provided services (for testing) or create default implementations
    this.logger = logger || (loggerInstance as unknown as ILogger);
    this.metrics = metrics || (metricsInstance as unknown as IMetrics);

    this.dbService =
      dbService || new DynamoDBService(new DynamoDBClient({}), undefined, this.metrics);

    this.emailService =
      emailService || new SESEmailService(new SESClient({}), this.logger, this.metrics);

    this.reminderService = new ReminderService(
      this.dbService,
      this.emailService,
      this.logger,
      this.metrics
    );
  }

  getDatabaseService(): IDatabaseService {
    return this.dbService;
  }

  getEmailService(): IEmailService {
    return this.emailService;
  }

  getLogger(): ILogger {
    return this.logger;
  }

  getMetrics(): IMetrics {
    return this.metrics;
  }

  getReminderService(): IReminderService {
    return this.reminderService;
  }
}

let containerInstance: ServiceContainer | null = null;

export function getServiceContainer(): ServiceContainer {
  if (!containerInstance) {
    containerInstance = new ServiceContainer();
  }
  return containerInstance;
}

export function setServiceContainer(container: ServiceContainer): void {
  containerInstance = container;
}

export function resetServiceContainer(): void {
  containerInstance = null;
}
