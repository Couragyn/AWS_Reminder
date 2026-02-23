import {
  ReminderError,
  ValidationError,
  NotFoundError,
  ConflictError,
  InternalServerError,
  isReminderError,
} from '../../src/utils/errors';

describe('errors', () => {
  it('should create ReminderError with defaults', () => {
    const error = new ReminderError('Boom');

    expect(error.message).toBe('Boom');
    expect(error.statusCode).toBe(500);
    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.name).toBe('ReminderError');
  });

  it('should set ValidationError properties', () => {
    const error = new ValidationError('Bad input');

    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.name).toBe('ValidationError');
  });

  it('should set NotFoundError defaults', () => {
    const error = new NotFoundError();

    expect(error.message).toBe('Resource not found');
    expect(error.statusCode).toBe(404);
    expect(error.code).toBe('NOT_FOUND');
    expect(error.name).toBe('NotFoundError');
  });

  it('should set ConflictError properties', () => {
    const error = new ConflictError('Conflict');

    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('CONFLICT');
    expect(error.name).toBe('ConflictError');
  });

  it('should set InternalServerError defaults', () => {
    const error = new InternalServerError();

    expect(error.message).toBe('Internal server error');
    expect(error.statusCode).toBe(500);
    expect(error.code).toBe('INTERNAL_SERVER_ERROR');
    expect(error.name).toBe('InternalServerError');
  });

  it('should identify ReminderError instances', () => {
    expect(isReminderError(new ValidationError('Bad input'))).toBe(true);
    expect(isReminderError(new Error('Other'))).toBe(false);
  });
});
