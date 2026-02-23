import { toReminderDTO } from '../../src/utils/dtos';
import { Reminder } from '../../src/services/interfaces';

describe('dtos', () => {
  const baseReminder: Reminder = {
    id: 'reminder-1',
    title: 'Test',
    scheduledDate: Date.now() + 60000,
    createdAt: Date.now(),
    sent: false,
    status: 'pending',
  };

  it('should convert reminder to DTO with ISO dates', () => {
    const dto = toReminderDTO(baseReminder);

    expect(dto.id).toBe('reminder-1');
    expect(dto.title).toBe('Test');
    expect(dto.scheduledDate).toMatch(/T/);
    expect(dto.createdAt).toMatch(/T/);
    expect(dto.sent).toBe(false);
  });

  it('should throw for invalid scheduledDate', () => {
    const reminder = { ...baseReminder, scheduledDate: Number.NaN };

    expect(() => toReminderDTO(reminder)).toThrow('Invalid scheduledDate');
  });

  it('should throw for invalid createdAt', () => {
    const reminder = { ...baseReminder, createdAt: Number.NaN };

    expect(() => toReminderDTO(reminder)).toThrow('Invalid createdAt');
  });
});
