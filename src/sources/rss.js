'use strict';

/**
 * rss.js — Public RSS feed source
 * Uses rss-parser to pull job listings from TimesJobs and similar feeds.
 *
 * Exports: fetch() → Promise<NormalisedJob[]>
 */

const RSSParser = require('rss-parser');
const config   = require('../../config.json');
const logger   = require('../lib/logger');

const parser = new RSSParser({
  timeout: 15_000,
  customFields: {
    item: ['location', 'experience', 'company', 'salary'],
  },
});

const EXP_RE = /(\d+)\s*[-–to]+\s*(\d+)\s*years?/i;

function parseExperience(text = '') {
  const m = text.match(EXP_RE);
  if (m) return { min: Number(m[1]), max: Number(m[2]) };
  const s = text.match(/(\d+)\+?\s*years?/i);
  if (s) return { min: Number(s[1]), max: Number(s[1]) };
  return { min: 0, max: 0 };
}

/**
 * Attempt to extract a contact email visible in the RSS item.
 * Only looks at publicly published content — no guessing.
 */
function extractContactEmail(text = '') {
  const match = text.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z]{2,}\b/i);
  return match ? match[0].toLowerCase() : null;
}

function normalise(item, feedName) {
  const descText = [item.contentSnippet, item.content, item['content:encoded']].filter(Boolean).join(' ');
  const expText  = [item.experience, item.title, descText].filter(Boolean).join(' ');
  const exp      = parseExperience(expText);

  return {
    title:         (item.title || '').trim(),
    company:       (item.company || item.creator || '').trim(),
    location:      (item.location || '').trim(),
    experienceMin: exp.min,
    experienceMax: exp.max,
    postedAt:      item.pubDate ? new Date(item.pubDate) : new Date(),
    description:   descText.substring(0, 3000),
    applyUrl:      item.link || item.guid || '',
    source:        'rss',
    contactEmail:  extractContactEmail(descText),
    _feedName:     feedName, // internal, stripped before save
  };
}

async function fetch() {
  if (!config.sources.rss.enabled) return [];

  const feeds  = config.sources.rss.feeds || [];
  const all    = [];

  for (const feed of feeds) {
    try {
      const parsed = await parser.parseURL(feed.url);
      const items  = parsed.items || [];
      logger.info({ source: 'rss', feed: feed.name, count: items.length }, 'RSS fetch');
      all.push(...items.map((item) => normalise(item, feed.name)));
    } catch (err) {
      logger.error({ err, feed: feed.name }, 'rss: feed fetch failed');
    }
  }

  return all;
}

module.exports = { fetch };
