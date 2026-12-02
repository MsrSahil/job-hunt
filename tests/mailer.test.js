'use strict';

/**
 * tests/mailer.test.js
 * Unit tests for mailer.js safety functions — no DB, no SMTP.
 * All time-sensitive functions accept an injected `now` param for determinism.
 */

const { isInSendWindow, toIST, getStartOfDayIST, getRandomGapMinutes, OPT_OUT_LINE } = require('../src/services/mailer');
const { containsOptOut, containsInterviewKeyword } = require('../src/services/followUp');

// ── isInSendWindow ────────────────────────────────────────────────────────────
// IST = UTC + 5h 30min.
// 9 AM IST  = 03:30 UTC
// 7 PM IST  = 13:30 UTC

describe('isInSendWindow', () => {
  // Monday 2026-11-02 at various IST times
  const MON_9AM_IST   = new Date('2026-11-02T03:30:00Z'); // 09:00 IST Mon
  const MON_1PM_IST   = new Date('2026-11-02T07:30:00Z'); // 13:00 IST Mon
  const MON_659PM_IST = new Date('2026-11-02T13:29:00Z'); // 18:59 IST Mon (last valid minute)
  const MON_7PM_IST   = new Date('2026-11-02T13:30:00Z'); // 19:00 IST Mon (window closed)
  const MON_859AM_IST = new Date('2026-11-02T03:29:00Z'); // 08:59 IST Mon (not yet open)
  const MON_MIDNIGHT  = new Date('2026-11-02T18:30:00Z'); // 00:00 IST Tue (midnight)

  // Weekend 2026-11-07 Sat, 2026-11-08 Sun
  const SAT_11AM_IST  = new Date('2026-11-07T05:30:00Z'); // 11:00 IST Sat
  const SUN_11AM_IST  = new Date('2026-11-08T05:30:00Z'); // 11:00 IST Sun

  // Friday 2026-11-06
  const FRI_3PM_IST   = new Date('2026-11-06T09:30:00Z'); // 15:00 IST Fri

  test('passes at exactly 9 AM IST Monday', () => {
    expect(isInSendWindow(MON_9AM_IST)).toBe(true);
  });

  test('passes at 1 PM IST Monday', () => {
    expect(isInSendWindow(MON_1PM_IST)).toBe(true);
  });

  test('passes at 6:59 PM IST Monday (last valid minute)', () => {
    expect(isInSendWindow(MON_659PM_IST)).toBe(true);
  });

  test('blocks at exactly 7:00 PM IST Monday (window closed)', () => {
    expect(isInSendWindow(MON_7PM_IST)).toBe(false);
  });

  test('blocks at 8:59 AM IST Monday (window not yet open)', () => {
    expect(isInSendWindow(MON_859AM_IST)).toBe(false);
  });

  test('blocks at midnight IST (00:00)', () => {
    expect(isInSendWindow(MON_MIDNIGHT)).toBe(false);
  });

  test('blocks on Saturday at 11 AM IST', () => {
    expect(isInSendWindow(SAT_11AM_IST)).toBe(false);
  });

  test('blocks on Sunday at 11 AM IST', () => {
    expect(isInSendWindow(SUN_11AM_IST)).toBe(false);
  });

  test('passes on Friday at 3 PM IST', () => {
    expect(isInSendWindow(FRI_3PM_IST)).toBe(true);
  });
});

// ── toIST ─────────────────────────────────────────────────────────────────────

describe('toIST', () => {
  test('UTC 00:00 becomes IST 05:30', () => {
    const utc = new Date('2026-11-02T00:00:00Z');
    const ist = toIST(utc);
    expect(ist.getUTCHours()).toBe(5);
    expect(ist.getUTCMinutes()).toBe(30);
  });

  test('UTC 18:30 becomes IST 00:00 next day', () => {
    const utc = new Date('2026-11-02T18:30:00Z');
    const ist = toIST(utc);
    expect(ist.getUTCHours()).toBe(0);
    expect(ist.getUTCMinutes()).toBe(0);
  });
});

// ── getStartOfDayIST ──────────────────────────────────────────────────────────

describe('getStartOfDayIST', () => {
  test('returns a Date before or equal to now', () => {
    const result = getStartOfDayIST();
    expect(result instanceof Date).toBe(true);
    expect(result.getTime()).toBeLessThanOrEqual(Date.now());
  });

  test('injected time: midnight IST Nov 2 = 2026-11-01T18:30:00Z', () => {
    // 9 AM IST Nov 2 → start of day IST is midnight IST Nov 2 = Nov 1 18:30 UTC
    const ninAMIST = new Date('2026-11-02T03:30:00Z');
    const sod      = getStartOfDayIST(ninAMIST);
    expect(sod.toISOString()).toBe('2026-11-01T18:30:00.000Z');
  });
});

// ── OPT_OUT_LINE ──────────────────────────────────────────────────────────────

describe('OPT_OUT_LINE', () => {
  test('contains unsubscribe keyword', () => {
    expect(OPT_OUT_LINE.toLowerCase()).toContain('unsubscribe');
  });
});

// ── containsOptOut ────────────────────────────────────────────────────────────

describe('containsOptOut', () => {
  const makeEmail = (text, subject = '') => ({ text, subject });

  test('detects "unsubscribe" in body', () => {
    expect(containsOptOut(makeEmail('Please unsubscribe me from your list.'))).toBe(true);
  });

  test('detects "remove me" in body', () => {
    expect(containsOptOut(makeEmail('Please remove me from your list.'))).toBe(true);
  });

  test('detects "opt out" in body', () => {
    expect(containsOptOut(makeEmail('I want to opt out.'))).toBe(true);
  });

  test('detects "stop emailing" in body', () => {
    expect(containsOptOut(makeEmail('Please stop emailing me.'))).toBe(true);
  });

  test('detects opt-out in subject', () => {
    expect(containsOptOut(makeEmail('', 'unsubscribe'))).toBe(true);
  });

  test('returns false for positive reply', () => {
    expect(containsOptOut(makeEmail('Hi, I would love to schedule an interview with you.'))).toBe(false);
  });

  test('returns false for empty email', () => {
    expect(containsOptOut(makeEmail(''))).toBe(false);
  });
});

// ── containsInterviewKeyword ──────────────────────────────────────────────────

describe('containsInterviewKeyword', () => {
  const makeEmail = (text, subject = '') => ({ text, subject });

  test('detects "interview" in body', () => {
    expect(containsInterviewKeyword(makeEmail('We would like to schedule an interview.'))).toBe(true);
  });

  test('detects "shortlisted" in body', () => {
    expect(containsInterviewKeyword(makeEmail('You have been shortlisted.'))).toBe(true);
  });

  test('detects "offer" in body', () => {
    expect(containsInterviewKeyword(makeEmail('We would like to extend an offer.'))).toBe(true);
  });

  test('detects keyword in subject line', () => {
    expect(containsInterviewKeyword(makeEmail('', 'Interview Invitation'))).toBe(true);
  });

  test('returns false for opt-out reply', () => {
    expect(containsInterviewKeyword(makeEmail('Please unsubscribe me.'))).toBe(false);
  });
});

// ── getRandomGapMinutes ───────────────────────────────────────────────────────

describe('getRandomGapMinutes', () => {
  test('returns an integer between 3 and 10', () => {
    for (let i = 0; i < 50; i++) {
      const gap = getRandomGapMinutes();
      expect(Number.isInteger(gap)).toBe(true);
      expect(gap).toBeGreaterThanOrEqual(3);
      expect(gap).toBeLessThanOrEqual(10);
    }
  });
});
