'use strict';

/**
 * killSwitch.js
 * Single source of truth for the global pause state.
 * Checked by mailer, cron jobs, and the Telegram bot before any outbound action.
 *
 * Sources (in priority order):
 *   1. KILL_SWITCH=true env var  → always off
 *   2. In-memory flag toggled by /pause and /resume Telegram commands
 */

let paused = false; // runtime toggle via Telegram

function isKilled() {
  if (process.env.KILL_SWITCH === 'true') return true;
  return paused;
}

function pause() {
  paused = true;
}

function resume() {
  paused = false;
}

function status() {
  return {
    envKilled: process.env.KILL_SWITCH === 'true',
    telegramPaused: paused,
    active: !isKilled(),
  };
}

module.exports = { isKilled, pause, resume, status };
