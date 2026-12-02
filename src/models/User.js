'use strict';

/**
 * Single-user model for the React dashboard.
 * Password is bcrypt-hashed and stored in env; this model is a placeholder
 * for Phase 5. The actual credential comes from DASHBOARD_PASSWORD env var
 * and is compared at login time — no DB write needed for auth.
 */
const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    username:     { type: String, default: 'admin' },
    passwordHash: { type: String, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
