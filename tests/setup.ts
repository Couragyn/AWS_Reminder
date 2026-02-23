if (!process.env.RECIPIENT_EMAIL) {
  process.env.RECIPIENT_EMAIL = 'test@example.com';
}

if (!process.env.SENDER_EMAIL) {
  process.env.SENDER_EMAIL = 'noreply@example.com';
}

if (!process.env.AWS_REGION) {
  process.env.AWS_REGION = 'us-east-1';
}

if (!process.env.TABLE_NAME) {
  process.env.TABLE_NAME = 'reminders-test';
}
