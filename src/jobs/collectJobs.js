'use strict';

/**
 * collectJobs.js — Phase 1 cron job
 * Schedule: every 3 hours (config.json → cron.collect)
 * Can also be run standalone: node -e "require('./src/jobs/collectJobs')()"
 */

const { collectAll } = require('../sources/index');
const logger         = require('../lib/logger');

async function run() {
  logger.info('collectJobs: cron triggered');
  try {
    const summary = await collectAll();
    logger.info(summary, 'collectJobs: finished');
  } catch (err) {
    logger.error({ err }, 'collectJobs: unhandled error');
  }
}

module.exports = run;
