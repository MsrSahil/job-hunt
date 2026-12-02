'use strict';

/**
 * src/api/auth.js — Dashboard authentication (POST /api/login) & JWT middleware.
 *
 * Uses DASHBOARD_PASSWORD and JWT_SECRET from environment variables.
 * Supports either a plain-text DASHBOARD_PASSWORD or a bcrypt hash ($2a$/$2b$/$2y$).
 */

const crypto  = require('crypto');
const express = require('express');
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');

const router = express.Router();

const JWT_EXPIRES_IN = '7d';

/**
 * Verify candidate password against configured DASHBOARD_PASSWORD.
 * @param {string} candidate
 * @param {string} configured
 * @returns {Promise<boolean>}
 */
async function verifyPassword(candidate, configured) {
  if (typeof candidate !== 'string' || !configured) return false;

  if (/^\$2[aby]\$\d{2}\$/.test(configured)) {
    return bcrypt.compare(candidate, configured);
  }

  // Constant-time comparison for plain-text env passwords
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(configured, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * POST /api/login
 * Body: { password: string }
 * Returns: { token: string, expiresIn: string }
 */
router.post('/login', async (req, res, next) => {
  try {
    const { password } = req.body || {};
    const configured = process.env.DASHBOARD_PASSWORD;
    const secret = process.env.JWT_SECRET;

    if (!configured) {
      return res.status(500).json({ error: 'DASHBOARD_PASSWORD is not configured on server' });
    }
    if (!secret) {
      return res.status(500).json({ error: 'JWT_SECRET is not configured on server' });
    }
    if (!password) {
      return res.status(400).json({ error: 'Password is required' });
    }

    const valid = await verifyPassword(password, configured);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid password' });
    }

    const token = jwt.sign({ role: 'admin' }, secret, { expiresIn: JWT_EXPIRES_IN });
    return res.json({ token, expiresIn: JWT_EXPIRES_IN });
  } catch (err) {
    return next(err);
  }
});

/**
 * Express middleware that requires a valid Bearer JWT in Authorization header.
 */
function authMiddleware(req, res, next) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    return res.status(500).json({ error: 'JWT_SECRET is not configured on server' });
  }

  try {
    const decoded = jwt.verify(match[1], secret);
    req.user = decoded;
    return next();
  } catch (_err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

module.exports = router;
module.exports.authMiddleware = authMiddleware;
module.exports.verifyPassword = verifyPassword;
