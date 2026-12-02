'use strict';

/**
 * followUp.js — Follow-up scheduling, reply detection, and opt-out handling.
 *
 * Responsibilities:
 *   processFollowUps()      – find jobs due for follow-up, send via mailer
 *   detectRepliesAndCancel()– IMAP-scan for replies; cancel follow-ups; handle opt-outs
 *   addToDoNotContact()     – convenience wrapper
 *
 * Hard rules enforced here:
 *   - Follow-up only sent once per job (followUpSent flag)
 *   - If a reply contains opt-out keywords → address added to DoNotContact
 *   - Telegram alert on reply / interview keyword (Phase 4 wires this in via event emitter)
 */

const Imap           = require('imap');
const { simpleParser } = require('mailparser');
const Job            = require('../models/Job');
const DoNotContact   = require('../models/DoNotContact');
const { sendFollowUp } = require('./mailer');
const logger         = require('../lib/logger');

// ── Event emitter for Phase 4 Telegram alerts ─────────────────────────────────
const { EventEmitter } = require('events');
const replyEmitter = new EventEmitter();

// ── Opt-out / interview keyword lists ─────────────────────────────────────────
const OPT_OUT_KEYWORDS  = ['unsubscribe', 'remove me', 'opt out', 'stop emailing', 'do not contact', 'not interested'];
const INTERVIEW_KEYWORDS = ['interview', 'shortlisted', 'schedule', 'call', 'meet', 'offer', 'selected'];

// ── IMAP helpers ──────────────────────────────────────────────────────────────

function createImapClient() {
  return new Imap({
    user:        process.env.GMAIL_USER,
    password:    process.env.GMAIL_APP_PASSWORD || '',
    host:        'imap.gmail.com',
    port:        993,
    tls:         true,
    tlsOptions:  { rejectUnauthorized: false },
    authTimeout: 10_000,
  });
}

function fetchEmailsSince(imap, sinceDate) {
  return new Promise((resolve, reject) => {
    const dateStr = sinceDate.toLocaleDateString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
    }).replace(/ /g, '-');

    imap.search([['SINCE', dateStr]], (err, uids) => {
      if (err) return reject(err);
      if (!uids || uids.length === 0) return resolve([]);

      const buffers = [];
      const f = imap.fetch(uids, { bodies: '' });

      f.on('message', (msg) => {
        const chunks = [];
        msg.on('body', (stream) => {
          stream.on('data', (c) => chunks.push(c));
          stream.once('end', () => buffers.push(Buffer.concat(chunks)));
        });
      });
      f.once('error', reject);
      f.once('end', () => resolve(buffers));
    });
  });
}

async function fetchInboxSince(sinceDate) {
  const imap = createImapClient();
  return new Promise((resolve, reject) => {
    imap.once('ready', () => {
      imap.openBox('INBOX', true, async (err) => {
        if (err) { imap.end(); return reject(err); }
        try {
          const buffers = await fetchEmailsSince(imap, sinceDate);
          const parsed  = await Promise.all(buffers.map((b) => simpleParser(b)));
          imap.end();
          resolve(parsed);
        } catch (e) {
          imap.end();
          reject(e);
        }
      });
    });
    imap.once('error', reject);
    imap.connect();
  });
}

// ── Reply matching ────────────────────────────────────────────────────────────

function domainOf(email) {
  if (!email || !email.includes('@')) return '';
  return email.split('@')[1].toLowerCase().trim();
}

function isLikelyReply(inboxEmail, job) {
  const subject      = (inboxEmail.subject || '').toLowerCase();
  const fromAddress  = (inboxEmail.from?.value?.[0]?.address || '').toLowerCase();
  const fromDomain   = domainOf(fromAddress);
  const jobDomain    = domainOf(job.contactEmail || '');
  const origSubject  = (job.coldEmail?.subject || '').toLowerCase();

  // Match by domain
  if (jobDomain && fromDomain === jobDomain) return true;

  // Match by Re: subject
  if (origSubject && subject.includes(origSubject.substring(0, 20))) return true;
  if (subject.startsWith('re:') && subject.includes(job.company.toLowerCase().substring(0, 8))) return true;

  return false;
}

function containsOptOut(email) {
  const text = [(email.text || ''), (email.subject || '')].join(' ').toLowerCase();
  return OPT_OUT_KEYWORDS.some((kw) => text.includes(kw));
}

function containsInterviewKeyword(email) {
  const text = [(email.text || ''), (email.subject || '')].join(' ').toLowerCase();
  return INTERVIEW_KEYWORDS.some((kw) => text.includes(kw));
}

// ── Public functions ──────────────────────────────────────────────────────────

/**
 * Add an email address to the DoNotContact list.
 */
async function addToDoNotContact(email, reason = 'User opted out via reply') {
  try {
    await DoNotContact.create({ email: email.toLowerCase().trim(), reason });
    logger.info({ email, reason }, 'followUp: added to DoNotContact');
  } catch (err) {
    if (err.code !== 11000) throw err; // ignore duplicate
  }
}

/**
 * Find all jobs due for a follow-up and send them.
 * Sends at most one follow-up per cron run to enforce gap limits.
 *
 * @returns {Promise<number>} number of follow-ups sent/attempted
 */
async function processFollowUps() {
  const now = new Date();

  const jobs = await Job.find({
    status:              'emailed',
    followUpScheduled:   { $lte: now, $ne: null },
    followUpSent:        false,
    skippedByUser:       false,
    doNotEmailCompany:   false,
  }).sort({ followUpScheduled: 1 }).limit(5);

  if (jobs.length === 0) {
    logger.info('followUp: no follow-ups due');
    return 0;
  }

  logger.info({ count: jobs.length }, 'followUp: processing due follow-ups');
  let sent = 0;

  for (const job of jobs) {
    try {
      const result = await sendFollowUp(job);
      if (result.sent || result.dryRun) sent++;
      logger.info({ jobId: job._id, result }, 'followUp: follow-up result');

      // Gap is enforced inside sendFollowUp/canSend; if blocked, stop trying
      if (!result.sent && !result.dryRun) break;
    } catch (err) {
      logger.error({ err, jobId: job._id }, 'followUp: error sending follow-up');
    }
  }

  return sent;
}

/**
 * IMAP-scan the inbox for replies to jobs we emailed.
 * - Cancels pending follow-ups
 * - Adds opt-out addresses to DoNotContact
 * - Emits events for Phase 4 Telegram alerts
 *
 * @returns {Promise<object[]>} array of replied job summaries
 */
async function detectRepliesAndCancel() {
  if (!process.env.GMAIL_APP_PASSWORD) {
    logger.warn('followUp: GMAIL_APP_PASSWORD not set — skipping reply detection');
    return [];
  }

  // Find jobs we emailed in the last 30 days that haven't had a reply logged
  const cutoff = new Date(Date.now() - 30 * 86_400_000);
  const emailedJobs = await Job.find({
    status:    'emailed',
    emailedAt: { $gte: cutoff },
  }).lean();

  if (emailedJobs.length === 0) return [];

  // Oldest emailedAt — only fetch inbox emails since then
  const oldestEmail = emailedJobs.reduce(
    (min, j) => (new Date(j.emailedAt) < min ? new Date(j.emailedAt) : min),
    new Date()
  );

  let inboxEmails;
  try {
    inboxEmails = await fetchInboxSince(new Date(oldestEmail.getTime() - 3_600_000)); // 1h buffer
    logger.info({ count: inboxEmails.length }, 'followUp: inbox emails fetched');
  } catch (err) {
    logger.error({ err }, 'followUp: IMAP fetch failed');
    return [];
  }

  const repliedJobs = [];

  for (const job of emailedJobs) {
    // Skip if reply already processed
    const jobDoc = await Job.findById(job._id);
    if (jobDoc.status === 'replied') continue;

    // Find matching inbox email received AFTER we sent
    const match = inboxEmails.find(
      (e) =>
        new Date(e.date || 0) > new Date(job.emailedAt) &&
        isLikelyReply(e, job)
    );

    if (!match) continue;

    logger.info({ jobId: job._id, subject: match.subject }, 'followUp: reply detected ✉️');

    const isOptOut    = containsOptOut(match);
    const isInterview = containsInterviewKeyword(match);

    // Update job status
    await Job.findByIdAndUpdate(job._id, {
      status:             'replied',
      followUpScheduled:  null,
      followUpSent:       true,  // cancel pending follow-up
    });

    // Handle opt-out
    if (isOptOut && job.contactEmail) {
      await addToDoNotContact(job.contactEmail, 'Replied with opt-out request');
    }

    // Emit event for Telegram bot (Phase 4)
    replyEmitter.emit('reply', {
      job:         job,
      subject:     match.subject,
      isOptOut,
      isInterview,
      fromAddress: match.from?.value?.[0]?.address,
    });

    repliedJobs.push({ jobId: job._id, title: job.title, company: job.company, isInterview, isOptOut });
  }

  if (repliedJobs.length > 0) {
    logger.info({ count: repliedJobs.length }, 'followUp: reply detection complete');
  }

  return repliedJobs;
}

module.exports = {
  processFollowUps,
  detectRepliesAndCancel,
  addToDoNotContact,
  replyEmitter,         // Phase 4 bot subscribes to this
  containsOptOut,       // exported for testing
  containsInterviewKeyword, // exported for testing
};
