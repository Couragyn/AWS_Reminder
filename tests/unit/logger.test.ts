import { Logger } from '../../src/utils/logger';

describe('Logger', () => {
  let logger: Logger;
  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    logger = new Logger();
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should set, get, and clear context', () => {
    logger.setContext({ requestId: 'req-1', handlerName: 'handler' });
    expect(logger.getContext().requestId).toBe('req-1');

    logger.setContext({ userId: 'user-1' });
    expect(logger.getContext().userId).toBe('user-1');

    logger.clearContext();
    expect(logger.getContext()).toEqual({});
  });

  it('should log info with context', () => {
    logger.setContext({ requestId: 'req-2' });
    logger.info('Info message', { ok: true });

    expect(logSpy).toHaveBeenCalledTimes(1);
    const entry = JSON.parse(logSpy.mock.calls[0][0]);
    expect(entry.level).toBe('INFO');
    expect(entry.message).toBe('Info message');
    expect(entry.requestId).toBe('req-2');
    expect(entry.data.ok).toBe(true);
  });

  it('should log warnings to console.warn', () => {
    logger.warn('Warn message');

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const entry = JSON.parse(warnSpy.mock.calls[0][0]);
    expect(entry.level).toBe('WARN');
  });

  it('should log debug to console.log', () => {
    logger.debug('Debug message');

    expect(logSpy).toHaveBeenCalledTimes(1);
    const entry = JSON.parse(logSpy.mock.calls[0][0]);
    expect(entry.level).toBe('DEBUG');
  });

  it('should log errors with error details', () => {
    const err = new Error('Boom');

    logger.error('Failure', err, { detail: 'test' });

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const entry = JSON.parse(errorSpy.mock.calls[0][0]);
    expect(entry.level).toBe('ERROR');
    expect(entry.message).toBe('Failure');
    expect(entry.data.detail).toBe('test');
    expect(entry.data.error.message).toBe('Boom');
    expect(entry.data.error.name).toBe('Error');
  });
});
