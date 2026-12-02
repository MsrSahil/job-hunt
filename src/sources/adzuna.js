'use strict';

/**
 * adzuna.js — Adzuna India Jobs API source
 * Docs: https://developer.adzuna.com/docs/search
 *
 * Exports: fetch() → Promise<NormalisedJob[]>
 */

const axios = require('axios');
const config = require('../../config.json');
const logger = require('../lib/logger');

const BASE = 'https://api.adzuna.com/v1/api/jobs';
const { country, resultsPerPage, searchTerms, whereLocations } = config.sources.adzuna;
const MAX_DAYS_OLD = Math.max(1, Math.ceil((config.filters.maxAgeHours || 72) / 24));

/**
 * Parse experience years from an Adzuna job description / category.
 * Returns { min, max } in years or { min: 0, max: 0 } if not found.
 */
function parseExperience(description = '') {
  const match = description.match(/(\d+)\s*[-–to]+\s*(\d+)\s*years?/i);
  if (match) return { min: Number(match[1]), max: Number(match[2]) };
  const single = description.match(/(\d+)\+?\s*years?\s*(of\s*)?(experience)?/i);
  if (single) return { min: Number(single[1]), max: Number(single[1]) };
  return { min: 0, max: 0 };
}

/**
 * Fetch a single search term, one page.
 * @param {string} term
 * @param {number} page
 */
async function fetchPage(term, where = 'India', page = 1) {
  const url = `${BASE}/${country}/search/${page}`;
  const params = {
    app_id:           process.env.ADZUNA_APP_ID,
    app_key:          process.env.ADZUNA_APP_KEY,
    results_per_page: resultsPerPage,
    what:             term,
    where,
    max_days_old:     MAX_DAYS_OLD,
    sort_by:          'date',
  };

  const { data } = await axios.get(url, { params, timeout: 15_000 });
  return data.results || [];
}

/**
 * Normalise a raw Adzuna result into the shared Job schema shape.
 */
function normalise(raw) {
  const exp = parseExperience(raw.description);
  return {
    title:         (raw.title || '').trim(),
    company:       (raw.company?.display_name || '').trim(),
    location:      (raw.location?.display_name || '').trim(),
    experienceMin: exp.min,
    experienceMax: exp.max,
    postedAt:      raw.created ? new Date(raw.created) : new Date(),
    description:   (raw.description || '').substring(0, 3000),
    applyUrl:      raw.redirect_url || raw.adref || '',
    source:        'adzuna',
    contactEmail:  null, // Adzuna never exposes recruiter emails
  };
}

/**
 * Main entry — called by sources/index.js
 * @returns {Promise<object[]>} Array of normalised job objects
 */
async function fetch() {
  if (!process.env.ADZUNA_APP_ID || !process.env.ADZUNA_APP_KEY) {
    logger.warn('adzuna: ADZUNA_APP_ID or ADZUNA_APP_KEY not set — skipping');
    return [];
  }

  const all = [];
  const locations = whereLocations && whereLocations.length > 0 ? whereLocations : ['India'];

  for (const where of locations) {
    for (const term of searchTerms) {
      try {
        const results = await fetchPage(term, where);
        logger.info({ source: 'adzuna', where, term, count: results.length }, 'Adzuna fetch');
        all.push(...results.map(normalise));
      } catch (err) {
        logger.error({ err, where, term }, 'adzuna: fetch failed for term');
      }
    }
  }

  return all;
}

module.exports = { fetch };
