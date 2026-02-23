# Project Notes

## What it is

Serverless reminder app with email notifications. TypeScript + Lambda + DynamoDB + SES.

## Quick setup

```bash
npm install
npm test  # Tests are pre-configured, no env vars needed
npm run dev  # For local development (requires RECIPIENT_EMAIL)
```

For deployment:
```bash
aws configure
export RECIPIENT_EMAIL="your@email.com"
npm run build
npm run deploy
```

## Structure

- `src/handlers/` - Lambda handlers (API + scheduled jobs)
- `src/services/` - Business logic (reminder service, email, db)
- `src/utils/` - Helper stuff

## Endpoints

- POST /reminders - create new reminder
- GET /reminders - list all
- DELETE /reminders/{id} - delete one

## Scheduled jobs

- processReminders - runs every min, sends due reminders
- cleanupReminders - runs every 5 minutes, cleans up old stuff

## Notes

- Don't forget to verify emails in SES before deploying
- Table gets created automatically when you deploy
- Local dev uses serverless-offline
