'use strict';

/**
 * tailorJobs.js — Phase 2 cron job
 * Schedule: every 30 minutes (config.json → cron.tailor)
 *
 * Flow per run:
 *   1. Find up to BATCH_SIZE jobs where tailored=false and skippedByUser=false
 *   2. For each, call claude.tailor()
 *   3. If matchScore >= minMatchScore → save all drafts to Job document
 *   4. If matchScore < minMatchScore → mark tailored=true, save score only (no drafts)
 *   5. Wait INTER_JOB_DELAY_MS between jobs to respect Claude rate limits
 *
 * Can also be run standalone:
 *   node -e "require('./src/jobs/tailorJobs')()"
 */

const Job          = require('../models/Job');
const { tailor, getProvider } = require('../services/claude');
const killSwitch   = require('../services/killSwitch');
const config       = require('../../config.json');
const logger       = require('../lib/logger');

const MIN_SCORE         = config.filters.minMatchScore || 60;
const BATCH_SIZE        = 10;   // max Claude calls per cron run
const INTER_JOB_DELAY_MS = 3500; // pause between jobs (rate-limit guard)

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function run() {
  if (killSwitch.isKilled()) {
    logger.warn('tailorJobs: kill switch active — aborting');
    return;
  }

  if (!getProvider()) {
    logger.warn('tailorJobs: neither GEMINI_API_KEY nor ANTHROPIC_API_KEY is set — skipping');
    return;
  }

  // ── Find unprocessed jobs ──────────────────────────────────────────────────
  const jobs = await Job.find({
    tailored:      false,
    skippedByUser: false,
  })
    .sort({ postedAt: -1 })
    .limit(BATCH_SIZE);

  if (jobs.length === 0) {
    logger.info('tailorJobs: no untailored jobs — nothing to do');
    return;
  }

  logger.info({ count: jobs.length, minScore: MIN_SCORE }, 'tailorJobs: starting batch');

  let draftsSaved = 0;
  let belowThreshold = 0;
  let errors = 0;

  for (let i = 0; i < jobs.length; i++) {
    const job = jobs[i];

    // Re-check kill switch between jobs
    if (killSwitch.isKilled()) {
      logger.warn('tailorJobs: kill switch triggered mid-batch — stopping');
      break;
    }

    try {
      const result = await tailor(job);

      // Always save matchScore, reasons, missingSkills
      const update = {
        tailored:      true,
        matchScore:    result.matchScore,
        reasons:       result.reasons,
        missingSkills: result.missingSkills,
      };

      if (result.matchScore >= MIN_SCORE) {
        // High enough — save full application drafts
        update.coverNote        = result.coverNote;
        update.coldEmail        = result.coldEmail;
        update.linkedInNote     = result.linkedInNote;
        update.linkedInFollowUp = result.linkedInFollowUp;
        update.appAnswers       = result.appAnswers;
        draftsSaved++;

        logger.info(
          { jobId: job._id, title: job.title, company: job.company, score: result.matchScore },
          'tailorJobs: ✅ drafts saved'
        );
      } else {
        belowThreshold++;
        logger.info(
          { jobId: job._id, title: job.title, score: result.matchScore, threshold: MIN_SCORE },
          'tailorJobs: ⬇ score below threshold — no drafts'
        );
      }

      await Job.findByIdAndUpdate(job._id, update);
    } catch (err) {
      errors++;
      logger.error({ err, jobId: job._id, title: job.title }, 'tailorJobs: error processing job');

      // If AI auth fails (401/403), abort batch — no point continuing
      const status = err.status || err.statusCode;
      if (status === 401 || status === 403) {
        logger.error('tailorJobs: AI API auth failed — check GEMINI_API_KEY / ANTHROPIC_API_KEY. Aborting batch.');
        break;
      }
    }

    // Inter-job pause (skip after last job)
    if (i < jobs.length - 1) {
      await sleep(INTER_JOB_DELAY_MS);
    }
  }

  logger.info(
    { draftsSaved, belowThreshold, errors, batchSize: jobs.length },
    'tailorJobs: batch complete'
  );
}

module.exports = run;
