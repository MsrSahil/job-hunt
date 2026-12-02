'use strict';

/**
 * src/api/stats.js — Dashboard summary statistics endpoint.
 *
 * GET /api/stats
 */

const express    = require('express');
const Job        = require('../models/Job');
const EmailLog   = require('../models/EmailLog');
const killSwitch = require('../services/killSwitch');
const { getStartOfDayIST } = require('../services/mailer');

const router = express.Router();

const STATUS_KEYS = ['new', 'applied', 'emailed', 'replied', 'interview', 'rejected'];

/**
 * GET /api/stats
 */
router.get('/stats', async (_req, res, next) => {
  try {
    const startOfDayIST = getStartOfDayIST();

    const [
      total,
      statusAgg,
      emailsSentToday,
      emailsSentTotal,
      repliesTotal,
      followUpsPending,
    ] = await Promise.all([
      Job.countDocuments(),
      Job.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      EmailLog.countDocuments({ status: 'sent', sentAt: { $gte: startOfDayIST } }),
      EmailLog.countDocuments({ status: 'sent' }),
      Job.countDocuments({ status: 'replied' }),
      Job.countDocuments({
        status:            'emailed',
        followUpScheduled: { $ne: null },
        followUpSent:      false,
      }),
    ]);

    const byStatus = {};
    for (const key of STATUS_KEYS) {
      byStatus[key] = 0;
    }
    for (const row of statusAgg) {
      if (row._id in byStatus) {
        byStatus[row._id] = row.count;
      }
    }

    return res.json({
      total,
      byStatus,
      emailsSentToday,
      emailsSentTotal,
      repliesTotal,
      followUpsPending,
      dryRun:     process.env.DRY_RUN !== 'false',
      killSwitch: killSwitch.status(),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
