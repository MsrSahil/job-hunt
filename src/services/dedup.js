'use strict';

/**
 * dedup.js
 * Two-layer deduplication:
 *   1. URL-level  — applyUrl must be unique (enforced by MongoDB unique index too)
 *   2. Natural-key — normalised (company + title + location) compound match
 *
 * Returns the existing Job document if a duplicate is found, null otherwise.
 */

const Job = require('../models/Job');

function normalise(str) {
  return (str || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Check whether a job already exists in the DB.
 * @param {object} job  Plain job object (not yet a Mongoose doc)
 * @returns {Promise<object|null>} Existing doc or null
 */
async function findDuplicate(job) {
  // Layer 1 — exact URL match
  if (job.applyUrl) {
    const byUrl = await Job.findOne({ applyUrl: job.applyUrl }).lean();
    if (byUrl) return byUrl;
  }

  // Layer 2 — natural key match
  const existing = await Job.findOne({
    company: { $regex: new RegExp(`^${escapeRegex(normalise(job.company))}$`, 'i') },
    title:   { $regex: new RegExp(`^${escapeRegex(normalise(job.title))}$`, 'i') },
    ...(job.location
      ? { location: { $regex: new RegExp(escapeRegex(normalise(job.location)), 'i') } }
      : {}),
  }).lean();

  return existing || null;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = { findDuplicate, normalise };
