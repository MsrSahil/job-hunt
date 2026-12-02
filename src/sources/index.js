'use strict';

/**
 * sources/index.js — Source orchestrator
 *
 * 1. Calls every enabled source's fetch()
 * 2. Applies filter.js rules
 * 3. Deduplicates against existing DB records
 * 4. Saves new jobs to MongoDB
 * Returns a summary { total, saved, skipped, filtered }
 */

const adzuna      = require('./adzuna');
const remotive    = require('./remotive');
const rss         = require('./rss');
const gmailAlerts = require('./gmailAlerts');
const { filterJob }     = require('../services/filter');
const { findDuplicate } = require('../services/dedup');
const Job         = require('../models/Job');
const logger      = require('../lib/logger');

const SOURCES = [adzuna, remotive, rss, gmailAlerts];

async function collectAll() {
  logger.info('sources: starting collection run');

  // ── 1. Fetch from all sources in parallel ────────────────────────────────
  const results = await Promise.allSettled(SOURCES.map((s) => s.fetch()));
  const raw = [];

  results.forEach((r, i) => {
    if (r.status === 'fulfilled') raw.push(...r.value);
    else logger.error({ err: r.reason, source: i }, 'Source fetch rejected');
  });

  logger.info({ total: raw.length }, 'sources: raw jobs collected');

  // ── 2. Filter + dedup + save ─────────────────────────────────────────────
  let saved    = 0;
  let filtered = 0;
  let dupes    = 0;

  for (const job of raw) {
    // Strip internal fields not in schema
    delete job._feedName;

    // Filter
    const { pass, reason } = filterJob(job);
    if (!pass) {
      logger.debug({ title: job.title, reason }, 'sources: filtered out');
      filtered++;
      continue;
    }

    // Dedup
    const existing = await findDuplicate(job);
    if (existing) {
      logger.debug({ title: job.title }, 'sources: duplicate skipped');
      dupes++;
      continue;
    }

    // Save
    try {
      await Job.create(job);
      saved++;
      logger.info({ title: job.title, company: job.company, source: job.source }, 'sources: job saved');
    } catch (err) {
      if (err.code === 11000) {
        // Race condition — another process inserted same applyUrl
        dupes++;
      } else {
        logger.error({ err, job }, 'sources: failed to save job');
      }
    }
  }

  const summary = { total: raw.length, saved, filtered, dupes };
  logger.info(summary, 'sources: collection run complete');
  return summary;
}

module.exports = { collectAll };
