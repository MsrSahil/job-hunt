'use strict';

/**
 * tests/dedup.test.js
 * Unit tests for the normalise helper from dedup.js — no DB needed.
 * DB-level dedup (findDuplicate) is tested via integration in collectJobs.
 */

const { normalise } = require('../src/services/dedup');

test('lowercases and trims', () => {
  expect(normalise('  Acme Corp  ')).toBe('acme corp');
});

test('collapses multiple spaces', () => {
  expect(normalise('React  Developer  NCR')).toBe('react developer ncr');
});

test('handles empty string', () => {
  expect(normalise('')).toBe('');
});

test('handles undefined', () => {
  expect(normalise(undefined)).toBe('');
});

test('handles null', () => {
  expect(normalise(null)).toBe('');
});

test('preserves alphanumeric characters', () => {
  expect(normalise('Node.js Developer')).toBe('node.js developer');
});

test('two companies that are the same after normalisation match', () => {
  expect(normalise('  ACME Corp ')).toBe(normalise('acme corp'));
});

test('two different companies do not match', () => {
  expect(normalise('Acme Corp')).not.toBe(normalise('Beta Inc'));
});
