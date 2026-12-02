'use strict';

/**
 * emailJobs.js — Phase 3 cron job
 * Schedule: every 5 minutes (config.json → cron.emailCheck)
 *
 * Each run:
 *   1. Detect replies → cancel follow-ups → handle opt-outs
 *   2. Send pending follow-ups (oldest first, gap-gated)
 *   3. Find ONE job ready for cold email (matchScore ≥ 75, contactEmail set)
 *      and attempt to send it (canSend will block if outside window/limit/gap)
 *
 * Can also be run standalone:
 *   node -e "require('dotenv').config(); require('./src/jobs/emailJobs')()"
 */

const Job                     = require('../models/Job');
const { sendColdEmail }       = require('../services/mailer');
const { processFollowUps, detectRepliesAndCancel } = require('../services/followUp');
const killSwitch              = require('../services/killSwitch');
const logger                  = require('../lib/logger');
const config                  = require('../../config.json');

// Minimum matchScore required to auto-send a cold email (higher than tailor threshold)
const AUTO_EMAIL_SCORE = 75;

async function run() {
  if (killSwitch.isKilled()) {
    logger.warn('emailJobs: kill switch active — aborting');
    return;
  }

  logger.info('emailJobs: cron triggered');

  // ── Step 1: Reply detection & follow-up cancellation ─────────────────────
  try {
    const replied = await detectRepliesAndCancel();
    if (replied.length > 0) {
      logger.info({ count: replied.length }, 'emailJobs: replies processed');
    }
  } catch (err) {
    logger.error({ err }, 'emailJobs: reply detection error (non-fatal)');
  }

  // ── Step 2: Send pending follow-ups ──────────────────────────────────────
  try {
    const followUpsSent = await processFollowUps();
    if (followUpsSent > 0) {
      logger.info({ followUpsSent }, 'emailJobs: follow-ups sent');
      // If a follow-up was sent, the gap is now occupied — skip cold email this run
      return;
    }
  } catch (err) {
    logger.error({ err }, 'emailJobs: follow-up processing error (non-fatal)');
  }

  // ── Step 3: Send one new cold email ───────────────────────────────────────
  // Criteria:
  //   - tailored + matchScore >= AUTO_EMAIL_SCORE
  //   - contactEmail is published in the job post (not null)
  //   - not yet emailed, not skipped, not flagged doNotEmailCompany
  const job = await Job.findOne({
    tailored:          true,
    matchScore:        { $gte: AUTO_EMAIL_SCORE },
    contactEmail:      { $ne: null, $exists: true },
    emailedAt:         null,
    skippedByUser:     false,
    doNotEmailCompany: false,
    status:            'new',
  }).sort({ matchScore: -1, postedAt: -1 }); // highest score first

  if (!job) {
    logger.info('emailJobs: no jobs ready for cold email this run');
    return;
  }

  logger.info(
    { jobId: job._id, title: job.title, company: job.company, score: job.matchScore },
    'emailJobs: attempting cold email'
  );

  try {
    const result = await sendColdEmail(job);
    logger.info({ result, jobId: job._id }, 'emailJobs: cold email result');
  } catch (err) {
    logger.error({ err, jobId: job._id }, 'emailJobs: cold email send error');
  }
}

module.exports = run;
