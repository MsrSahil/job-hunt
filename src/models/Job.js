'use strict';

const mongoose = require('mongoose');

const jobSchema = new mongoose.Schema(
  {
    // ── Core fields returned by every source ─────────────────────────────────
    title:         { type: String, required: true, trim: true },
    company:       { type: String, required: true, trim: true },
    location:      { type: String, default: '', trim: true },
    experienceMin: { type: Number, default: 0 },
    experienceMax: { type: Number, default: 0 },
    postedAt:      { type: Date },
    description:   { type: String, default: '' },
    applyUrl:      { type: String, required: true },
    source:        { type: String, enum: ['adzuna', 'rss', 'gmail-alert', 'remotive'], required: true },

    // Only populated when genuinely listed in the job post / careers page (never guessed)
    contactEmail:  { type: String, default: null },

    // ── Workflow status ───────────────────────────────────────────────────────
    status: {
      type: String,
      enum: ['new', 'applied', 'emailed', 'replied', 'interview', 'rejected'],
      default: 'new',
    },

    // ── AI-generated content (Phase 2) ───────────────────────────────────────
    tailored:       { type: Boolean, default: false },
    matchScore:     { type: Number, default: null },
    reasons:        [String],
    missingSkills:  [String],
    coverNote:      { type: String, default: null },
    coldEmail: {
      subject: { type: String, default: null },
      body:    { type: String, default: null },
    },
    linkedInNote:      { type: String, default: null },
    linkedInFollowUp:  { type: String, default: null },
    appAnswers: {
      whyRole:       { type: String, default: null },
      noticePeriod:  { type: String, default: null },
      salary:        { type: String, default: null },
      strengths:     { type: String, default: null },
    },

    // ── Email tracking (Phase 3) ──────────────────────────────────────────────
    emailedAt:          { type: Date, default: null },
    followUpScheduled:  { type: Date, default: null },
    followUpSent:       { type: Boolean, default: false },

    // ── User actions (Phase 4 Telegram) ──────────────────────────────────────
    skippedByUser:      { type: Boolean, default: false },
    doNotEmailCompany:  { type: Boolean, default: false },
  },
  {
    timestamps: true, // createdAt, updatedAt
  }
);

// ── Deduplication indexes ──────────────────────────────────────────────────────
// Compound index on the natural key
jobSchema.index({ company: 1, title: 1, location: 1 }, { unique: false });
// URL-based dedup — unique so the insert fails fast if same URL arrives again
jobSchema.index({ applyUrl: 1 }, { unique: true });

// ── Text search for dashboard ──────────────────────────────────────────────────
jobSchema.index({ title: 'text', company: 'text', description: 'text' });

module.exports = mongoose.model('Job', jobSchema);
