'use strict';

/**
 * tests/filter.test.js
 * Unit tests for src/services/filter.js — no DB needed.
 */

const { filterJob } = require('../src/services/filter');

// ── Helper ────────────────────────────────────────────────────────────────────

function makeJob(overrides = {}) {
  return {
    title:         'React Developer',
    company:       'Acme Corp',
    location:      'Noida',
    experienceMin: 0,
    experienceMax: 2,
    postedAt:      new Date(),            // right now → always fresh
    description:   'Looking for a MERN stack developer with React and Node.js skills.',
    applyUrl:      'https://example.com/job/1',
    source:        'adzuna',
    ...overrides,
  };
}

// ── Recency ───────────────────────────────────────────────────────────────────

test('passes a fresh job', () => {
  const result = filterJob(makeJob());
  expect(result.pass).toBe(true);
});

test('rejects a job older than maxAgeHours (72h)', () => {
  const old = new Date(Date.now() - 73 * 60 * 60 * 1000);
  const result = filterJob(makeJob({ postedAt: old }));
  expect(result.pass).toBe(false);
  expect(result.reason).toMatch(/Too old/i);
});

// ── Location ──────────────────────────────────────────────────────────────────

test('passes when location is Noida', () => {
  const result = filterJob(makeJob({ location: 'Noida, UP' }));
  expect(result.pass).toBe(true);
});

test('passes when location is Remote', () => {
  const result = filterJob(makeJob({ location: 'Remote' }));
  expect(result.pass).toBe(true);
});

test('rejects when location is unrelated city', () => {
  const result = filterJob(makeJob({ location: 'Mumbai', description: 'Full stack React developer' }));
  expect(result.pass).toBe(false);
  expect(result.reason).toMatch(/Location mismatch/i);
});

// ── Experience ────────────────────────────────────────────────────────────────

test('rejects when minimum experience exceeds limit', () => {
  const result = filterJob(makeJob({ experienceMin: 5, experienceMax: 8 }));
  expect(result.pass).toBe(false);
  expect(result.reason).toMatch(/Experience too high/i);
});

test('passes when experienceMin is exactly at limit', () => {
  const result = filterJob(makeJob({ experienceMin: 3, experienceMax: 5 }));
  expect(result.pass).toBe(true);
});

// ── Exclude keywords ──────────────────────────────────────────────────────────

test('rejects senior title', () => {
  const result = filterJob(makeJob({ title: 'Senior React Developer' }));
  expect(result.pass).toBe(false);
  expect(result.reason).toMatch(/Excluded keyword/i);
});

test('rejects lead title', () => {
  const result = filterJob(makeJob({ title: 'Lead Node.js Engineer' }));
  expect(result.pass).toBe(false);
});

test('rejects principal engineer', () => {
  const result = filterJob(makeJob({ title: 'Principal Software Engineer' }));
  expect(result.pass).toBe(false);
});

// ── Keywords ──────────────────────────────────────────────────────────────────

test('rejects if no target keyword matches', () => {
  const result = filterJob(makeJob({ title: 'Java Backend Engineer', description: 'Spring Boot, Kafka' }));
  expect(result.pass).toBe(false);
  expect(result.reason).toMatch(/No target keyword/i);
});

test('passes on MERN keyword in description', () => {
  const result = filterJob(makeJob({ title: 'Software Developer', description: 'MERN stack, 0-2 years' }));
  expect(result.pass).toBe(true);
});

test('passes on Next.js keyword', () => {
  const result = filterJob(makeJob({ title: 'Next.js Developer', description: 'React, Node.js, Tailwind' }));
  expect(result.pass).toBe(true);
});

// ── Combined ──────────────────────────────────────────────────────────────────

test('passes ideal 0-1yr React Noida job', () => {
  const result = filterJob(makeJob({
    title: 'React Developer',
    location: 'Noida',
    experienceMin: 0,
    experienceMax: 1,
    description: 'MERN stack, React, Node.js, MongoDB. 0-1 year experience.',
  }));
  expect(result.pass).toBe(true);
});
