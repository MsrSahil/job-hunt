import { Mail, Send, MessageSquare, Sparkles, Clock, ShieldAlert } from 'lucide-react';

export default function StatsBar({ stats, isLoading }) {
  if (isLoading || !stats) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 mb-5">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="h-20 rounded-xl border border-slate-800 bg-slate-900/50 animate-pulse"
          />
        ))}
      </div>
    );
  }

  const cards = [
    {
      label: 'Total Jobs',
      value: stats.total ?? 0,
      icon: Sparkles,
      accent: 'text-indigo-400',
    },
    {
      label: 'Emailed',
      value: stats.byStatus?.emailed ?? 0,
      icon: Mail,
      accent: 'text-sky-400',
    },
    {
      label: 'Sent Today',
      value: stats.emailsSentToday ?? 0,
      icon: Send,
      accent: 'text-emerald-400',
    },
    {
      label: 'Replies',
      value: stats.repliesTotal ?? 0,
      icon: MessageSquare,
      accent: 'text-amber-400',
    },
    {
      label: 'Interviews',
      value: stats.byStatus?.interview ?? 0,
      icon: Sparkles,
      accent: 'text-fuchsia-400',
    },
    {
      label: 'Follow-ups Due',
      value: stats.followUpsPending ?? 0,
      icon: Clock,
      accent: 'text-slate-300',
    },
  ];

  const isKilled = stats.killSwitch && !stats.killSwitch.active;

  return (
    <div className="space-y-3 mb-5">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3 flex items-center justify-between"
            >
              <div>
                <p className="text-xs text-slate-400">{card.label}</p>
                <p className="text-xl font-semibold text-white mt-0.5">{card.value}</p>
              </div>
              <Icon className={`h-5 w-5 ${card.accent}`} />
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 border ${
            stats.dryRun
              ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
          }`}
        >
          {stats.dryRun ? 'DRY RUN ON (no real emails)' : 'LIVE EMAIL MODE'}
        </span>

        {isKilled && (
          <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 border border-rose-500/40 bg-rose-500/15 text-rose-300">
            <ShieldAlert className="h-3.5 w-3.5" />
            {stats.killSwitch.envKilled ? 'KILL SWITCH ACTIVE' : 'PAUSED VIA TELEGRAM'}
          </span>
        )}
      </div>
    </div>
  );
}
