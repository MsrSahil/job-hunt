import { useState } from 'react';
import JobCard from './JobCard';

const COLUMNS = [
  { key: 'new',       label: 'New',       dot: 'bg-slate-400' },
  { key: 'applied',   label: 'Applied',   dot: 'bg-indigo-400' },
  { key: 'emailed',   label: 'Emailed',   dot: 'bg-sky-400' },
  { key: 'replied',   label: 'Replied',   dot: 'bg-amber-400' },
  { key: 'interview', label: 'Interview', dot: 'bg-emerald-400' },
  { key: 'rejected',  label: 'Rejected',  dot: 'bg-rose-400' },
];

export default function KanbanBoard({ jobs, isLoading, onMoveJob, onSelectJob }) {
  const [dragOverCol, setDragOverCol] = useState(null);

  function handleDragStart(e, job) {
    e.dataTransfer.setData('text/plain', job._id);
    e.dataTransfer.effectAllowed = 'move';
  }

  function handleDragOver(e, colKey) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverCol !== colKey) setDragOverCol(colKey);
  }

  function handleDrop(e, colKey) {
    e.preventDefault();
    setDragOverCol(null);
    const jobId = e.dataTransfer.getData('text/plain');
    if (!jobId) return;
    const job = jobs.find((j) => j._id === jobId);
    if (job && job.status !== colKey) {
      onMoveJob(jobId, colKey);
    }
  }

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {COLUMNS.map((col) => (
          <div
            key={col.key}
            className="h-96 rounded-2xl border border-slate-800 bg-slate-900/40 animate-pulse"
          />
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-4 items-start">
      {COLUMNS.map((col) => {
        const colJobs = jobs.filter((j) => j.status === col.key);
        const isOver = dragOverCol === col.key;

        return (
          <div
            key={col.key}
            onDragOver={(e) => handleDragOver(e, col.key)}
            onDragLeave={() => setDragOverCol(null)}
            onDrop={(e) => handleDrop(e, col.key)}
            className={`flex flex-col rounded-2xl border p-3 min-h-[420px] max-h-[calc(100vh-280px)] transition-colors ${
              isOver
                ? 'border-indigo-500 bg-indigo-950/20'
                : 'border-slate-800/90 bg-slate-900/40'
            }`}
          >
            <div className="flex items-center justify-between mb-3 px-1">
              <div className="flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${col.dot}`} />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  {col.label}
                </h2>
              </div>
              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-400">
                {colJobs.length}
              </span>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto pr-0.5">
              {colJobs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 py-8 text-center text-xs text-slate-600">
                  Drop job here
                </div>
              ) : (
                colJobs.map((job) => (
                  <JobCard
                    key={job._id}
                    job={job}
                    onSelect={onSelectJob}
                    onDragStart={handleDragStart}
                  />
                ))
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
