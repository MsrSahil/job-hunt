'use strict';

/**
 * src/bot/digest.js — Morning (8 AM) and Evening (6 PM) IST job digests
 * + Daily report (8:30 PM IST).
 *
 * Each digest fetches unreviewed tailored jobs (matchScore >= 60), sorted by
 * score descending, and sends each as a message with inline action buttons.
 */

const cron   = require('node-cron');
const { Markup } = require('telegraf');
const Job      = require('../models/Job');
const EmailLog = require('../models/EmailLog');
const config   = require('../../config.json');
const killSwitch = require('../services/killSwitch');
const logger   = require('../lib/logger');

const MAX_DIGEST_JOBS = 20;

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Build a readable digest card for a single job.
 */
function formatJobCard(job) {
  const score   = job.matchScore ?? '?';
  const reason  = (job.reasons && job.reasons[0]) || '—';
  const loc     = job.location || 'Unknown';
  const company = job.company || 'Unknown';
  const title   = job.title   || 'Untitled';

  let text = '';
  text += `💼 *${escapeMarkdown(title)}*\n`;
  text += `🏢 ${escapeMarkdown(company)}  📍 ${escapeMarkdown(loc)}\n`;
  text += `📊 Match: *${score}%*  •  ${escapeMarkdown(reason)}\n`;

  if (job.applyUrl) {
    text += `🔗 [Apply here](${job.applyUrl})\n`;
  }

  return text;
}

/**
 * Escape MarkdownV2 special chars (Telegram requires this).
 */
function escapeMarkdown(str) {
  if (!str) return '';
  return str.replace(/([_*[\]()~`>#+\-=|{}.!\\])/g, '\\$1');
}

/**
 * Build inline keyboard for a job card.
 */
function jobInlineKeyboard(jobId) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('📄 Show Drafts',      `drafts:${jobId}`),
      Markup.button.callback('✅ Mark Applied',      `applied:${jobId}`),
    ],
    [
      Markup.button.callback('⏭️ Skip',              `skip:${jobId}`),
      Markup.button.callback('🚫 Don\'t Email Co.',  `dontmail:${jobId}`),
    ],
  ]);
}

// ── Digest sender ────────────────────────────────────────────────────────────

/**
 * Fetch pending digest jobs and send them to the user.
 * @param {import('telegraf').Telegraf} bot
 * @param {number} chatId  User's Telegram chat/user ID
 * @param {'morning'|'evening'} period
 */
async function sendDigest(bot, chatId, period) {
  try {
    const jobs = await Job.find({
      tailored:       true,
      matchScore:     { $gte: config.filters.minMatchScore },
      status:         'new',
      skippedByUser:  false,
    })
      .sort({ matchScore: -1 })
      .limit(MAX_DIGEST_JOBS)
      .lean();

    if (jobs.length === 0) {
      await bot.telegram.sendMessage(
        chatId,
        `☀️ *${period === 'morning' ? 'Morning' : 'Evening'} Digest*\n\nNo new jobs matching your criteria\\. Keep checking\\!`,
        { parse_mode: 'MarkdownV2' }
      );
      return;
    }

    const header = period === 'morning'
      ? `☀️ *Morning Digest* — ${jobs.length} jobs to review`
      : `🌇 *Evening Digest* — ${jobs.length} jobs still pending`;

    await bot.telegram.sendMessage(chatId, escapeMarkdown(header), { parse_mode: 'MarkdownV2' });

    for (const job of jobs) {
      const text = formatJobCard(job);
      await bot.telegram.sendMessage(chatId, text, {
        parse_mode: 'MarkdownV2',
        disable_web_page_preview: true,
        ...jobInlineKeyboard(job._id.toString()),
      });
    }

    logger.info({ period, count: jobs.length }, 'digest: sent');
  } catch (err) {
    logger.error({ err, period }, 'digest: error sending');
  }
}

// ── Daily report ─────────────────────────────────────────────────────────────

/**
 * Send a daily summary report.
 */
async function sendDailyReport(bot, chatId) {
  try {
    const report = await buildReportText();
    await bot.telegram.sendMessage(chatId, report, { parse_mode: 'MarkdownV2' });
    logger.info('digest: daily report sent');
  } catch (err) {
    logger.error({ err }, 'digest: daily report error');
  }
}

/**
 * Build the report text (shared with /report command).
 */
async function buildReportText() {
  // Today in IST
  const nowIST = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const startOfDay = new Date(nowIST);
  startOfDay.setHours(0, 0, 0, 0);

  const [
    totalJobs,
    byStatus,
    emailsSentToday,
    emailsSentTotal,
    repliesTotal,
    followUpsPending,
  ] = await Promise.all([
    Job.countDocuments(),
    getStatusCounts(),
    EmailLog.countDocuments({ status: 'sent', sentAt: { $gte: startOfDay } }),
    EmailLog.countDocuments({ status: 'sent' }),
    Job.countDocuments({ status: 'replied' }),
    Job.countDocuments({
      status:            'emailed',
      followUpScheduled: { $ne: null },
      followUpSent:      false,
    }),
  ]);

  const ks = killSwitch.status();

  let text = `📊 *Daily Report*\n\n`;
  text += `Total jobs: *${totalJobs}*\n\n`;
  text += `*Pipeline:*\n`;
  text += `  🆕 New: ${byStatus.new || 0}\n`;
  text += `  ✅ Applied: ${byStatus.applied || 0}\n`;
  text += `  📧 Emailed: ${byStatus.emailed || 0}\n`;
  text += `  ✉️ Replied: ${byStatus.replied || 0}\n`;
  text += `  🎉 Interview: ${byStatus.interview || 0}\n`;
  text += `  ❌ Rejected: ${byStatus.rejected || 0}\n\n`;
  text += `*Email stats:*\n`;
  text += `  Sent today: ${emailsSentToday}\n`;
  text += `  Sent total: ${emailsSentTotal}\n`;
  text += `  Replies: ${repliesTotal}\n`;
  text += `  Follow\\-ups pending: ${followUpsPending}\n\n`;
  text += `*System:*\n`;
  text += `  Kill switch: ${ks.envKilled ? '🔴 ENV KILLED' : ks.telegramPaused ? '⏸️ Paused' : '🟢 Active'}\n`;
  text += `  Dry run: ${process.env.DRY_RUN !== 'false' ? '✅ On' : '⚠️ Off'}`;

  return text;
}

async function getStatusCounts() {
  const pipeline = await Job.aggregate([
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  const counts = {};
  for (const item of pipeline) {
    counts[item._id] = item.count;
  }
  return counts;
}

// ── Register cron schedules ──────────────────────────────────────────────────

function registerDigestCrons(bot, chatId) {
  // Morning digest — 8 AM IST, weekdays
  cron.schedule(config.cron.digestMorning, () => {
    logger.info('cron: morning digest triggered');
    sendDigest(bot, chatId, 'morning');
  }, { timezone: 'Asia/Kolkata' });

  // Evening digest — 6 PM IST, weekdays
  cron.schedule(config.cron.digestEvening, () => {
    logger.info('cron: evening digest triggered');
    sendDigest(bot, chatId, 'evening');
  }, { timezone: 'Asia/Kolkata' });

  // Daily report — 8:30 PM IST, every day
  cron.schedule(config.cron.dailyReport, () => {
    logger.info('cron: daily report triggered');
    sendDailyReport(bot, chatId);
  }, { timezone: 'Asia/Kolkata' });

  logger.info('bot: digest crons registered (morning, evening, daily report)');
}

module.exports = {
  registerDigestCrons,
  sendDigest,
  sendDailyReport,
  buildReportText,
  formatJobCard,
  escapeMarkdown,
  jobInlineKeyboard,
};

