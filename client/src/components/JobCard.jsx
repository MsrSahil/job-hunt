import { MapPin, Mail, ExternalLink } from 'lucide-react';

function scoreBadgeClass(score) {
  if (score === null || score === undefined) {
    return 'bg-slate-800 text-slate-400 border-slate-700';
  }
  if (score >= 75) return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  if (score >= 60) return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
}

export default function JobCard({ job, onSelect, onDragStart }) {
  return (
    <div
      draggable
      onDragStart={(e) => onDragStart(e, job)}
      onClick={() => onSelect(job)}
      className="group cursor-pointer rounded-xl border border-slate-800 bg-slate-900/90 p-3.5 hover:border-indigo-500/60 hover:bg-slate-900 transition-all shadow-sm"
    >
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <h3 className="text-sm font-medium text-white leading-snug line-clamp-2 group-hover:text-indigo-300 transition-colors">
          {job.title}
        </h3>
        <span
          className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${scoreBadgeClass(
            job.matchScore
          )}`}
        >
          {job.matchScore !== null && job.matchScore !== undefined ? `${job.matchScore}%` : '—'}
        </span>
      </div>

      <p className="text-xs font-medium text-slate-300 truncate">{job.company}</p>

      <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1 truncate">
          <MapPin className="h-3 w-3 shrink-0 text-slate-500" />
          <span className="truncate">{job.location || 'Unspecified'}</span>
        </span>

        <div className="flex items-center gap-1.5 shrink-0">
          {job.contactEmail && (
            <span title={`Contact: ${job.contactEmail}`} className="text-sky-400">
              <Mail className="h-3 w-3" />
            </span>
          )}
          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
            {job.source}
          </span>
          {job.applyUrl && (
            <a
              href={job.applyUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              title="Open apply link"
              className="text-slate-500 hover:text-indigo-400"
            >
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
