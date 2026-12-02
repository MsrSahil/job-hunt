'use strict';

/**
 * src/index.js — Application entry point
 *
 * Phases active:
 *   Phase 1 — collectJobs cron (every 3h)
 *   Phase 2 — tailorJobs cron (every 30m)
 *   Phase 3 — emailJobs cron (every 5m, self-gated by send window)
 *   Phase 4 — Telegram bot (Telegraf.js, digests, alerts)
 *   Phase 5 — React dashboard API & static client
 */

require('dotenv').config();

const fs        = require('fs');
const path      = require('path');
const cors      = require('cors');
const express   = require('express');
const mongoose  = require('mongoose');
const cron      = require('node-cron');
const config    = require('../config.json');
const logger    = require('./lib/logger');
const { errorHandler } = require('./lib/errors');
const collectJobs = require('./jobs/collectJobs');
const tailorJobs  = require('./jobs/tailorJobs');
const emailJobs   = require('./jobs/emailJobs');
const { createBot } = require('./bot/index');
const authRouter    = require('./api/auth');
const jobsRouter    = require('./api/jobs');
const draftsRouter  = require('./api/drafts');
const statsRouter   = require('./api/stats');

// ── MongoDB ───────────────────────────────────────────────────────────────────

async function connectDB() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set in .env');

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  logger.info({ uri: uri.replace(/\/\/.*@/, '//<credentials>@') }, 'MongoDB connected');
}

// ── Express ───────────────────────────────────────────────────────────────────

function createServer() {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      uptime: process.uptime(),
      db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      dryRun: process.env.DRY_RUN !== 'false',
      killed: process.env.KILL_SWITCH === 'true',
    });
  });

  // Phase 5 — Dashboard REST API
  app.use('/api', authRouter);
  app.use('/api', authRouter.authMiddleware, jobsRouter);
  app.use('/api', authRouter.authMiddleware, draftsRouter);
  app.use('/api', authRouter.authMiddleware, statsRouter);

  // Serve built React dashboard in production if client/dist exists
  const clientDist = path.join(__dirname, '..', 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      return res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}

// ── Cron ──────────────────────────────────────────────────────────────────────

function registerCrons() {
  cron.schedule(config.cron.collect, () => {
    logger.info('cron: collectJobs triggered');
    collectJobs().catch((err) => logger.error({ err }, 'cron: collectJobs error'));
  }, { timezone: 'Asia/Kolkata' });

  logger.info({ schedule: config.cron.collect }, 'cron: collectJobs registered');

  // Phase 2 — AI tailoring (every 30 min)
  cron.schedule(config.cron.tailor, () => {
    logger.info('cron: tailorJobs triggered');
    tailorJobs().catch((err) => logger.error({ err }, 'cron: tailorJobs error'));
  }, { timezone: 'Asia/Kolkata' });

  logger.info({ schedule: config.cron.tailor }, 'cron: tailorJobs registered');

  // Phase 3 — Email sender + reply detector (every 5 min, self-gated by time window)
  cron.schedule(config.cron.emailCheck, () => {
    emailJobs().catch((err) => logger.error({ err }, 'cron: emailJobs error'));
  }, { timezone: 'Asia/Kolkata' });

  logger.info({ schedule: config.cron.emailCheck }, 'cron: emailJobs registered');
}

// ── Boot ──────────────────────────────────────────────────────────────────────

async function boot() {
  logger.info('Job Hunt Copilot starting…');

  await connectDB();

  const app  = createServer();
  const port = process.env.PORT || 3000;
  app.listen(port, () => logger.info({ port }, 'HTTP server listening'));

  registerCrons();

  // Phase 4 — Telegram bot
  const bot = createBot();
  if (bot) {
    bot.launch();
    logger.info('Telegram bot launched (long-polling mode)');
  }

  // Run once immediately on startup so we don't wait 3h on first deploy
  logger.info('Running initial collection on boot…');
  await collectJobs();

  // Tailor any jobs already in DB on boot (non-blocking)
  tailorJobs().catch((err) => logger.error({ err }, 'boot: tailorJobs error'));

  // Note: emailJobs is NOT run on boot — it respects the 9AM–7PM IST window
  // and will fire naturally via the cron schedule.

  logger.info('Boot complete. Crons active.');
}

if (require.main === module) {
  boot().catch((err) => {
    logger.error({ err }, 'Fatal boot error');
    process.exit(1);
  });
}

module.exports = { createServer, connectDB, registerCrons, boot };
