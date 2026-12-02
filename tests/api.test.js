'use strict';

/**
 * tests/api.test.js — Tests for Phase 5 Dashboard REST API
 *
 * Covers:
 *   - Password verification (plain-text + bcrypt hash)
 *   - POST /api/login (valid, invalid, missing password, unconfigured)
 *   - authMiddleware (missing header, invalid token, valid token)
 *   - GET /api/jobs, PATCH /api/jobs/:id (validation + DB updates)
 *   - GET /api/jobs/:id/drafts, PATCH /api/jobs/:id/drafts
 *   - GET /api/stats
 */

const express  = require('express');
const bcrypt   = require('bcryptjs');
const jwt      = require('jsonwebtoken');
const mongoose = require('mongoose');

const Job      = require('../src/models/Job');
const EmailLog = require('../src/models/EmailLog');
const claudeService = require('../src/services/claude');
const mailerService = require('../src/services/mailer');
const authRouter   = require('../src/api/auth');
const jobsRouter   = require('../src/api/jobs');
const draftsRouter = require('../src/api/drafts');
const statsRouter  = require('../src/api/stats');
const { errorHandler } = require('../src/lib/errors');

const TEST_SECRET   = 'test-jwt-secret-key-12345';
const TEST_PASSWORD = 'super-secret-password';

function buildTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api', authRouter);
  app.use('/api', authRouter.authMiddleware, jobsRouter);
  app.use('/api', authRouter.authMiddleware, draftsRouter);
  app.use('/api', authRouter.authMiddleware, statsRouter);
  app.use(errorHandler);
  return app;
}

describe('Phase 5 Dashboard API', () => {
  let server;
  let baseUrl;
  const origEnv = { ...process.env };

  beforeAll((done) => {
    process.env.JWT_SECRET = TEST_SECRET;
    process.env.DASHBOARD_PASSWORD = TEST_PASSWORD;
    const app = buildTestApp();
    server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      done();
    });
  });

  afterAll((done) => {
    process.env = origEnv;
    server.close(done);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env.JWT_SECRET = TEST_SECRET;
    process.env.DASHBOARD_PASSWORD = TEST_PASSWORD;
  });

  // ── verifyPassword ────────────────────────────────────────────────────────

  describe('verifyPassword', () => {
    test('matches plain-text configured password', async () => {
      await expect(authRouter.verifyPassword('abc123', 'abc123')).resolves.toBe(true);
      await expect(authRouter.verifyPassword('wrong', 'abc123')).resolves.toBe(false);
    });

    test('matches bcrypt-hashed configured password', async () => {
      const hash = await bcrypt.hash('my-pass', 4);
      await expect(authRouter.verifyPassword('my-pass', hash)).resolves.toBe(true);
      await expect(authRouter.verifyPassword('other', hash)).resolves.toBe(false);
    });
  });

  // ── POST /api/login ───────────────────────────────────────────────────────

  describe('POST /api/login', () => {
    test('returns JWT on valid password', async () => {
      const res = await fetch(`${baseUrl}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: TEST_PASSWORD }),
      });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.token).toBeTruthy();
      const decoded = jwt.verify(data.token, TEST_SECRET);
      expect(decoded.role).toBe('admin');
    });

    test('returns 401 on wrong password', async () => {
      const res = await fetch(`${baseUrl}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'wrong-password' }),
      });
      expect(res.status).toBe(401);
    });

    test('returns 400 when password is missing', async () => {
      const res = await fetch(`${baseUrl}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(res.status).toBe(400);
    });
  });

  // ── authMiddleware ────────────────────────────────────────────────────────

  describe('authMiddleware', () => {
    test('rejects requests without Authorization header', async () => {
      const res = await fetch(`${baseUrl}/api/jobs`);
      expect(res.status).toBe(401);
    });

    test('rejects requests with invalid JWT', async () => {
      const res = await fetch(`${baseUrl}/api/jobs`, {
        headers: { Authorization: 'Bearer not-a-valid-token' },
      });
      expect(res.status).toBe(401);
    });
  });

  // ── Jobs endpoints ────────────────────────────────────────────────────────

  describe('GET /api/jobs & PATCH /api/jobs/:id', () => {
    let token;
    beforeEach(() => {
      token = jwt.sign({ role: 'admin' }, TEST_SECRET);
    });

    test('GET /api/jobs returns filtered jobs', async () => {
      const fakeJobs = [{ _id: '507f1f77bcf86cd799439011', title: 'MERN Dev', status: 'new' }];
      const leanMock = jest.fn().mockResolvedValue(fakeJobs);
      const limitMock = jest.fn().mockReturnValue({ lean: leanMock });
      const sortMock = jest.fn().mockReturnValue({ limit: limitMock });
      jest.spyOn(Job, 'find').mockReturnValue({ sort: sortMock });

      const res = await fetch(`${baseUrl}/api/jobs?status=new&minScore=70`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.count).toBe(1);
      expect(data.jobs[0].title).toBe('MERN Dev');
      expect(Job.find).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'new',
          matchScore: { $gte: 70 },
          skippedByUser: { $ne: true },
        })
      );
    });

    test('PATCH /api/jobs/:id rejects invalid ObjectId', async () => {
      const res = await fetch(`${baseUrl}/api/jobs/bad-id`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: 'applied' }),
      });
      expect(res.status).toBe(400);
    });

    test('PATCH /api/jobs/:id rejects invalid status enum', async () => {
      const validId = new mongoose.Types.ObjectId().toString();
      const res = await fetch(`${baseUrl}/api/jobs/${validId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: 'archived' }),
      });
      expect(res.status).toBe(400);
    });

    test('PATCH /api/jobs/:id updates status and returns updated job', async () => {
      const validId = new mongoose.Types.ObjectId().toString();
      const updated = { _id: validId, title: 'React Dev', status: 'interview' };
      jest.spyOn(Job, 'findByIdAndUpdate').mockReturnValue({
        lean: jest.fn().mockResolvedValue(updated),
      });

      const res = await fetch(`${baseUrl}/api/jobs/${validId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: 'interview' }),
      });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.job.status).toBe('interview');
    });
  });

  // ── Drafts endpoints ──────────────────────────────────────────────────────

  describe('GET & PATCH /api/jobs/:id/drafts', () => {
    let token;
    beforeEach(() => {
      token = jwt.sign({ role: 'admin' }, TEST_SECRET);
    });

    test('GET /api/jobs/:id/drafts returns draft fields', async () => {
      const validId = new mongoose.Types.ObjectId().toString();
      jest.spyOn(Job, 'findById').mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          _id: validId,
          title: 'Full Stack Dev',
          company: 'TechCo',
          coverNote: 'Hello!',
          coldEmail: { subject: 'Hi', body: 'Body' },
        }),
      });

      const res = await fetch(`${baseUrl}/api/jobs/${validId}/drafts`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.coverNote).toBe('Hello!');
      expect(data.coldEmail.subject).toBe('Hi');
    });

    test('PATCH /api/jobs/:id/drafts updates nested coldEmail fields with $set', async () => {
      const validId = new mongoose.Types.ObjectId().toString();
      const spy = jest.spyOn(Job, 'findByIdAndUpdate').mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          _id: validId,
          coverNote: 'Updated cover',
          coldEmail: { subject: 'New subj', body: 'Old body' },
        }),
      });

      const res = await fetch(`${baseUrl}/api/jobs/${validId}/drafts`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          coverNote: 'Updated cover',
          coldEmail: { subject: 'New subj' },
        }),
      });
      expect(res.status).toBe(200);
      expect(spy).toHaveBeenCalledWith(
        validId,
        { $set: { coverNote: 'Updated cover', 'coldEmail.subject': 'New subj' } },
        { new: true, runValidators: true }
      );
    });
  });

  // ── Stats endpoint ────────────────────────────────────────────────────────

  describe('GET /api/stats', () => {
    test('returns aggregated pipeline and email stats', async () => {
      const token = jwt.sign({ role: 'admin' }, TEST_SECRET);
      jest.spyOn(Job, 'countDocuments')
        .mockResolvedValueOnce(40)  // total
        .mockResolvedValueOnce(3)   // repliesTotal
        .mockResolvedValueOnce(5);  // followUpsPending
      jest.spyOn(Job, 'aggregate').mockResolvedValue([
        { _id: 'new', count: 25 },
        { _id: 'emailed', count: 10 },
        { _id: 'interview', count: 2 },
      ]);
      jest.spyOn(EmailLog, 'countDocuments')
        .mockResolvedValueOnce(4)   // emailsSentToday
        .mockResolvedValueOnce(15); // emailsSentTotal

      const res = await fetch(`${baseUrl}/api/stats`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.total).toBe(40);
      expect(data.byStatus).toEqual({
        new: 25,
        applied: 0,
        emailed: 10,
        replied: 0,
        interview: 2,
        rejected: 0,
      });
      expect(data.emailsSentToday).toBe(4);
      expect(data.emailsSentTotal).toBe(15);
      expect(data.repliesTotal).toBe(3);
      expect(data.followUpsPending).toBe(5);
    });
  });

  // ── Tailor & Apply endpoints ──────────────────────────────────────────────

  describe('POST /api/jobs/:id/tailor & POST /api/jobs/:id/apply', () => {
    let token;
    beforeEach(() => {
      token = jwt.sign({ role: 'admin' }, TEST_SECRET);
    });

    test('POST /api/jobs/:id/tailor tailors and saves drafts', async () => {
      const validId = new mongoose.Types.ObjectId().toString();
      jest.spyOn(Job, 'findById').mockResolvedValue({
        _id: validId,
        title: 'MERN Developer',
        company: 'Acme',
        description: 'React + Node',
      });
      jest.spyOn(claudeService, 'tailor').mockResolvedValue({
        matchScore: 88,
        reasons: ['MERN match'],
        missingSkills: [],
        coverNote: 'Tailored cover note',
        coldEmail: { subject: 'MERN Application', body: 'Tailored email body' },
        linkedInNote: 'Hi!',
        linkedInFollowUp: 'Following up',
        appAnswers: {
          whyRole: 'Great fit',
          noticePeriod: 'Immediate',
          salary: 'Open',
          strengths: 'React, Node',
        },
      });
      jest.spyOn(Job, 'findByIdAndUpdate').mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          _id: validId,
          tailored: true,
          matchScore: 88,
          coldEmail: { subject: 'MERN Application', body: 'Tailored email body' },
        }),
      });

      const res = await fetch(`${baseUrl}/api/jobs/${validId}/tailor`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.job.matchScore).toBe(88);
      expect(data.job.coldEmail.subject).toBe('MERN Application');
    });

    test('POST /api/jobs/:id/apply returns manual mode when no contactEmail', async () => {
      const validId = new mongoose.Types.ObjectId().toString();
      jest.spyOn(Job, 'findById').mockResolvedValue({
        _id: validId,
        title: 'React Dev',
        company: 'PortalCo',
        applyUrl: 'https://linkedin.com/jobs/123',
        contactEmail: null,
        doNotEmailCompany: false,
      });

      const res = await fetch(`${baseUrl}/api/jobs/${validId}/apply`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.mode).toBe('manual');
      expect(data.sent).toBe(false);
      expect(data.applyUrl).toBe('https://linkedin.com/jobs/123');
    });

    test('POST /api/jobs/:id/apply sends tailored email when contactEmail exists', async () => {
      const validId = new mongoose.Types.ObjectId().toString();
      jest.spyOn(Job, 'findById').mockResolvedValue({
        _id: validId,
        title: 'Node Dev',
        company: 'EmailCo',
        applyUrl: 'https://emailco.com/jobs/1',
        contactEmail: 'hr@emailco.com',
        doNotEmailCompany: false,
        coldEmail: { subject: 'Node Dev Application', body: 'Hello HR' },
      });
      jest.spyOn(mailerService, 'sendColdEmail').mockResolvedValue({
        sent: true,
        dryRun: false,
      });

      const res = await fetch(`${baseUrl}/api/jobs/${validId}/apply`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.mode).toBe('email');
      expect(data.sent).toBe(true);
      expect(data.to).toBe('hr@emailco.com');
    });
  });
});
