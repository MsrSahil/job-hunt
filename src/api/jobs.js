'use strict';

/**
 * src/api/jobs.js — Job listing & status update endpoints.
 *
 * GET   /api/jobs      — filterable by status, minScore, search, includeSkipped
 * PATCH /api/jobs/:id  — update status, skippedByUser, doNotEmailCompany
 */

const express  = require('express');
const mongoose = require('mongoose');
const Job      = require('../models/Job');

const router = express.Router();

const VALID_STATUSES = ['new', 'applied', 'emailed', 'replied', 'interview', 'rejected'];

/**
 * Escape special regex characters in user search input.
 */
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * GET /api/jobs
 */
router.get('/jobs', async (req, res, next) => {
  try {
    const { status, minScore, search, includeSkipped, limit } = req.query;
    const query = {};

    if (status && VALID_STATUSES.includes(status)) {
      query.status = status;
    }

    if (minScore !== undefined && minScore !== '') {
      const parsed = Number(minScore);
      if (!Number.isNaN(parsed)) {
        query.matchScore = { $gte: parsed };
      }
    }

    if (includeSkipped !== 'true') {
      query.skippedByUser = { $ne: true };
    }

    if (search && typeof search === 'string' && search.trim()) {
      const regex = new RegExp(escapeRegex(search.trim()), 'i');
      query.$or = [
        { title: regex },
        { company: regex },
        { location: regex },
      ];
    }

    const maxResults = Math.min(Math.max(Number(limit) || 200, 1), 500);

    const jobs = await Job.find(query)
      .sort({ matchScore: -1, createdAt: -1 })
      .limit(maxResults)
      .lean();

    return res.json({ jobs, count: jobs.length });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/jobs/:id
 */
router.patch('/jobs/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid job ID' });
    }

    const { status, skippedByUser, doNotEmailCompany } = req.body || {};
    const updates = {};

    if (status !== undefined) {
      if (!VALID_STATUSES.includes(status)) {
        return res.status(400).json({
          error: `Invalid status. Must be one of: ${VALID_STATUSES.join(', ')}`,
        });
      }
      updates.status = status;
    }

    if (skippedByUser !== undefined) {
      if (typeof skippedByUser !== 'boolean') {
        return res.status(400).json({ error: 'skippedByUser must be a boolean' });
      }
      updates.skippedByUser = skippedByUser;
    }

    if (doNotEmailCompany !== undefined) {
      if (typeof doNotEmailCompany !== 'boolean') {
        return res.status(400).json({ error: 'doNotEmailCompany must be a boolean' });
      }
      updates.doNotEmailCompany = doNotEmailCompany;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'No valid update fields provided' });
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

module.exports = router;
module.exports.VALID_STATUSES = VALID_STATUSES;
