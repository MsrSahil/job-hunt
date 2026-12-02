'use strict';

/**
 * claude.js — Anthropic Claude AI tailoring service
 *
 * Exports: tailor(job) → Promise<TailoredResult>
 *          parseResponse(text) → object   (exported for testing)
 *          validateSchema(obj) → object   (exported for testing)
 *
 * Safety rules (all enforced here, not just policy):
 *   - System prompt instructs Claude to use ONLY resume.json facts
 *   - JSON schema is validated before saving — invalid responses are rejected
 *   - Exponential backoff on 429 / 529 / 503 errors (max 3 retries)
 *   - resume.json is loaded once at module init; never re-read per request
 */

const Anthropic        = require('@anthropic-ai/sdk');
const { GoogleGenAI }  = require('@google/genai');
const path             = require('path');
const logger           = require('../lib/logger');

// ── Load candidate facts (once) ───────────────────────────────────────────────
const resume = require(path.join(process.cwd(), 'resume.json'));

// ── Config ────────────────────────────────────────────────────────────────────
const CLAUDE_MODEL   = process.env.CLAUDE_MODEL || 'claude-3-5-haiku-20241022';
const GEMINI_MODEL   = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const MAX_TOKENS     = 1800;
const MAX_RETRIES    = 3;
const BASE_DELAY_MS  = 2000;

// ── Provider clients (lazy) ───────────────────────────────────────────────────
let _anthropicClient = null;
function getAnthropicClient() {
  if (!_anthropicClient) {
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new Error('ANTHROPIC_API_KEY is not set in .env');
    }
    _anthropicClient = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  }
  return _anthropicClient;
}

let _geminiClient = null;
function getGeminiClient() {
  if (!_geminiClient) {
    if (!process.env.GEMINI_API_KEY) {
      throw new Error('GEMINI_API_KEY is not set in .env');
    }
    _geminiClient = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }
  return _geminiClient;
}

/**
 * Determine which AI provider to use based on env configuration.
 * Prefers explicit AI_PROVIDER, otherwise auto-detects GEMINI_API_KEY then ANTHROPIC_API_KEY.
 */
function getProvider() {
  const explicit = (process.env.AI_PROVIDER || '').toLowerCase().trim();
  if (explicit === 'gemini' || explicit === 'anthropic') {
    return explicit;
  }
  if (process.env.GEMINI_API_KEY) return 'gemini';
  if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
  return null;
}

// ── System prompt (built once) ────────────────────────────────────────────────
const SYSTEM_PROMPT = `\
You are a precise job-application assistant for the specific candidate described below.

═══ STRICT RULE ═══════════════════════════════════════════════════════════════
Use ONLY facts that appear in the CANDIDATE PROFILE.
NEVER invent, infer, embellish, or extrapolate any experience, employer,
project, skill, number, date, or achievement.
If the resume lacks a required fact, acknowledge the gap honestly — do NOT fabricate it.
══════════════════════════════════════════════════════════════════════════════

CANDIDATE PROFILE (source of truth):
${JSON.stringify(resume, null, 2)}

OUTPUT FORMAT:
Return a single valid JSON object — no markdown fences, no preamble, no explanation.
Every field in the schema below is required.

{
  "matchScore": <integer 0–100>,
  "reasons": ["<concrete reason this role fits the candidate>", ...],
  "missingSkills": ["<skill in the JD but absent from candidate profile>", ...],
  "coverNote": "<4–5 sentences; warm, specific, zero waffle. Reference the company and role name.>",
  "coldEmail": {
    "subject": "<concise subject line, ≤10 words>",
    "body": "<≤120 words; plain personal tone; mention exactly one of the candidate's projects by name; end with a soft CTA>"
  },
  "linkedInNote": "<connection request note, ≤280 characters, do NOT start with 'Hi I saw your post'>",
  "linkedInFollowUp": "<follow-up message to send 3 days after connection is accepted, ≤120 words>",
  "appAnswers": {
    "whyRole": "<2–3 sentence answer to 'Why do you want this role?'>",
    "noticePeriod": "${resume.noticePeriod || 'Immediately available'}",
    "salary": "${resume.expectedSalary || 'Open to discussion based on role and company'}",
    "strengths": "<2–3 of the candidate's strengths most relevant to THIS specific role>"
  }
}

matchScore rubric:
90–100 → near-perfect skill and experience match
75–89  → strong match, minor or easily-bridged gaps
60–74  → reasonable fit, some learning required
40–59  → weak match, significant skill gaps
0–39   → poor match`;

// ── Helpers ───────────────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Retry with exponential backoff + jitter on rate-limit / overload errors.
 */
async function withRetry(fn) {
  let lastErr;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const status = err.status || err.statusCode;
      const isRetryable = [429, 503, 529].includes(status);
      if (!isRetryable || attempt === MAX_RETRIES) throw err;

      const jitter    = Math.random() * 1000;
      const delay     = Math.min(BASE_DELAY_MS * Math.pow(2, attempt) + jitter, 30_000);
      logger.warn(
        { attempt, delayMs: Math.round(delay), status, msg: err.message },
        'ai: rate-limited — backing off'
      );
      await sleep(delay);
    }
  }
  throw lastErr;
}

/**
 * Strip accidental markdown fences and parse JSON.
 * Exported for unit testing.
 */
function parseResponse(text) {
  const cleaned = text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error(`Claude returned invalid JSON:\n${cleaned.substring(0, 300)}`);
  }
}

/**
 * Validate the parsed Claude response conforms to the required schema.
 * Exported for unit testing.
 */
function validateSchema(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('Response is not an object');

  const topLevel = ['matchScore', 'reasons', 'missingSkills', 'coverNote', 'coldEmail', 'linkedInNote', 'linkedInFollowUp', 'appAnswers'];
  for (const key of topLevel) {
    if (obj[key] === undefined || obj[key] === null) {
      throw new Error(`Missing required field: "${key}"`);
    }
  }

  if (typeof obj.matchScore !== 'number' || obj.matchScore < 0 || obj.matchScore > 100) {
    throw new Error(`matchScore must be an integer 0–100, got: ${obj.matchScore}`);
  }
  if (!Array.isArray(obj.reasons))       throw new Error('"reasons" must be an array');
  if (!Array.isArray(obj.missingSkills)) throw new Error('"missingSkills" must be an array');
  if (typeof obj.coldEmail !== 'object' || !obj.coldEmail.subject || !obj.coldEmail.body) {
    throw new Error('"coldEmail" must have subject and body');
  }

  const answerKeys = ['whyRole', 'noticePeriod', 'salary', 'strengths'];
  for (const k of answerKeys) {
    if (!obj.appAnswers?.[k]) throw new Error(`appAnswers missing required key: "${k}"`);
  }

  // Enforce hard limits (truncate rather than throw — be forgiving of off-by-one)
  if (obj.linkedInNote && obj.linkedInNote.length > 300) {
    obj.linkedInNote = obj.linkedInNote.substring(0, 280);
  }

  return obj;
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * Tailor a job posting for the candidate.
 *
 * @param {object} job  Mongoose Job document or plain object
 * @returns {Promise<TailoredResult>}
 */
async function tailor(job) {
  const userPrompt = `JOB POSTING TO ANALYSE:
Title:               ${job.title}
Company:             ${job.company}
Location:            ${job.location || 'Not specified'}
Experience Required: ${job.experienceMin ?? 0}–${job.experienceMax ?? 0} years
Apply URL:           ${job.applyUrl}

--- Description (first 2000 chars) ---
${(job.description || 'No description provided.').substring(0, 2000)}

Analyse this role against the candidate profile and return the JSON schema exactly.`;

  const provider = getProvider();
  if (!provider) {
    throw new Error('Neither GEMINI_API_KEY nor ANTHROPIC_API_KEY is set in .env');
  }

  let rawText = '';
  let modelUsed = '';

  if (provider === 'gemini') {
    modelUsed = process.env.GEMINI_MODEL || GEMINI_MODEL;
    logger.debug({ provider, model: modelUsed, jobId: job._id, title: job.title }, 'ai: calling Gemini API');

    const interaction = await withRetry(() =>
      getGeminiClient().interactions.create({
        model:              modelUsed,
        system_instruction: SYSTEM_PROMPT,
        input:              userPrompt,
        store:              false,
      })
    );
    rawText = interaction.output_text || '';
  } else {
    modelUsed = process.env.CLAUDE_MODEL || CLAUDE_MODEL;
    logger.debug({ provider, model: modelUsed, jobId: job._id, title: job.title }, 'ai: calling Anthropic API');

    const response = await withRetry(() =>
      getAnthropicClient().messages.create({
        model:      modelUsed,
        max_tokens: MAX_TOKENS,
        system:     SYSTEM_PROMPT,
        messages:   [{ role: 'user', content: userPrompt }],
      })
    );
    rawText = response.content?.[0]?.text || '';
  }

  const parsed  = parseResponse(rawText);
  const valid   = validateSchema(parsed);

  logger.info(
    { jobId: job._id, title: job.title, score: valid.matchScore, provider, model: modelUsed },
    'ai: tailoring complete'
  );

  return valid;
}

module.exports = { tailor, parseResponse, validateSchema, getProvider };
