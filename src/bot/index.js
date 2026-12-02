'use strict';

/**
 * src/bot/index.js — Telegram bot initialisation and whitelist middleware.
 *
 * Security: only messages from TELEGRAM_MY_USER_ID are processed.
 * All other updates are silently dropped.
 */

const { Telegraf } = require('telegraf');
const logger       = require('../lib/logger');
const { registerHandlers }   = require('./handlers');
const { registerAlerts }     = require('./alerts');
const { registerDigestCrons } = require('./digest');

// ── Whitelist middleware ──────────────────────────────────────────────────────

/**
 * Creates a middleware that only lets through updates from allowedUserId.
 * @param {number} allowedUserId  Numeric Telegram user ID.
 * @returns {Function} Telegraf middleware
 */
function whitelistMiddleware(allowedUserId) {
  return (ctx, next) => {
    const fromId = ctx.from?.id;
    if (!fromId || fromId !== allowedUserId) {
      logger.warn({ fromId }, 'bot: blocked update from unauthorised user');
      return; // silently drop
    }
    return next();
  };
}

// ── Bot factory ──────────────────────────────────────────────────────────────

/**
 * Create, configure, and return the Telegraf bot instance.
 * Does NOT call bot.launch() — the caller (index.js boot) does that.
 */
function createBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    logger.warn('bot: TELEGRAM_BOT_TOKEN not set — Telegram bot disabled');
    return null;
  }

  const userId = Number(process.env.TELEGRAM_MY_USER_ID);
  if (!userId || Number.isNaN(userId)) {
    logger.warn('bot: TELEGRAM_MY_USER_ID not set — Telegram bot disabled');
    return null;
  }

  const bot = new Telegraf(token);

  // Apply whitelist — runs before every handler
  bot.use(whitelistMiddleware(userId));

  // Register command handlers + inline button callbacks
  registerHandlers(bot);

  // Subscribe to replyEmitter for instant alerts
  registerAlerts(bot, userId);

  // Register morning / evening / daily-report crons
  registerDigestCrons(bot, userId);

  // Graceful shutdown
  const shutdown = (signal) => {
    logger.info({ signal }, 'bot: stopping');
    bot.stop(signal);
  };
  process.once('SIGINT',  () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  logger.info({ userId }, 'bot: configured (not launched yet)');
  return bot;
}

module.exports = { createBot, whitelistMiddleware };

