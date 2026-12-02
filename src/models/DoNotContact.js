'use strict';

const mongoose = require('mongoose');

const doNotContactSchema = new mongoose.Schema(
  {
    email:    { type: String, required: true, unique: true, lowercase: true, trim: true },
    reason:   { type: String, default: 'User requested opt-out' },
    addedAt:  { type: Date, default: Date.now },
  },
  { timestamps: false }
);

module.exports = mongoose.model('DoNotContact', doNotContactSchema);
