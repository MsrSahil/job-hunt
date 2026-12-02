'use strict';

const mongoose = require('mongoose');

const emailLogSchema = new mongoose.Schema(
  {
    jobId:      { type: mongoose.Schema.Types.ObjectId, ref: 'Job', required: true },
    to:         { type: String, required: true, lowercase: true, trim: true },
    subject:    { type: String, required: true },
    sentAt:     { type: Date, default: Date.now },
    status:     { type: String, enum: ['sent', 'failed', 'dry-run'], required: true },
    isFollowUp: { type: Boolean, default: false },
    randomGapMinutes: { type: Number, default: 5 },
    error:      { type: String, default: null }, // populated on failure
  },
  { timestamps: true }
);

// Prevent duplicate send to same address for the same job
emailLogSchema.index({ jobId: 1, to: 1, isFollowUp: 1 }, { unique: true });

module.exports = mongoose.model('EmailLog', emailLogSchema);
