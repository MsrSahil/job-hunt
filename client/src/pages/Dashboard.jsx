import { useState } from 'react';
import { Briefcase, LogOut, Search, RefreshCw } from 'lucide-react';
import { useJobs, useStats, useUpdateJob } from '../hooks/useJobs';
import StatsBar from '../components/StatsBar';
import KanbanBoard from '../components/KanbanBoard';
import DraftPanel from '../components/DraftPanel';

export default function Dashboard({ onLogout }) {
  const [search, setSearch] = useState('');
  const [minScore, setMinScore] = useState('');
  const [selectedJob, setSelectedJob] = useState(null);

  const { data: jobsData, isLoading: jobsLoading, refetch: refetchJobs } = useJobs({
    minScore,
    search,
  });
  const { data: statsData, isLoading: statsLoading, refetch: refetchStats } = useStats();
  const updateJob = useUpdateJob();

  const jobs = jobsData?.jobs || [];

  function handleMoveJob(jobId, newStatus) {
    updateJob.mutate({ id: jobId, updates: { status: newStatus } });
  }

  function handleRefresh() {
    refetchJobs();
    refetchStats();
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/85 backdrop-blur">
        <div className="mx-auto max-w-[1600px] px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-400">
              <Briefcase className="h-4 w-4" />
            </div>
            <span className="font-semibold text-white text-sm sm:text-base">
              Job Hunt Copilot
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleRefresh}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] px-4 sm:px-6 py-6">
        <StatsBar stats={statsData} isLoading={statsLoading} />

        {/* Filter bar */}
        <div className="flex flex-wrap items-center gap-3 mb-5">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, company, or location…"
              className="w-full rounded-lg border border-slate-800 bg-slate-900 pl-9 pr-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <select
            value={minScore}
            onChange={(e) => setMinScore(e.target.value)}
            className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-200 focus:border-indigo-500 focus:outline-none"
          >
            <option value="">All match scores</option>
            <option value="60">Score ≥ 60%</option>
            <option value="75">Score ≥ 75% (Auto-email)</option>
            <option value="85">Score ≥ 85% (Top matches)</option>
          </select>

          <span className="text-xs text-slate-400 ml-auto">
            Showing {jobs.length} jobs • Drag cards to update status
          </span>
        </div>

        <KanbanBoard
          jobs={jobs}
          isLoading={jobsLoading}
          onMoveJob={handleMoveJob}
          onSelectJob={setSelectedJob}
        />
      </main>

      <DraftPanel job={selectedJob} onClose={() => setSelectedJob(null)} />
    </div>
  );
}
