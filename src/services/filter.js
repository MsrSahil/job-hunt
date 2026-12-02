'use strict';

/**
 * filter.js
 * Applies config.json rules to a normalised Job object.
 * Returns { pass: boolean, reason: string }.
 * Pure function — no DB access, fully testable.
 */

const config = require('../../config.json');

const { filters } = config;

// ── helpers ───────────────────────────────────────────────────────────────────

function normalise(str) {
  return (str || '').toLowerCase().trim();
}

function containsAny(text, terms) {
  const t = normalise(text);
  return terms.some((term) => t.includes(normalise(term)));
}

// ── main ──────────────────────────────────────────────────────────────────────

/**
 * @param {object} job  Normalised job object (see Job model)
 * @returns {{ pass: boolean, reason: string }}
 */
function filterJob(job) {
  // 1. Recency check
  if (job.postedAt) {
    const ageHours = (Date.now() - new Date(job.postedAt).getTime()) / 36e5;
    if (ageHours > filters.maxAgeHours) {
      return { pass: false, reason: `Too old: ${Math.round(ageHours)}h (limit ${filters.maxAgeHours}h)` };
    }
  }

  // 2. Location check (title OR location field may contain location keywords)
  const locationText = `${job.location} ${job.title} ${job.description}`;
  const locationOk = containsAny(locationText, filters.locations);
  if (!locationOk) {
    return { pass: false, reason: `Location mismatch: "${job.location}"` };
  }

  // 3. Experience ceiling — only reject if explicitly set above limit
  if (job.experienceMin != null && job.experienceMin > filters.maxExperienceYears) {
    return {
      pass: false,
      reason: `Experience too high: min ${job.experienceMin}y required (limit ${filters.maxExperienceYears}y)`,
    };
  }

  // 4. Exclude senior/lead keywords in title
  if (containsAny(job.title, filters.excludeKeywords)) {
    return { pass: false, reason: `Excluded keyword in title: "${job.title}"` };
  }

  // 5. Must match at least one target keyword in title or description
  const searchText = `${job.title} ${job.description}`;
  const keywordOk = containsAny(searchText, filters.keywords);
  if (!keywordOk) {
    return { pass: false, reason: `No target keyword matched in: "${job.title}"` };
  }

  return { pass: true, reason: 'All filters passed' };
}

module.exports = { filterJob };
