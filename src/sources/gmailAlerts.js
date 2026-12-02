'use strict';

/**
 * gmailAlerts.js — Gmail IMAP job-alert email parser
 *
 * Reads job-alert emails that LinkedIn / Indeed / Naukri send to your inbox.
 * Does NOT log in to any of those platforms — it only reads YOUR Gmail via IMAP.
 *
 * Required env: GMAIL_USER, GMAIL_REFRESH_TOKEN, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET
 * (Gmail IMAP must be enabled in Gmail settings → Forwarding and POP/IMAP)
 *
 * Exports: fetch() → Promise<NormalisedJob[]>
 */

const Imap       = require('imap');
const { simpleParser } = require('mailparser');
const config     = require('../../config.json');
const logger     = require('../lib/logger');

const { fromAddresses, lookbackHours } = config.sources.gmailAlerts;

// ── IMAP helpers ──────────────────────────────────────────────────────────────

function createImapClient() {
  return new Imap({
    user:        process.env.GMAIL_USER,
    password:    process.env.GMAIL_APP_PASSWORD || '',  // use App Password if 2FA, or OAuth token
    host:        'imap.gmail.com',
    port:        993,
    tls:         true,
    tlsOptions:  { rejectUnauthorized: false },
    authTimeout: 10_000,
  });
}

/**
 * Fetch raw email buffers from INBOX matching criteria.
 */
function fetchRawEmails(imap, criteria) {
  return new Promise((resolve, reject) => {
    imap.search(criteria, (err, uids) => {
      if (err) return reject(err);
      if (!uids || uids.length === 0) return resolve([]);

      const buffers = [];
      const f = imap.fetch(uids, { bodies: '' });

      f.on('message', (msg) => {
        const chunks = [];
        msg.on('body', (stream) => {
          stream.on('data', (chunk) => chunks.push(chunk));
          stream.once('end', () => buffers.push(Buffer.concat(chunks)));
        });
      });
      f.once('error', reject);
      f.once('end', () => resolve(buffers));
    });
  });
}

/**
 * Open INBOX and return a list of parsed email objects.
 */
function openAndFetch(imap, criteria) {
  return new Promise((resolve, reject) => {
    imap.once('ready', () => {
      imap.openBox('INBOX', true /* readOnly */, async (err) => {
        if (err) { imap.end(); return reject(err); }
        try {
          const buffers = await fetchRawEmails(imap, criteria);
          const parsed  = await Promise.all(buffers.map((b) => simpleParser(b)));
          imap.end();
          resolve(parsed);
        } catch (e) {
          imap.end();
          reject(e);
        }
      });
    });
    imap.once('error', reject);
    imap.connect();
  });
}

// ── Job extraction ────────────────────────────────────────────────────────────

const JOB_LINK_RE = /https?:\/\/[^\s"'<>]+(?:jobs?|careers?|apply|position|vacancy)[^\s"'<>]*/gi;
const EMAIL_RE    = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z]{2,}\b/i;

/**
 * Extract individual job listings from an alert email.
 * Alert emails list multiple jobs; we do a best-effort parse.
 */
function extractJobsFromEmail(parsed) {
  const text    = parsed.text || '';
  const html    = parsed.html || '';
  const subject = parsed.subject || '';

  // Find all apply/job links
  const links = [...new Set([...(text.match(JOB_LINK_RE) || []), ...(html.match(JOB_LINK_RE) || [])])];
  if (links.length === 0) return [];

  // Try to find contact email in the body (rare in alerts, but worth checking)
  const contactEmail = (text.match(EMAIL_RE) || [])[0] || null;

  // Determine source from sender
  const from       = (parsed.from?.text || '').toLowerCase();
  const sourceName = from.includes('linkedin') ? 'gmail-alert'
                   : from.includes('indeed')   ? 'gmail-alert'
                   : 'gmail-alert';

  // Each link becomes a minimal job stub — Claude will enrich in Phase 2
  return links.map((link) => ({
    title:         extractTitleFromLink(link, subject),
    company:       extractCompanyFromLink(link) || 'Unknown',
    location:      extractLocationFromSubject(subject),
    experienceMin: 0,
    experienceMax: 0,
    postedAt:      parsed.date ? new Date(parsed.date) : new Date(),
    description:   subject,
    applyUrl:      link,
    source:        sourceName,
    contactEmail:  contactEmail,
  }));
}

function extractTitleFromLink(link, subject) {
  // LinkedIn links often have the job title in the path
  const m = link.match(/\/jobs\/view\/([^/?#]+)/);
  if (m) return decodeURIComponent(m[1].replace(/-/g, ' '));
  // Fall back to subject line
  return subject.replace(/^(Job Alert|New jobs|Jobs for you)[:\s-]*/i, '').trim() || 'Job from alert';
}

function extractCompanyFromLink(link) {
  try {
    const url      = new URL(link);
    const hostname = url.hostname.replace(/^www\./, '');
    if (hostname.includes('linkedin') || hostname.includes('indeed') || hostname.includes('naukri')) return '';
    return hostname.split('.')[0];
  } catch {
    return '';
  }
}

function extractLocationFromSubject(subject) {
  const NCR_LOCS = ['Noida', 'Gurgaon', 'Delhi', 'Ghaziabad', 'Faridabad', 'Remote'];
  for (const loc of NCR_LOCS) {
    if (subject.toLowerCase().includes(loc.toLowerCase())) return loc;
  }
  return '';
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function fetch() {
  if (!config.sources.gmailAlerts.enabled) return [];
  if (!process.env.GMAIL_USER) {
    logger.warn('gmailAlerts: GMAIL_USER not set — skipping');
    return [];
  }
  if (!process.env.GMAIL_APP_PASSWORD) {
    logger.warn('gmailAlerts: GMAIL_APP_PASSWORD not set — skipping (see README for setup)');
    return [];
  }

  const sinceDate = new Date(Date.now() - lookbackHours * 36e5);
  const sinceDDMMMYYYY = sinceDate.toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
  }).replace(/ /g, '-'); // e.g. "04-Nov-2026"

  const criteria = [
    ['FROM', fromAddresses.join(' ')],
    ['SINCE', sinceDDMMMYYYY],
  ];

  try {
    const imap   = createImapClient();
    const emails = await openAndFetch(imap, criteria);
    logger.info({ source: 'gmail-alerts', count: emails.length }, 'Gmail alert emails fetched');

    const jobs = emails.flatMap(extractJobsFromEmail);
    logger.info({ source: 'gmail-alerts', jobCount: jobs.length }, 'Jobs extracted from alert emails');
    return jobs;
  } catch (err) {
    logger.error({ err }, 'gmailAlerts: IMAP fetch failed');
    return [];
  }
}

module.exports = { fetch };
