'use strict';

/**
 * mailer.js — Cold email sender with every guardrail enforced in code.
 *
 * Hard rules (all checked inside canSend() before EVERY send):
 *   1. Kill switch (env + Telegram toggle)
 *   2. Send window: 9 AM – 7 PM IST, weekdays only
 *   3. Minimum gap between sends (minGapMinutes from config)
 *   4. Daily limit (DAILY_EMAIL_LIMIT env, default 15)
 *   5. DoNotContact list
 *   6. No duplicate send to same address for same job
 *
 * DRY_RUN=true (default) → logs everything, never calls SMTP.
 * DRY_RUN=false          → real Gmail OAuth2 send via nodemailer.
 */

const nodemailer    = require('nodemailer');
const { google }    = require('googleapis');
const path          = require('path');
const fs            = require('fs');
const EmailLog      = require('../models/EmailLog');
const DoNotContact  = require('../models/DoNotContact');
const killSwitch    = require('./killSwitch');
const logger        = require('../lib/logger');
const config        = require('../../config.json');

// ── Constants ─────────────────────────────────────────────────────────────────
const resume       = require(path.join(process.cwd(), 'resume.json'));
const RESUME_PDF   = path.join(process.cwd(), 'resume.pdf');
const DAILY_LIMIT  = Number(process.env.DAILY_EMAIL_LIMIT) || config.email.dailyLimit || 15;
const DRY_RUN      = process.env.DRY_RUN !== 'false'; // default TRUE — must opt out
const IST_MS       = 5.5 * 60 * 60 * 1000;            // UTC+5:30 in milliseconds

// ── IST helpers ───────────────────────────────────────────────────────────────

/**
 * Convert a UTC Date to its IST equivalent (shifted Date object for UTC accessors).
 * Exported for unit testing with injected dates.
 */
function toIST(date) {
  return new Date(date.getTime() + IST_MS);
}

/**
 * Returns true if `now` falls within the allowed send window.
 * Accepts an optional `now` param so unit tests can inject any timestamp.
 */
function isInSendWindow(now = new Date()) {
  const ist = toIST(now);
  const hour = ist.getUTCHours();
  const day  = ist.getUTCDay(); // 0=Sun … 6=Sat

  const allowed  = config.email.allowedWeekdays || [1, 2, 3, 4, 5];
  const winStart = config.email.sendWindowStart  || 9;
  const winEnd   = config.email.sendWindowEnd    || 19;

  return allowed.includes(day) && hour >= winStart && hour < winEnd;
}

/** Midnight IST today expressed as UTC Date (for MongoDB range queries). */
function getStartOfDayIST(now = new Date()) {
  const ist = toIST(now);
  ist.setUTCHours(0, 0, 0, 0); // midnight IST
  return new Date(ist.getTime() - IST_MS); // back to UTC
}

/** Count successful sends today (IST calendar day). */
async function getDailySentCount() {
  return EmailLog.countDocuments({
    status:  'sent',
    sentAt:  { $gte: getStartOfDayIST() },
  });
}

function getRandomGapMinutes() {
  const min = config.email.minGapMinutes || 3;
  const max = config.email.maxGapMinutes || 10;
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** True if at least the randomized gap (3-10 min) has elapsed since the last outbound email. */
async function isGapSatisfied() {
  const last = await EmailLog.findOne({ status: { $in: ['sent', 'dry-run'] } })
    .sort({ sentAt: -1 })
    .lean();
  if (!last) return true;

  const gapMinutes = last.randomGapMinutes || config.email.minGapMinutes || 3;
  const minGapMs = gapMinutes * 60 * 1000;
  return Date.now() - new Date(last.sentAt).getTime() >= minGapMs;
}

// ── Safety gate ───────────────────────────────────────────────────────────────

/**
 * Full pre-send safety check.
 * @returns {{ ok: boolean, reason: string }}
 */
async function canSend(to, jobId, { isFollowUp = false } = {}) {
  // 1. Kill switch
  if (killSwitch.isKilled()) {
    return { ok: false, reason: 'Kill switch is active' };
  }

  // 2. Time window (enforced even in dry-run)
  if (!isInSendWindow()) {
    return { ok: false, reason: 'Outside send window (9 AM–7 PM IST weekdays)' };
  }

  // 3. Gap between sends
  if (!(await isGapSatisfied())) {
    return { ok: false, reason: 'Required gap between sends (3-10 min) not satisfied' };
  }

  // 4. Daily limit
  const sentToday = await getDailySentCount();
  if (sentToday >= DAILY_LIMIT) {
    return { ok: false, reason: `Daily limit reached (${sentToday}/${DAILY_LIMIT})` };
  }

  const toNorm = to.toLowerCase().trim();

  // 5. DoNotContact
  const dnc = await DoNotContact.findOne({ email: toNorm });
  if (dnc) {
    return { ok: false, reason: `${to} is on DoNotContact list` };
  }

  // 6. Duplicate check for this job + address + type
  const existing = await EmailLog.findOne({ jobId, to: toNorm, isFollowUp }).lean();
  if (existing) {
    return {
      ok:     false,
      reason: `Already sent ${isFollowUp ? 'follow-up' : 'initial'} email to ${to} for this job`,
    };
  }

  return { ok: true, reason: 'All checks passed' };
}

// ── Email builders ────────────────────────────────────────────────────────────

function sig() {
  return [resume.name, resume.phone, resume.portfolio || resume.github, resume.linkedin]
    .filter(Boolean);
}

const OPT_OUT_LINE =
  'To stop receiving emails from me, reply with "unsubscribe" and I\'ll remove you immediately.';

function buildText(body) {
  return `${body}\n\nBest regards,\n${sig().join('\n')}\n\n---\n${OPT_OUT_LINE}`;
}

function buildHtml(body) {
  const escaped = body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>');
  const sigHtml = sig().join('<br>');
  return `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222;max-width:600px;line-height:1.6">
    <p>${escaped}</p>
    <br><p>Best regards,<br>${sigHtml}</p>
    <hr style="border:none;border-top:1px solid #eee;margin:16px 0">
    <p style="font-size:11px;color:#999">${OPT_OUT_LINE}</p>
  </div>`;
}

function buildFollowUpText(job) {
  return buildText(
    `I wanted to briefly follow up on my email from a few days ago regarding the ${job.title} position at ${job.company}.\n\n` +
    `I remain very interested in the opportunity and would love a chance to connect. Please let me know if you need any additional information.`
  );
}

function buildFollowUpHtml(job) {
  return buildHtml(
    `I wanted to briefly follow up on my email from a few days ago regarding the <strong>${job.title}</strong> position at <strong>${job.company}</strong>.\n\n` +
    `I remain very interested in the opportunity and would love a chance to connect. Please let me know if you need any additional information.`
  );
}

// ── Gmail OAuth2 transport ────────────────────────────────────────────────────

async function createTransport() {
  const { GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN, GMAIL_USER } = process.env;
  if (!GMAIL_CLIENT_ID || !GMAIL_CLIENT_SECRET || !GMAIL_REFRESH_TOKEN) {
    throw new Error('Gmail OAuth2 credentials missing (run scripts/getGmailToken.js)');
  }

  const oauth2 = new google.auth.OAuth2(GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET);
  oauth2.setCredentials({ refresh_token: GMAIL_REFRESH_TOKEN });
  const { token } = await oauth2.getAccessToken();

  return nodemailer.createTransport({
    service: 'gmail',
    auth: {
      type:         'OAuth2',
      user:         GMAIL_USER,
      clientId:     GMAIL_CLIENT_ID,
      clientSecret: GMAIL_CLIENT_SECRET,
      refreshToken: GMAIL_REFRESH_TOKEN,
      accessToken:  token,
    },
  });
}

// ── Core send ─────────────────────────────────────────────────────────────────

/**
 * Internal send helper — does NOT perform safety checks (caller must call canSend first).
 */
async function _doSend({ to, subject, text, html, jobId, isFollowUp }) {
  const attachments = fs.existsSync(RESUME_PDF)
    ? [{ filename: 'Resume.pdf', path: RESUME_PDF }]
    : [];

  const mailOptions = {
    from:        `"${resume.name}" <${process.env.GMAIL_USER}>`,
    to,
    subject,
    text,
    html,
    attachments: isFollowUp ? [] : attachments, // no attachment on follow-up
  };

  const randomGapMinutes = getRandomGapMinutes();

  if (DRY_RUN) {
    logger.info({ to, subject, jobId, isFollowUp, dryRun: true, nextGapMinutes: randomGapMinutes }, 'mailer: DRY RUN — email logged, not sent');
    await EmailLog.create({ jobId, to: to.toLowerCase(), subject, status: 'dry-run', isFollowUp, randomGapMinutes });
    return { sent: false, dryRun: true };
  }

  const transport   = await createTransport();
  const info        = await transport.sendMail(mailOptions);
  logger.info({ to, subject, jobId, isFollowUp, messageId: info.messageId, nextGapMinutes: randomGapMinutes }, 'mailer: ✅ email sent');
  await EmailLog.create({ jobId, to: to.toLowerCase(), subject, status: 'sent', isFollowUp, randomGapMinutes });
  return { sent: true, messageId: info.messageId };
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Send the AI-generated cold email for a job.
 * Runs full safety gate before sending.
 */
async function sendColdEmail(job) {
  const to = job.contactEmail;
  if (!to)                            throw new Error(`Job ${job._id} has no contactEmail`);
  if (!job.coldEmail?.subject)        throw new Error(`Job ${job._id} has no coldEmail.subject`);
  if (!job.coldEmail?.body)           throw new Error(`Job ${job._id} has no coldEmail.body`);

  const gate = await canSend(to, job._id, { isFollowUp: false });
  if (!gate.ok) {
    logger.info({ jobId: job._id, reason: gate.reason }, 'mailer: initial email blocked');
    return { sent: false, reason: gate.reason };
  }

  const result = await _doSend({
    to,
    subject:    job.coldEmail.subject,
    text:       buildText(job.coldEmail.body),
    html:       buildHtml(job.coldEmail.body),
    jobId:      job._id,
    isFollowUp: false,
  });

  if (result.sent || result.dryRun) {
    const followUpDate = new Date(Date.now() + (config.email.followUpAfterDays || 4) * 86_400_000);
    await job.updateOne({
      status:             'emailed',
      emailedAt:          new Date(),
      followUpScheduled:  followUpDate,
    });
    logger.info({ jobId: job._id, followUpDate }, 'mailer: follow-up scheduled');
  }

  return result;
}

/**
 * Send a follow-up email for a job that was already emailed.
 * Runs full safety gate before sending.
 */
async function sendFollowUp(job) {
  const to = job.contactEmail;
  if (!to) throw new Error(`Job ${job._id} has no contactEmail`);

  const gate = await canSend(to, job._id, { isFollowUp: true });
  if (!gate.ok) {
    logger.info({ jobId: job._id, reason: gate.reason }, 'mailer: follow-up blocked');
    return { sent: false, reason: gate.reason };
  }

  const subject = `Re: ${job.coldEmail?.subject || `${job.title} at ${job.company}`}`;

  const result = await _doSend({
    to,
    subject,
    text:       buildFollowUpText(job),
    html:       buildFollowUpHtml(job),
    jobId:      job._id,
    isFollowUp: true,
  });

  if (result.sent || result.dryRun) {
    await job.updateOne({ followUpSent: true });
  }

  return result;
}

module.exports = {
  sendColdEmail,
  sendFollowUp,
  canSend,
  isInSendWindow,
  getDailySentCount,
  getStartOfDayIST,
  getRandomGapMinutes,
  toIST,            // exported for testing
  OPT_OUT_LINE,     // exported for testing
};
