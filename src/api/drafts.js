'use strict';

/**
 * src/api/drafts.js — AI-generated application draft endpoints.
 *
 * GET   /api/jobs/:id/drafts  — retrieve all AI-generated content for a job
 * PATCH /api/jobs/:id/drafts  — update editable draft fields
 */

const express       = require('express');
const mongoose      = require('mongoose');
const Job           = require('../models/Job');
const claudeService = require('../services/claude');
const mailerService = require('../services/mailer');

const router = express.Router();

/**
 * GET /api/jobs/:id/drafts
 */
router.get('/jobs/:id/drafts', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid job ID' });
    }

    const job = await Job.findById(id).lean();
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    return res.json({
      jobId:            job._id,
      title:            job.title,
      company:          job.company,
      location:         job.location,
      applyUrl:         job.applyUrl,
      contactEmail:     job.contactEmail,
      status:           job.status,
      tailored:         job.tailored,
      matchScore:       job.matchScore,
      reasons:          job.reasons || [],
      missingSkills:    job.missingSkills || [],
      coverNote:        job.coverNote || '',
      coldEmail:        job.coldEmail || { subject: '', body: '' },
      linkedInNote:     job.linkedInNote || '',
      linkedInFollowUp: job.linkedInFollowUp || '',
      appAnswers:       job.appAnswers || {
        whyRole: '',
        noticePeriod: '',
        salary: '',
        strengths: '',
      },
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/jobs/:id/drafts
 * Allows partial updates to coverNote, coldEmail, linkedInNote,
 * linkedInFollowUp, and appAnswers without overwriting sibling nested fields.
 */
router.patch('/jobs/:id/drafts', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid job ID' });
    }

    const body = req.body || {};
    const updates = {};

    if (typeof body.coverNote === 'string') {
      updates.coverNote = body.coverNote;
    }
    if (typeof body.linkedInNote === 'string') {
      updates.linkedInNote = body.linkedInNote;
    }
    if (typeof body.linkedInFollowUp === 'string') {
      updates.linkedInFollowUp = body.linkedInFollowUp;
    }

    if (body.coldEmail && typeof body.coldEmail === 'object') {
      if (typeof body.coldEmail.subject === 'string') {
        updates['coldEmail.subject'] = body.coldEmail.subject;
      }
      if (typeof body.coldEmail.body === 'string') {
        updates['coldEmail.body'] = body.coldEmail.body;
      }
    }

    if (body.appAnswers && typeof body.appAnswers === 'object') {
      for (const field of ['whyRole', 'noticePeriod', 'salary', 'strengths']) {
        if (typeof body.appAnswers[field] === 'string') {
          updates[`appAnswers.${field}`] = body.appAnswers[field];
        }
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'No valid draft fields provided' });
    }

    const job = await Job.findByIdAndUpdate(
      id,
      { $set: updates },
      { new: true, runValidators: true }
    ).lean();

    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    return res.json({ job });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/jobs/:id/tailor
 * Generate or refresh AI-tailored drafts for this specific job description.
 */
router.post('/jobs/:id/tailor', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid job ID' });
    }

    const job = await Job.findById(id);
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    const result = await claudeService.tailor(job);
    const updated = await Job.findByIdAndUpdate(
      id,
      {
        $set: {
          tailored:         true,
          matchScore:       result.matchScore,
          reasons:          result.reasons,
          missingSkills:    result.missingSkills,
          coverNote:        result.coverNote,
          coldEmail:        result.coldEmail,
          linkedInNote:     result.linkedInNote,
          linkedInFollowUp: result.linkedInFollowUp,
          appAnswers:       result.appAnswers,
        },
      },
      { new: true }
    ).lean();

    return res.json({ job: updated });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/jobs/:id/apply
 * Approve & Apply:
 *   - If job has contactEmail (and company not blocked): tailors if needed, then sends coldEmail via mailer.
 *   - Otherwise: returns mode='manual' so UI prompts user to apply via the portal link.
 */
router.post('/jobs/:id/apply', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid job ID' });
    }

    let job = await Job.findById(id);
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    if (job.doNotEmailCompany) {
      return res.json({
        mode:     'manual',
        sent:     false,
        dryRun:   false,
        reason:   'Company is marked Do Not Email. Please apply manually using the apply link.',
        applyUrl: job.applyUrl,
      });
    }

    if (!job.contactEmail) {
      return res.json({
        mode:     'manual',
        sent:     false,
        dryRun:   false,
        reason:   'No recruiter email listed (portal job). Please apply manually using the link and copy your tailored answers.',
        applyUrl: job.applyUrl,
      });
    }

    // Ensure coldEmail is tailored to the job description before sending
    if (!job.coldEmail?.subject || !job.coldEmail?.body) {
      const result = await claudeService.tailor(job);
      job = await Job.findByIdAndUpdate(
        id,
        {
          $set: {
            tailored:         true,
            matchScore:       result.matchScore,
            reasons:          result.reasons,
            missingSkills:    result.missingSkills,
            coverNote:        result.coverNote,
            coldEmail:        result.coldEmail,
            linkedInNote:     result.linkedInNote,
            linkedInFollowUp: result.linkedInFollowUp,
            appAnswers:       result.appAnswers,
          },
        },
        { new: true }
      );
    }

    const sendResult = await mailerService.sendColdEmail(job);
    if (!sendResult.sent && !sendResult.dryRun) {
      return res.json({
        mode:     'blocked',
        sent:     false,
        dryRun:   false,
        reason:   sendResult.reason || 'Email blocked by safety guardrails',
        applyUrl: job.applyUrl,
      });
    }

    return res.json({
      mode:   'email',
      sent:   Boolean(sendResult.sent),
      dryRun: Boolean(sendResult.dryRun),
      to:     job.contactEmail,
      reason: sendResult.dryRun
        ? 'Dry-run mode: tailored email logged (not sent). Set DRY_RUN=false in .env to send live.'
        : `Tailored cold email sent to ${job.contactEmail}!`,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
