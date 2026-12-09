import { describe, expect, it } from 'vitest';

import { logDetail } from '../src/lib/logger';

describe('logDetail', () => {
  it("prints an error's stack", () => {
    const error = new Error('the real cause');
    expect(logDetail(error)).toBe(error.stack);
  });

  it('prints strings and objects', () => {
    expect(logDetail('a string cause')).toBe('a string cause');
    expect(logDetail({ code: 'P1001', message: 'no database' })).toContain('P1001');
  });

  it('prints nothing for an empty value', () => {
    expect(logDetail(undefined)).toBe('');
    expect(logDetail(null)).toBe('');
  });
});
