'use strict';

/**
 * tests/claude.test.js
 * Unit tests for parseResponse() and validateSchema() — NO real API calls.
 * These are pure-function tests: fast, deterministic, free.
 */

const { parseResponse, validateSchema, getProvider } = require('../src/services/claude');

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeValidResult(overrides = {}) {
  return {
    matchScore: 82,
    reasons: ['Strong React and Node.js match', 'NCR location aligns'],
    missingSkills: ['GraphQL'],
    coverNote: 'I am excited to apply. I built Pooja Connect using the same MERN stack. My experience at BodhiWaves is directly relevant. I am immediately available.',
    coldEmail: {
      subject: 'Full Stack Developer Application — MERN Stack',
      body: 'Hi, I recently built ChatCoder, a real-time collaboration tool using React, Node.js, and Socket.IO. I noticed your opening for a Full Stack Developer and believe my MERN experience at BodhiWaves aligns well. I am immediately available and would love a quick call. Thank you.',
    },
    linkedInNote: 'Hi, I am a MERN developer based in Noida. I admire the work your team is doing and would love to connect!',
    linkedInFollowUp: 'Thanks for connecting! I recently applied for your Full Stack Developer role and would be happy to chat about how my experience could add value to your team.',
    appAnswers: {
      whyRole: 'I want to work on challenging full-stack problems in a fast-paced environment.',
      noticePeriod: 'Immediately available',
      salary: 'Open to discussion',
      strengths: 'Strong MERN foundation, real-time systems experience with Socket.IO, quick learner.',
    },
    ...overrides,
  };
}

// ── parseResponse ─────────────────────────────────────────────────────────────

describe('parseResponse', () => {
  test('parses clean JSON string', () => {
    const json = JSON.stringify(makeValidResult());
    const result = parseResponse(json);
    expect(result.matchScore).toBe(82);
  });

  test('strips markdown json fence', () => {
    const json = '```json\n' + JSON.stringify(makeValidResult()) + '\n```';
    const result = parseResponse(json);
    expect(result.matchScore).toBe(82);
  });

  test('strips plain markdown fence', () => {
    const json = '```\n' + JSON.stringify(makeValidResult()) + '\n```';
    const result = parseResponse(json);
    expect(result.matchScore).toBe(82);
  });

  test('throws on invalid JSON', () => {
    expect(() => parseResponse('not json at all')).toThrow(/invalid JSON/i);
  });

  test('throws on empty string', () => {
    expect(() => parseResponse('')).toThrow();
  });

  test('throws on truncated JSON', () => {
    expect(() => parseResponse('{"matchScore": 80, "reasons":')).toThrow();
  });
});

describe('getProvider', () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
  });

  test('returns null when no AI keys are set', () => {
    delete process.env.AI_PROVIDER;
    delete process.env.GEMINI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    expect(getProvider()).toBeNull();
  });

  test('auto-detects gemini when GEMINI_API_KEY is set', () => {
    delete process.env.AI_PROVIDER;
    process.env.GEMINI_API_KEY = 'gem-key';
    delete process.env.ANTHROPIC_API_KEY;
    expect(getProvider()).toBe('gemini');
  });

  test('auto-detects anthropic when only ANTHROPIC_API_KEY is set', () => {
    delete process.env.AI_PROVIDER;
    delete process.env.GEMINI_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'ant-key';
    expect(getProvider()).toBe('anthropic');
  });

  test('respects explicit AI_PROVIDER override', () => {
    process.env.AI_PROVIDER = 'anthropic';
    process.env.GEMINI_API_KEY = 'gem-key';
    process.env.ANTHROPIC_API_KEY = 'ant-key';
    expect(getProvider()).toBe('anthropic');
  });
});

// ── validateSchema ────────────────────────────────────────────────────────────

describe('validateSchema', () => {
  test('passes a fully valid result', () => {
    const result = validateSchema(makeValidResult());
    expect(result.matchScore).toBe(82);
  });

  test('throws if matchScore is missing', () => {
    const bad = makeValidResult();
    delete bad.matchScore;
    expect(() => validateSchema(bad)).toThrow(/matchScore/i);
  });

  test('throws if matchScore is out of range (> 100)', () => {
    expect(() => validateSchema(makeValidResult({ matchScore: 150 }))).toThrow(/matchScore/i);
  });

  test('throws if matchScore is negative', () => {
    expect(() => validateSchema(makeValidResult({ matchScore: -1 }))).toThrow(/matchScore/i);
  });

  test('throws if matchScore is a string', () => {
    expect(() => validateSchema(makeValidResult({ matchScore: '80' }))).toThrow(/matchScore/i);
  });

  test('throws if reasons is not an array', () => {
    expect(() => validateSchema(makeValidResult({ reasons: 'good match' }))).toThrow(/reasons/i);
  });

  test('throws if missingSkills is missing', () => {
    const bad = makeValidResult();
    delete bad.missingSkills;
    expect(() => validateSchema(bad)).toThrow(/missingSkills/i);
  });

  test('throws if coldEmail is missing subject', () => {
    expect(() => validateSchema(makeValidResult({ coldEmail: { body: 'body only' } }))).toThrow(/coldEmail/i);
  });

  test('throws if coldEmail is missing body', () => {
    expect(() => validateSchema(makeValidResult({ coldEmail: { subject: 'subj only' } }))).toThrow(/coldEmail/i);
  });

  test('throws if appAnswers.whyRole is missing', () => {
    const bad = makeValidResult();
    delete bad.appAnswers.whyRole;
    expect(() => validateSchema(bad)).toThrow(/whyRole/i);
  });

  test('throws if appAnswers.salary is missing', () => {
    const bad = makeValidResult();
    delete bad.appAnswers.salary;
    expect(() => validateSchema(bad)).toThrow(/salary/i);
  });

  test('truncates linkedInNote longer than 280 chars without throwing', () => {
    const longNote = 'x'.repeat(350);
    const result = validateSchema(makeValidResult({ linkedInNote: longNote }));
    expect(result.linkedInNote.length).toBe(280);
  });

  test('allows empty missingSkills array', () => {
    const result = validateSchema(makeValidResult({ missingSkills: [] }));
    expect(result.missingSkills).toEqual([]);
  });

  test('allows matchScore of exactly 0', () => {
    expect(() => validateSchema(makeValidResult({ matchScore: 0 }))).not.toThrow();
  });

  test('allows matchScore of exactly 100', () => {
    expect(() => validateSchema(makeValidResult({ matchScore: 100 }))).not.toThrow();
  });

  test('throws on null input', () => {
    expect(() => validateSchema(null)).toThrow();
  });

  test('throws on non-object input', () => {
    expect(() => validateSchema('string')).toThrow();
  });
});

describe('getProvider', () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
  });

  test('returns null when no AI keys are set', () => {
    delete process.env.AI_PROVIDER;
    delete process.env.GEMINI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    expect(getProvider()).toBeNull();
  });

  test('auto-detects gemini when GEMINI_API_KEY is set', () => {
    delete process.env.AI_PROVIDER;
    process.env.GEMINI_API_KEY = 'gem-key';
    delete process.env.ANTHROPIC_API_KEY;
    expect(getProvider()).toBe('gemini');
  });

  test('auto-detects anthropic when only ANTHROPIC_API_KEY is set', () => {
    delete process.env.AI_PROVIDER;
    delete process.env.GEMINI_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'ant-key';
    expect(getProvider()).toBe('anthropic');
  });

  test('respects explicit AI_PROVIDER override', () => {
    process.env.AI_PROVIDER = 'anthropic';
    process.env.GEMINI_API_KEY = 'gem-key';
    process.env.ANTHROPIC_API_KEY = 'ant-key';
    expect(getProvider()).toBe('anthropic');
  });
});
