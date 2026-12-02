'use strict';

/**
 * src/bot/alerts.js — Instant Telegram alerts for email replies.
 *
 * Subscribes to the `replyEmitter` EventEmitter exported by
 * src/services/followUp.js. On each 'reply' event, sends the
 * user a Telegram message with context about the reply.
 */

const { replyEmitter } = require('../services/followUp');
const { escapeMarkdown } = require('./digest');
const logger = require('../lib/logger');

/**
 * Register reply event listener that sends instant Telegram alerts.
 * @param {import('telegraf').Telegraf} bot
 * @param {number} chatId  User's Telegram chat/user ID
 */
function registerAlerts(bot, chatId) {
  replyEmitter.on('reply', async ({ job, subject, isInterview, isOptOut, fromAddress }) => {
    try {
      const company = job?.company || 'Unknown company';
      const title   = job?.title   || 'Unknown role';
      let message;

      if (isInterview) {
        message =
          `🎉 *Interview interest detected\\!*\n\n` +
          `🏢 ${escapeMarkdown(company)}\n` +
          `💼 ${escapeMarkdown(title)}\n` +
          `✉️ From: ${escapeMarkdown(fromAddress || 'unknown')}\n` +
          `📬 Subject: ${escapeMarkdown(subject || '(no subject)')}\n\n` +
          `Check your inbox and respond ASAP\\!`;
      } else if (isOptOut) {
        message =
          `🚫 *Opt\\-out received*\n\n` +
          `🏢 ${escapeMarkdown(company)}\n` +
          `💼 ${escapeMarkdown(title)}\n` +
          `✉️ From: ${escapeMarkdown(fromAddress || 'unknown')}\n\n` +
          `Address added to DoNotContact automatically\\.`;
      } else {
        message =
          `✉️ *Reply received*\n\n` +
          `🏢 ${escapeMarkdown(company)}\n` +
          `💼 ${escapeMarkdown(title)}\n` +
          `✉️ From: ${escapeMarkdown(fromAddress || 'unknown')}\n` +
          `📬 Subject: ${escapeMarkdown(subject || '(no subject)')}\n\n` +
          `Check your inbox for details\\.`;
      }

      await bot.telegram.sendMessage(chatId, message, { parse_mode: 'MarkdownV2' });
      logger.info({ company, isInterview, isOptOut }, 'alert: reply notification sent');
    } catch (err) {
      logger.error({ err }, 'alert: failed to send reply notification');
    }
  });

  logger.info('bot: reply alerts registered');
}

module.exports = { registerAlerts };

