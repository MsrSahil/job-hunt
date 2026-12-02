'use strict';

/**
 * src/bot/handlers.js — Telegram command handlers and inline button callbacks.
 *
 * Commands:
 *   /start   — welcome message
 *   /pause   — pause cold email sending via killSwitch
 *   /resume  — resume cold email sending
 *   /report  — send daily stats
 *
 * Inline button callbacks (action prefix:jobId):
 *   drafts:<id>    — show AI-generated drafts for the job
 *   applied:<id>   — mark job as "applied"
 *   skip:<id>      — mark job as skipped
 *   dontmail:<id>  — mark company as do-not-email
 */

const Job        = require('../models/Job');
const killSwitch = require('../services/killSwitch');
const { buildReportText, escapeMarkdown } = require('./digest');
const logger     = require('../lib/logger');

// Telegram message character limit
const TG_MAX_LENGTH = 4096;

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Split a long text into ≤ 4096-char chunks at newline boundaries.
 */
function splitMessage(text, maxLen = TG_MAX_LENGTH) {
  if (text.length <= maxLen) return [text];
  const parts = [];
  let remaining = text;
  while (remaining.length > 0) {
    if (remaining.length <= maxLen) {
      parts.push(remaining);
      break;
    }
    let cutAt = remaining.lastIndexOf('\n', maxLen);
    if (cutAt <= 0) cutAt = maxLen;
    parts.push(remaining.substring(0, cutAt));
    remaining = remaining.substring(cutAt).trimStart();
  }
  return parts;
}

/**
 * Format all drafts of a job into readable text blocks.
 */
function formatDrafts(job) {
  const sections = [];

  if (job.coverNote) {
    sections.push(`📝 *Cover Note:*\n${escapeMarkdown(job.coverNote)}`);
  }

  if (job.coldEmail?.subject || job.coldEmail?.body) {
    let email = '📧 *Cold Email:*\n';
    if (job.coldEmail.subject) email += `*Subject:* ${escapeMarkdown(job.coldEmail.subject)}\n\n`;
    if (job.coldEmail.body) email += escapeMarkdown(job.coldEmail.body);
    sections.push(email);
  }

  if (job.linkedInNote) {
    sections.push(`💬 *LinkedIn Connection Note \\(≤280 chars\\):*\n${escapeMarkdown(job.linkedInNote)}`);
  }

  if (job.linkedInFollowUp) {
    sections.push(`💬 *LinkedIn Follow\\-Up:*\n${escapeMarkdown(job.linkedInFollowUp)}`);
  }

  if (job.appAnswers) {
    const aa = job.appAnswers;
    let answers = '📋 *Application Answers:*\n';
    if (aa.whyRole)       answers += `\n*Why this role:*\n${escapeMarkdown(aa.whyRole)}\n`;
    if (aa.noticePeriod)  answers += `\n*Notice period:* ${escapeMarkdown(aa.noticePeriod)}\n`;
    if (aa.salary)        answers += `\n*Salary:* ${escapeMarkdown(aa.salary)}\n`;
    if (aa.strengths)     answers += `\n*Strengths:*\n${escapeMarkdown(aa.strengths)}\n`;
    sections.push(answers);
  }

  if (sections.length === 0) {
    return ['No drafts generated for this job yet\\.'];
  }

  return sections;
}

// ── Register handlers ────────────────────────────────────────────────────────

function registerHandlers(bot) {
  // /start
  bot.start((ctx) => {
    ctx.reply(
      '👋 Job Hunt Copilot is running!\n\n'
      + 'Commands:\n'
      + '/pause — pause cold emails\n'
      + '/resume — resume cold emails\n'
      + '/report — daily stats\n\n'
      + 'You\'ll receive morning & evening digests with action buttons.'
    );
  });

  // /pause
  bot.command('pause', (ctx) => {
    killSwitch.pause();
    const ks = killSwitch.status();
    logger.info('bot: /pause executed');
    ctx.reply(
      '⏸️ Cold emails PAUSED.\n\n'
      + `Kill switch env: ${ks.envKilled ? '🔴 On' : '🟢 Off'}\n`
      + `Telegram pause: ${ks.telegramPaused ? '⏸️ Paused' : '▶️ Active'}\n`
      + `System active: ${ks.active ? '✅ Yes' : '❌ No'}\n\n`
      + 'Use /resume to start sending again.'
    );
  });

  // /resume
  bot.command('resume', (ctx) => {
    killSwitch.resume();
    const ks = killSwitch.status();
    logger.info('bot: /resume executed');
    ctx.reply(
      '▶️ Cold emails RESUMED.\n\n'
      + `Kill switch env: ${ks.envKilled ? '🔴 On (override — still killed!)' : '🟢 Off'}\n`
      + `Telegram pause: ${ks.telegramPaused ? '⏸️ Paused' : '▶️ Active'}\n`
      + `System active: ${ks.active ? '✅ Yes' : '❌ No'}`
    );
  });

  // /report
  bot.command('report', async (ctx) => {
    try {
      const report = await buildReportText();
      await ctx.reply(report, { parse_mode: 'MarkdownV2' });
    } catch (err) {
      logger.error({ err }, 'bot: /report error');
      ctx.reply('❌ Error generating report. Check logs.');
    }
  });

  // ── Inline button callbacks ──────────────────────────────────────────────

  // Show Drafts
  bot.action(/^drafts:(.+)$/, async (ctx) => {
    const jobId = ctx.match[1];
    try {
      const job = await Job.findById(jobId).lean();
      if (!job) {
        await ctx.answerCbQuery('Job not found');
        return;
      }

      await ctx.answerCbQuery('Loading drafts…');

      const header = `📄 *Drafts for:* ${escapeMarkdown(job.title)} at ${escapeMarkdown(job.company)}\n`;
      await ctx.reply(header, { parse_mode: 'MarkdownV2' });

      const sections = formatDrafts(job);
      for (const section of sections) {
        const chunks = splitMessage(section);
        for (const chunk of chunks) {
          await ctx.reply(chunk, { parse_mode: 'MarkdownV2' });
        }
      }
    } catch (err) {
      logger.error({ err, jobId }, 'bot: drafts callback error');
      await ctx.answerCbQuery('Error loading drafts');
    }
  });

  // Mark Applied
  bot.action(/^applied:(.+)$/, async (ctx) => {
    const jobId = ctx.match[1];
    try {
      const job = await Job.findByIdAndUpdate(
        jobId,
        { status: 'applied' },
        { new: true }
      );
      if (!job) {
        await ctx.answerCbQuery('Job not found');
        return;
      }
      await ctx.answerCbQuery('✅ Marked as Applied');
      await ctx.editMessageReplyMarkup(undefined); // remove buttons
      logger.info({ jobId, title: job.title }, 'bot: job marked applied');
    } catch (err) {
      logger.error({ err, jobId }, 'bot: applied callback error');
      await ctx.answerCbQuery('Error updating');
    }
  });

  // Skip
  bot.action(/^skip:(.+)$/, async (ctx) => {
    const jobId = ctx.match[1];
    try {
      const job = await Job.findByIdAndUpdate(
        jobId,
        { skippedByUser: true },
        { new: true }
      );
      if (!job) {
        await ctx.answerCbQuery('Job not found');
        return;
      }
      await ctx.answerCbQuery('⏭️ Skipped');
      await ctx.editMessageReplyMarkup(undefined);
      logger.info({ jobId, title: job.title }, 'bot: job skipped');
    } catch (err) {
      logger.error({ err, jobId }, 'bot: skip callback error');
      await ctx.answerCbQuery('Error updating');
    }
  });

  // Don't Email Company
  bot.action(/^dontmail:(.+)$/, async (ctx) => {
    const jobId = ctx.match[1];
    try {
      const job = await Job.findByIdAndUpdate(
        jobId,
        { doNotEmailCompany: true },
        { new: true }
      );
      if (!job) {
        await ctx.answerCbQuery('Job not found');
        return;
      }
      await ctx.answerCbQuery('🚫 Company added to do-not-email');
      await ctx.editMessageReplyMarkup(undefined);
      logger.info({ jobId, company: job.company }, 'bot: company do-not-email');
    } catch (err) {
      logger.error({ err, jobId }, 'bot: dontmail callback error');
      await ctx.answerCbQuery('Error updating');
    }
  });
}

module.exports = { registerHandlers, formatDrafts, splitMessage };

