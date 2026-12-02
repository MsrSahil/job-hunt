'use strict';

/**
 * tests/bot.test.js — Tests for Telegram bot Phase 4
 *
 * Covers:
 *   - Whitelist middleware (blocks/allows users)
 *   - Message splitting for Telegram 4096-char limit
 *   - Markdown escaping
 *   - Draft formatting
 *   - Digest card formatting
 */

const { whitelistMiddleware } = require('../src/bot/index');
const { splitMessage, formatDrafts } = require('../src/bot/handlers');
const { escapeMarkdown, formatJobCard, jobInlineKeyboard } = require('../src/bot/digest');

// ── Whitelist middleware ──────────────────────────────────────────────────────

describe('whitelistMiddleware', () => {
  const ALLOWED_ID = 123456789;
  const middleware = whitelistMiddleware(ALLOWED_ID);

  function makeCtx(fromId) {
    return { from: fromId != null ? { id: fromId } : null };
  }

  test('allows the whitelisted user through', async () => {
    const ctx = makeCtx(ALLOWED_ID);
    const next = jest.fn().mockResolvedValue(undefined);
    await middleware(ctx, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  test('blocks a different user ID', async () => {
    const ctx = makeCtx(987654321);
    const next = jest.fn();
    await middleware(ctx, next);
    expect(next).not.toHaveBeenCalled();
  });

  test('blocks when from is null', async () => {
    const ctx = makeCtx(null);
    const next = jest.fn();
    await middleware(ctx, next);
    expect(next).not.toHaveBeenCalled();
  });

  test('blocks when from.id is undefined', async () => {
    const ctx = { from: {} };
    const next = jest.fn();
    await middleware(ctx, next);
    expect(next).not.toHaveBeenCalled();
  });

  test('blocks when from is missing entirely', async () => {
    const ctx = {};
    const next = jest.fn();
    await middleware(ctx, next);
    expect(next).not.toHaveBeenCalled();
  });

  test('blocks zero as user ID (falsy)', async () => {
    const ctx = makeCtx(0);
    const next = jest.fn();
    await middleware(ctx, next);
    expect(next).not.toHaveBeenCalled();
  });

  test('blocks string user ID (type mismatch)', async () => {
    const ctx = makeCtx('123456789');
    const next = jest.fn();
    await middleware(ctx, next);
    expect(next).not.toHaveBeenCalled();
  });
});

// ── escapeMarkdown ───────────────────────────────────────────────────────────

describe('escapeMarkdown', () => {
  test('escapes Telegram MarkdownV2 special characters', () => {
    const input  = 'Hello_World *bold* [link](url) ~strike~';
    const result = escapeMarkdown(input);
    expect(result).toBe('Hello\\_World \\*bold\\* \\[link\\]\\(url\\) \\~strike\\~');
  });

  test('returns empty string for null/undefined', () => {
    expect(escapeMarkdown(null)).toBe('');
    expect(escapeMarkdown(undefined)).toBe('');
    expect(escapeMarkdown('')).toBe('');
  });

  test('escapes dots, hyphens, and exclamation marks', () => {
    expect(escapeMarkdown('v1.2.3-beta!')).toBe('v1\\.2\\.3\\-beta\\!');
  });
});

// ── splitMessage ─────────────────────────────────────────────────────────────

describe('splitMessage', () => {
  test('returns single-element array for short message', () => {
    const result = splitMessage('hello', 4096);
    expect(result).toEqual(['hello']);
  });

  test('splits at newline boundary', () => {
    const line = 'a'.repeat(50) + '\n';
    const text = line.repeat(10); // 510 chars
    const result = splitMessage(text, 200);
    expect(result.length).toBeGreaterThan(1);
    result.forEach((part) => expect(part.length).toBeLessThanOrEqual(200));
  });

  test('splits mid-text if no newline found', () => {
    const text = 'a'.repeat(300);
    const result = splitMessage(text, 100);
    expect(result.length).toBe(3);
    expect(result.join('')).toBe(text);
  });

  test('handles exact-length input', () => {
    const text = 'x'.repeat(100);
    const result = splitMessage(text, 100);
    expect(result).toEqual([text]);
  });
});

// ── formatDrafts ─────────────────────────────────────────────────────────────

describe('formatDrafts', () => {
  test('returns "no drafts" message when no fields populated', () => {
    const job = { coldEmail: {} };
    const result = formatDrafts(job);
    expect(result).toEqual(['No drafts generated for this job yet\\.']);
  });

  test('includes cover note section when present', () => {
    const job = { coverNote: 'Great fit because...', coldEmail: {} };
    const result = formatDrafts(job);
    expect(result.length).toBeGreaterThanOrEqual(1);
    expect(result[0]).toContain('Cover Note');
    expect(result[0]).toContain('Great fit because');
  });

  test('includes cold email section when present', () => {
    const job = {
      coldEmail: {
        subject: 'Application for React Dev',
        body: 'Dear hiring manager...',
      },
    };
    const result = formatDrafts(job);
    const emailSection = result.find((s) => s.includes('Cold Email'));
    expect(emailSection).toBeDefined();
    expect(emailSection).toContain('Application for React Dev');
  });

  test('includes LinkedIn note when present', () => {
    const job = { linkedInNote: 'Hi! Interested in...', coldEmail: {} };
    const result = formatDrafts(job);
    const section = result.find((s) => s.includes('LinkedIn Connection'));
    expect(section).toBeDefined();
  });

  test('includes app answers when present', () => {
    const job = {
      coldEmail: {},
      appAnswers: {
        whyRole: 'Perfect fit',
        noticePeriod: 'Immediately available',
        salary: 'Open',
        strengths: 'Strong React skills',
      },
    };
    const result = formatDrafts(job);
    const section = result.find((s) => s.includes('Application Answers'));
    expect(section).toBeDefined();
    expect(section).toContain('Perfect fit');
  });
});

// ── formatJobCard ────────────────────────────────────────────────────────────

describe('formatJobCard', () => {
  test('formats a complete job card', () => {
    const job = {
      title: 'React Developer',
      company: 'Acme Corp',
      location: 'Noida',
      matchScore: 85,
      reasons: ['Strong React match'],
      applyUrl: 'https://example.com/apply',
    };
    const card = formatJobCard(job);
    expect(card).toContain('React Developer');
    expect(card).toContain('Acme Corp');
    expect(card).toContain('85%');
    expect(card).toContain('Apply here');
  });

  test('handles missing optional fields gracefully', () => {
    const job = {
      title: 'Dev',
      company: 'Co',
      location: '',
      matchScore: null,
      reasons: [],
    };
    const card = formatJobCard(job);
    expect(card).toContain('Dev');
    expect(card).toContain('?%'); // null matchScore shows ?
  });
});

// ── jobInlineKeyboard ────────────────────────────────────────────────────────

describe('jobInlineKeyboard', () => {
  test('returns reply_markup with 4 buttons in 2 rows', () => {
    const kb = jobInlineKeyboard('abc123');
    // Telegraf's Markup.inlineKeyboard returns { reply_markup: { inline_keyboard: [...] } }
    const rows = kb.reply_markup.inline_keyboard;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveLength(2); // Show Drafts, Mark Applied
    expect(rows[1]).toHaveLength(2); // Skip, Don't Email
  });

  test('embeds jobId in callback_data', () => {
    const kb = jobInlineKeyboard('job42');
    const allButtons = kb.reply_markup.inline_keyboard.flat();
    const callbacks = allButtons.map((b) => b.callback_data);
    expect(callbacks).toContain('drafts:job42');
    expect(callbacks).toContain('applied:job42');
    expect(callbacks).toContain('skip:job42');
    expect(callbacks).toContain('dontmail:job42');
  });
});

