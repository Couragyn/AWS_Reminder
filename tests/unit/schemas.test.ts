import {
  CreateReminderSchema,
  UpdateReminderSchema,
  ReminderIdSchema,
  PaginationSchema,
  validateInput,
} from '../../src/utils/schemas';

describe('Validation Schemas', () => {
  describe('CreateReminderSchema', () => {
    it('should validate correct reminder data', () => {
      const futureDate = new Date(Date.now() + 86400000).toISOString();
      const data = {
        title: 'Team Meeting',
        date: futureDate,
      };

      const result = validateInput(CreateReminderSchema, data);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.title).toBe('Team Meeting');
        expect(result.data.date).toBe(futureDate);
      }
    });

    it('should trim title whitespace', () => {
      const futureDate = new Date(Date.now() + 86400000).toISOString();
      const data = {
        title: '  Whitespace Test  ',
        date: futureDate,
      };

      const result = validateInput(CreateReminderSchema, data);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.title).toBe('Whitespace Test');
      }
    });

    it('should reject empty title', () => {
      const futureDate = new Date(Date.now() + 86400000).toISOString();
      const data = {
        title: '',
        date: futureDate,
      };

      const result = validateInput(CreateReminderSchema, data);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errors.errors.some((e) => e.message.includes('empty'))).toBe(true);
      }
    });

    it('should reject title over 200 characters', () => {
      const futureDate = new Date(Date.now() + 86400000).toISOString();
      const data = {
        title: 'a'.repeat(201),
        date: futureDate,
      };

      const result = validateInput(CreateReminderSchema, data);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errors.errors.some((e) => e.message.includes('200 characters'))).toBe(true);
      }
    });

    it('should reject past dates', () => {
      const pastDate = new Date(Date.now() - 86400000).toISOString();
      const data = {
        title: 'Past Meeting',
        date: pastDate,
      };

      const result = validateInput(CreateReminderSchema, data);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errors.errors.some((e) => e.message.includes('future'))).toBe(true);
      }
    });

    it('should reject invalid date format', () => {
      const data = {
        title: 'Invalid Date',
        date: 'not-a-date',
      };

      const result = validateInput(CreateReminderSchema, data);

      expect(result.success).toBe(false);
    });

    it('should accept timestamp dates', () => {
      const futureTimestamp = Date.now() + 86400000;
      const data = {
        title: 'Timestamp Date',
        date: futureTimestamp,
      };

      const result = validateInput(CreateReminderSchema, data);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.date).toBe(futureTimestamp);
      }
    });

    it('should reject negative timestamp dates', () => {
      const data = {
        title: 'Negative Timestamp',
        date: -1000,
      };

      const result = validateInput(CreateReminderSchema, data);

      expect(result.success).toBe(false);
    });

    it('should reject non-integer timestamp dates', () => {
      const data = {
        title: 'Float Timestamp',
        date: Date.now() + 0.5,
      };

      const result = validateInput(CreateReminderSchema, data);

      expect(result.success).toBe(false);
    });

    it('should reject missing title', () => {
      const futureDate = new Date(Date.now() + 86400000).toISOString();
      const data = {
        date: futureDate,
      };

      const result = validateInput(CreateReminderSchema, data);

      expect(result.success).toBe(false);
    });

    it('should reject missing date', () => {
      const data = {
        title: 'Missing Date',
      };

      const result = validateInput(CreateReminderSchema, data);

      expect(result.success).toBe(false);
    });
  });

  describe('UpdateReminderSchema', () => {
    it('should reject empty update payloads', () => {
      const result = validateInput(UpdateReminderSchema, {});

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errors.errors.some((e) => e.message.includes('At least one field'))).toBe(
          true
        );
      }
    });

    it('should allow updating only title', () => {
      const data = {
        title: 'Updated Title',
      };

      const result = validateInput(UpdateReminderSchema, data);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.title).toBe('Updated Title');
        expect(result.data.date).toBeUndefined();
      }
    });

    it('should allow updating only date', () => {
      const futureDate = new Date(Date.now() + 86400000).toISOString();
      const data = {
        date: futureDate,
      };

      const result = validateInput(UpdateReminderSchema, data);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.date).toBe(futureDate);
        expect(result.data.title).toBeUndefined();
      }
    });

    it('should allow updating both fields', () => {
      const futureDate = new Date(Date.now() + 86400000).toISOString();
      const data = {
        title: 'Updated',
        date: futureDate,
      };

      const result = validateInput(UpdateReminderSchema, data);

      expect(result.success).toBe(true);
    });

    it('should reject past dates in updates', () => {
      const pastDate = new Date(Date.now() - 86400000).toISOString();
      const data = {
        date: pastDate,
      };

      const result = validateInput(UpdateReminderSchema, data);

      expect(result.success).toBe(false);
    });

    it('should allow timestamp dates in updates', () => {
      const futureTimestamp = Date.now() + 86400000;
      const data = {
        date: futureTimestamp,
      };

      const result = validateInput(UpdateReminderSchema, data);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.date).toBe(futureTimestamp);
      }
    });
  });

  describe('ReminderIdSchema', () => {
    it('should validate valid UUID', () => {
      const uuid = '123e4567-e89b-12d3-a456-426614174000';
      const result = validateInput(ReminderIdSchema, uuid);

      expect(result.success).toBe(true);
    });

    it('should reject invalid UUID format', () => {
      const result = validateInput(ReminderIdSchema, 'not-a-uuid');

      expect(result.success).toBe(false);
    });
  });

  describe('PaginationSchema', () => {
    it('should use default values when not provided', () => {
      const data = {};
      const result = validateInput(PaginationSchema, data);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.limit).toBe(20);
      }
    });

    it('should accept custom pagination values', () => {
      const data = { limit: 50 };
      const result = validateInput(PaginationSchema, data);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.limit).toBe(50);
      }
    });

    it('should coerce string numbers to integers', () => {
      const data = { limit: '25' };
      const result = validateInput(PaginationSchema, data);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.limit).toBe(25);
      }
    });

    it('should reject negative limit', () => {
      const data = { limit: -1 };
      const result = validateInput(PaginationSchema, data);

      expect(result.success).toBe(false);
    });

    it('should reject limit over 100', () => {
      const data = { limit: 101 };
      const result = validateInput(PaginationSchema, data);

      expect(result.success).toBe(false);
    });

    it('should reject limit less than 1', () => {
      const data = { limit: 0 };
      const result = validateInput(PaginationSchema, data);

      expect(result.success).toBe(false);
    });
  });
});
