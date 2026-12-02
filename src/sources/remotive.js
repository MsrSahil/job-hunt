'use strict';

/**
 * remotive.js — Remotive public remote software jobs API
 * Docs: https://remotive.com/api/remote-jobs
 *
 * Exports: fetch() → Promise<NormalisedJob[]>
 */

const axios  = require('axios');
const config = require('../../config.json');
const logger = require('../lib/logger');

const REMOTIVE_URL = 'https://remotive.com/api/remote-jobs';

function stripHtml(html = '') {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalise(raw) {
  const location = raw.candidate_required_location
    ? `Remote (${raw.candidate_required_location})`
    : 'Remote';

  return {
    title:         (raw.title || '').trim(),
    company:       (raw.company_name || '').trim(),
    location,
    experienceMin: 0,
    experienceMax: 0,
    postedAt:      raw.publication_date ? new Date(raw.publication_date) : new Date(),
    description:   stripHtml(raw.description || '').substring(0, 3000),
    applyUrl:      raw.url || '',
    source:        'remotive',
    contactEmail:  null,
  };
}

async function fetch() {
  const cfg = config.sources.remotive;
  if (!cfg || !cfg.enabled) return [];

  try {
    const { data } = await axios.get(REMOTIVE_URL, {
      params: {
        category: cfg.category || 'software-dev',
        limit:    cfg.limit || 50,
      },
      timeout: 15_000,
    });

    const jobs = data?.jobs || [];
    logger.info({ source: 'remotive', count: jobs.length }, 'Remotive fetch');
    return jobs.map(normalise);
  } catch (err) {
    logger.error({ err }, 'remotive: fetch failed');
    return [];
  }
}

module.exports = { fetch };
