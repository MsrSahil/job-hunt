import { useEffect, useState } from 'react';
import { X, Copy, Check, ExternalLink, Save, Ban, SkipForward, Sparkles, Send } from 'lucide-react';
import { useJobDrafts, useUpdateDrafts, useUpdateJob, useTailorJob, useApplyJob } from '../hooks/useJobs';

const STATUSES = ['new', 'applied', 'emailed', 'replied', 'interview', 'rejected'];

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
    >
      {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

export default function DraftPanel({ job, onClose }) {
  const { data: drafts, isLoading } = useJobDrafts(job?._id);
  const updateDrafts = useUpdateDrafts();
  const updateJob = useUpdateJob();
  const tailorJob = useTailorJob();
  const applyJob = useApplyJob();

  const [form, setForm] = useState({
    coverNote: '',
    coldEmailSubject: '',
    coldEmailBody: '',
    linkedInNote: '',
    linkedInFollowUp: '',
    whyRole: '',
    noticePeriod: '',
    salary: '',
    strengths: '',
  });
  const [savedMsg, setSavedMsg] = useState('');
  const [actionFeedback, setActionFeedback] = useState(null);

  useEffect(() => {
    setActionFeedback(null);
  }, [job?._id]);

  useEffect(() => {
    if (!drafts) return;
    setForm({
      coverNote: drafts.coverNote || '',
      coldEmailSubject: drafts.coldEmail?.subject || '',
      coldEmailBody: drafts.coldEmail?.body || '',
      linkedInNote: drafts.linkedInNote || '',
      linkedInFollowUp: drafts.linkedInFollowUp || '',
      whyRole: drafts.appAnswers?.whyRole || '',
      noticePeriod: drafts.appAnswers?.noticePeriod || '',
      salary: drafts.appAnswers?.salary || '',
      strengths: drafts.appAnswers?.strengths || '',
    });
  }, [drafts]);

  if (!job) return null;

  async function handleSave(e) {
    e.preventDefault();
    setSavedMsg('');
    await updateDrafts.mutateAsync({
      id: job._id,
      drafts: buildDraftPayload(),
    });
    setSavedMsg('Saved!');
    setTimeout(() => setSavedMsg(''), 2000);
  }

  function buildDraftPayload() {
    return {
      coverNote: form.coverNote,
      coldEmail: {
        subject: form.coldEmailSubject,
        body: form.coldEmailBody,
      },
      linkedInNote: form.linkedInNote,
      linkedInFollowUp: form.linkedInFollowUp,
      appAnswers: {
        whyRole: form.whyRole,
        noticePeriod: form.noticePeriod,
        salary: form.salary,
        strengths: form.strengths,
      },
    };
  }

  async function handleTailor() {
    setActionFeedback(null);
    try {
      await tailorJob.mutateAsync(job._id);
      setActionFeedback({
        type: 'success',
        text: 'Tailored drafts generated from job description!',
      });
    } catch (err) {
      setActionFeedback({
        type: 'error',
        text: err.message || 'Failed to tailor drafts',
      });
    }
  }

  async function handleApproveAndApply() {
    setActionFeedback(null);
    try {
      // Save any edits made in the panel first
      await updateDrafts.mutateAsync({
        id: job._id,
        drafts: buildDraftPayload(),
      });
      const res = await applyJob.mutateAsync(job._id);
      if (res.mode === 'email') {
        setActionFeedback({
          type: 'success',
          text: res.reason,
        });
      } else {
        setActionFeedback({
          type: 'warning',
          text: res.reason,
          applyUrl: res.applyUrl,
        });
      }
    } catch (err) {
      setActionFeedback({
        type: 'error',
        text: err.message || 'Apply failed',
      });
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-2xl bg-slate-950 border-l border-slate-800 h-full overflow-y-auto p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4 mb-5">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-semibold text-white">{job.title}</h2>
              {job.matchScore != null && (
                <span className="rounded-md bg-indigo-500/20 border border-indigo-500/30 px-2 py-0.5 text-xs font-semibold text-indigo-300">
                  {job.matchScore}% match
                </span>
              )}
            </div>
            <p className="text-sm text-slate-400 mt-0.5">
              {job.company} • {job.location || 'Unspecified'}
            </p>
            {job.contactEmail && (
              <p className="text-xs text-sky-400 mt-1">Contact: {job.contactEmail}</p>
            )}
          </div>

          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Quick actions */}
        <div className="flex flex-wrap items-center gap-2 mb-5">
          <select
            value={drafts?.status || job.status}
            onChange={(e) => updateJob.mutate({ id: job._id, updates: { status: e.target.value } })}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                Status: {s}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleTailor}
            disabled={tailorJob.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-300 hover:bg-indigo-500/25 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {tailorJob.isPending ? 'Tailoring…' : drafts?.tailored ? 'Re-tailor with AI' : 'Tailor with AI'}
          </button>

          <button
            type="button"
            onClick={handleApproveAndApply}
            disabled={applyJob.isPending || tailorJob.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {applyJob.isPending ? 'Applying…' : 'Approve & Apply'}
          </button>

          {job.applyUrl && (
            <a
              href={job.applyUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
            >
              Apply Link <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}

          <button
            type="button"
            onClick={() => {
              updateJob.mutate({ id: job._id, updates: { skippedByUser: true } });
              onClose();
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            <SkipForward className="h-3.5 w-3.5" /> Skip
          </button>

          <button
            type="button"
            onClick={() =>
              updateJob.mutate({
                id: job._id,
                updates: { doNotEmailCompany: !job.doNotEmailCompany },
              })
            }
            className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs ${
              job.doNotEmailCompany
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Ban className="h-3.5 w-3.5" />
            {job.doNotEmailCompany ? 'Company Blocked' : "Don't Email Co."}
          </button>
        </div>

        {/* Action feedback banner */}
        {actionFeedback && (
          <div
            className={`mb-5 rounded-xl border p-3.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
              actionFeedback.type === 'success'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                : actionFeedback.type === 'warning'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
            }`}
          >
            <span>{actionFeedback.text}</span>
            {actionFeedback.applyUrl && (
              <a
                href={actionFeedback.applyUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 border border-amber-400/40 px-2.5 py-1 font-medium text-amber-100 hover:bg-amber-500/30"
              >
                Open Portal <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        )}

        {/* AI Reasons & Missing Skills */}
        {drafts && (drafts.reasons?.length > 0 || drafts.missingSkills?.length > 0) && (
          <div className="mb-5 rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-2 text-xs">
            {drafts.reasons?.length > 0 && (
              <div>
                <span className="font-semibold text-emerald-400">Why it matches: </span>
                <span className="text-slate-300">{drafts.reasons.join(' • ')}</span>
              </div>
            )}
            {drafts.missingSkills?.length > 0 && (
              <div>
                <span className="font-semibold text-amber-400">Gaps: </span>
                <span className="text-slate-300">{drafts.missingSkills.join(', ')}</span>
              </div>
            )}
          </div>
        )}

        {isLoading ? (
          <div className="py-12 text-center text-sm text-slate-400">Loading drafts…</div>
        ) : (
          <form onSubmit={handleSave} className="space-y-5">
            {/* Cover Note */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Cover Note
                </label>
                <CopyButton text={form.coverNote} />
              </div>
              <textarea
                rows={4}
                value={form.coverNote}
                onChange={(e) => setForm({ ...form, coverNote: e.target.value })}
                className="w-full rounded-lg border border-slate-800 bg-slate-900 p-3 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {/* Cold Email */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Cold Email
                </label>
                <CopyButton text={`Subject: ${form.coldEmailSubject}\n\n${form.coldEmailBody}`} />
              </div>
              <input
                type="text"
                placeholder="Subject"
                value={form.coldEmailSubject}
                onChange={(e) => setForm({ ...form, coldEmailSubject: e.target.value })}
                className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
              <textarea
                rows={5}
                placeholder="Email body"
                value={form.coldEmailBody}
                onChange={(e) => setForm({ ...form, coldEmailBody: e.target.value })}
                className="w-full rounded-lg border border-slate-800 bg-slate-900 p-3 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {/* LinkedIn Note */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  LinkedIn Connection Note ({form.linkedInNote.length}/280)
                </label>
                <CopyButton text={form.linkedInNote} />
              </div>
              <textarea
                rows={2}
                value={form.linkedInNote}
                onChange={(e) => setForm({ ...form, linkedInNote: e.target.value })}
                className="w-full rounded-lg border border-slate-800 bg-slate-900 p-3 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {/* LinkedIn Follow-Up */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  LinkedIn Follow-Up
                </label>
                <CopyButton text={form.linkedInFollowUp} />
              </div>
              <textarea
                rows={3}
                value={form.linkedInFollowUp}
                onChange={(e) => setForm({ ...form, linkedInFollowUp: e.target.value })}
                className="w-full rounded-lg border border-slate-800 bg-slate-900 p-3 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {/* Application Answers */}
            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Application Answers
              </p>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs text-slate-400">Why this role?</span>
                  <CopyButton text={form.whyRole} />
                </div>
                <textarea
                  rows={2}
                  value={form.whyRole}
                  onChange={(e) => setForm({ ...form, whyRole: e.target.value })}
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="block text-xs text-slate-400 mb-1">Notice Period</span>
                  <input
                    type="text"
                    value={form.noticePeriod}
                    onChange={(e) => setForm({ ...form, noticePeriod: e.target.value })}
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <span className="block text-xs text-slate-400 mb-1">Salary</span>
                  <input
                    type="text"
                    value={form.salary}
                    onChange={(e) => setForm({ ...form, salary: e.target.value })}
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs text-slate-400">Key Strengths</span>
                  <CopyButton text={form.strengths} />
                </div>
                <textarea
                  rows={2}
                  value={form.strengths}
                  onChange={(e) => setForm({ ...form, strengths: e.target.value })}
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              {savedMsg && <span className="text-xs text-emerald-400">{savedMsg}</span>}
              <button
                type="submit"
                disabled={updateDrafts.isPending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {updateDrafts.isPending ? 'Saving…' : 'Save Drafts'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
