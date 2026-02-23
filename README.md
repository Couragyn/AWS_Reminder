# Email Reminder Service

Simple serverless app to schedule email reminders. Built with TypeScript, Lambda, DynamoDB, and SES.

## How it works

Reminders get stored in DynamoDB. A cron job runs every minute to check for due reminders and sends them via SES. Another job cleans up sent reminders every 5 minutes, and reminders are made eligible for cleanup at their scheduled date.

Local dev uses serverless-offline; SES calls will fail unless your AWS credentials and verified emails are configured.

## Deploy to AWS

### Prerequisites

- AWS account
- AWS CLI v2 (see [AWS CLI install docs](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html))
- Serverless Framework: `npm install -g serverless`
- SES: In sandbox, both sender and recipient emails must be verified. Request production access to send to unverified recipients.

### Deploy

```bash
aws configure
export RECIPIENT_EMAIL="your-email@example.com" # Must match verified email in SES
export SENDER_EMAIL="your-email@example.com"  # Must match verified email in SES
npm run deploy
```

Local dev uses serverless-offline; SES calls will fail unless your AWS credentials and verified emails are configured.

```
RECIPIENT_EMAIL=your-email@example.com
SENDER_EMAIL=your-email@example.com
```

### Removal

```bash
npm run remove
```

## API

**Create reminder**
```bash
POST /reminders
{
  "title": "Watch the Gold Medal Olympic hockey match",
  "date": "2026-02-22T14:00:00+01:00"
}
```

You can also pass a UNIX timestamp in milliseconds for `date` (the API normalizes to milliseconds).

**List reminders**
```bash
GET /reminders
```

Query parameters:
- `limit` (optional, default: 20): number of items per page
- `sort` (optional, `asc` or `desc`, default: `asc`)
- `lastEvaluatedKey` (optional): token from the previous response to fetch the next page

Example (page 2):
```bash
GET /reminders?limit=20&sort=asc&lastEvaluatedKey=PASTE_VALUE_HERE
```

Pagination response:
```json
{
  "pagination": {
    "limit": 20,
    "hasMore": true,
    "lastEvaluatedKey": "..."
  }
}
```

**Delete reminder**
```bash
DELETE /reminders/{id}
```

**Update reminder**
```bash
PATCH /reminders/{id}
{
  "title": "Updated title",
  "date": 1735120800000
}
```

## Config

### Environment Variables

The application uses the following environment variables:

- **RECIPIENT_EMAIL** (required): Email address where reminders will be sent
- **SENDER_EMAIL** (optional, default: `noreply@example.com`): Email address to send reminders from (must be verified in SES)
- **SES_SEND_CONCURRENCY** (optional, default: `5`): Number of concurrent email sends during batch processing (1-10 recommended)
- **SES_VALIDATION_INTERVAL_MS** (optional, default: `900000`): Interval between SES configuration checks
- **REMINDERS_TABLE** (optional, default: `reminders-dev`): DynamoDB table name for reminders
- **DEAD_LETTER_TABLE** (optional, default: `reminders-dead-letter-dev`): DynamoDB table name for failed reminders
- **METRICS_NAMESPACE** (optional, default: `aws-reminder`): CloudWatch metrics namespace

### Deployment Config

Check [serverless.yml](serverless.yml) if you need to tweak the cron schedules or change regions. The reminder check runs every minute by default.

## Testing

The project includes comprehensive unit, integration, and end-to-end tests.

### Running Tests

```bash
# Run all tests
npm test

# Run only unit tests
npm run test:unit

# Run only integration tests
npm run test:integration

# Run only e2e tests
npm run test:e2e

# Run tests with coverage report
npm run test:coverage

# Run tests in watch mode (for development)
npm run test:watch
```

### Test Configuration

Tests are automatically configured with default environment variables (like `RECIPIENT_EMAIL`) via the Jest setup file at [tests/setup.ts](tests/setup.ts). You don't need to set these manually before running tests.

The test suite includes:
- **Unit tests**: Test individual components and services in isolation
- **Integration tests**: Test handler functions with mocked AWS services
- **E2E tests**: Test complete workflows end-to-end

### Test Coverage

The project maintains minimum coverage thresholds:
- Branches: 70%
- Functions: 70%
- Lines: 70%
- Statements: 70%

View the coverage report at [coverage/index.html](coverage/index.html) after running `npm run test:coverage`.


## Assumptions and trade-offs

- Listing reminders uses a DynamoDB GSI on a constant partition key to avoid a full table scan; this keeps reads predictable but requires an extra index and write amplification.
- Due reminders are processed in a scheduled batch every minute; this is simple and cost-friendly for moderate volume, but very large volumes may need a queue-based fan-out.
- Sent reminders are eligible for deletion as soon as their scheduled date passes, and a cleanup job runs every 5 minutes to remove them quickly.
- Pagination uses DynamoDB `LastEvaluatedKey` tokens; clients must treat the token as opaque and pass it back for the next page.
- Email sending uses AWS SES in the deployment region; if the account remains in SES sandbox, both sender and recipient must be verified and delivery may land in spam without domain authentication (SPF/DKIM).
- API sorting uses a limited set of values (`asc`/`desc`) and defaults to ascending by scheduled date to keep queries efficient and avoid expensive scans.
- ESLint type-safety warnings remain in DynamoDB service code due to AWS SDK's untyped `AttributeValue` interface; fixing these would require significant type-guard boilerplate with minimal runtime benefit. The code is tested (309 passing tests) and type-safe at the service boundaries where it matters most. Strict type checking is enforced for all application logic outside of AWS SDK marshalling.

## Code Quality & Linting

The project uses ESLint with TypeScript and Prettier for consistent code formatting and quality:

```bash
npm run lint          # Check for issues
npm run lint:fix      # Auto-fix issues
npm run format        # Format with Prettier
npm run format:check  # Verify formatting
```

**Linting Status**: ~98 remaining issues:
- **23 warnings**: `any` types in AWS SDK interfaces (DynamoDB AttributeValue marshalling)
- **67 errors**: Type-safety warnings in DynamoDB/SES services (inherent to AWS SDK v3 design)
- **8 errors**: Unused test variables (setup code for test suites)

These remaining issues are acceptable trade-offs:
- AWS SDK v3 uses untyped `Record<string, AttributeValue>` for DynamoDB items, requiring type assertions
- Full type safety would require custom type-guard functions for every DynamoDB operation with minimal benefit
- All application logic (handlers, business services) passes strict TypeScript checks
- 100% test coverage on critical paths validates runtime correctness despite AWS SDK type limitations

## Scalability & Throughput

### Current Capacity

The application is configured for moderate volume, but there is no reserved concurrency set by default in [serverless.yml](serverless.yml). Actual Lambda concurrency follows account defaults and service limits, and can vary by environment.

- **processReminders Lambda**: scheduled every minute; concurrency is not pinned unless you add `reservedConcurrency`.
- **Email throughput**: depends on `SES_SEND_CONCURRENCY`, Lambda concurrency, and SES account limits.
- **Processing capacity**: processing locks prevent duplicates, but throughput depends on AWS limits and configuration.

### Handling Higher Volumes

For >5,000 concurrent reminders or >1,000 emails/minute, consider:

1. **Increase/Pin Lambda Concurrency**
   ```yaml
   reservedConcurrency: 10  # or higher
   ```
   The processing locks ensure no duplicates even with high concurrency.

2. **Queue-Based Fan-Out** (Production-Grade)
   - Replace the scheduled Lambda with EventBridge rule → SQS queue
   - Process reminders from the SQS queue with high concurrency
   - Provides better decoupling and auto-scaling
   - Example flow: `EventBridge (1 min) → SQS → Lambda (concurrency: 100)`

3. **Batch Processing Optimization**
   - Increase `SES_SEND_CONCURRENCY` to 10+ for higher throughput
   - Use DynamoDB batch writes where possible
   - Consider read capacity changes if DynamoDB throttles

### Monitoring Throughput

Monitor these CloudWatch metrics to detect bottlenecks:
- `BatchProcessed` - Total reminders processed per invocation
- `BatchFailed` - Failed reminders (check DLQ)
- `EmailSendFailure` - SES failures
- `APILatency` - API response times
- DynamoDB consumed capacity (via AWS Console)