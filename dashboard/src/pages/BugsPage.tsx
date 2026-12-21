import { useEffect, useState, useCallback } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search, RefreshCw, AlertCircle,
  Bug, RotateCcw, X, SlidersHorizontal,
} from 'lucide-react';
import { api, type Bug as BugType } from '../api';
import { Pagination } from '../components/Pagination';
import { useEventSource } from '../hooks/useEventSource';
import { useAuth } from '../hooks/useAuth';
import { useIsSmUp } from '../hooks/useMediaQuery';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Input';
import { SeverityBadge, StatusBadge } from '../components/ui/Badge';
import { EmptyState } from '../components/ui/EmptyState';
import { SkeletonCard } from '../components/ui/Skeleton';
import { cn, formatRelativeTime } from '../lib/utils';

const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;
const STATUSES = ['open', 'dispatched', 'resolved', 'ignored', 'ai_failed'] as const;
// Statuses a person can set (ai_failed is only set by the analysis pipeline).
const BULK_STATUSES = ['open', 'dispatched', 'resolved', 'ignored'] as const;
const SORT_OPTIONS = [
  { label: 'Newest first', by: 'created_at', order: 'desc' },
  { label: 'Oldest first', by: 'created_at', order: 'asc' },
  { label: 'Severity', by: 'severity', order: 'desc' },
  { label: 'Status', by: 'status', order: 'asc' },
] as const;

export default function BugsPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { canResolve, isViewer } = useAuth();
  // Links such as the Overview "Open" tile pre-set filters via the URL
  // (?statuses=open,dispatched&hasRegression=true).
  const [searchParams] = useSearchParams();
  const isSmUp = useIsSmUp();
  const initialStatuses = (searchParams.get('statuses') ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter((x) => (STATUSES as readonly string[]).includes(x));
  const [bugs, setBugs] = useState<BugType[]>([]);
  const [search, setSearch] = useState('');
  const [selectedSeverities, setSelectedSeverities] = useState<string[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(initialStatuses);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [assignedToMe, setAssignedToMe] = useState(false);
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [hasRegression, setHasRegression] = useState(searchParams.get('hasRegression') === 'true');
  const [sortIdx, setSortIdx] = useState(0);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [showFilters, setShowFilters] = useState(initialStatuses.length > 0 || searchParams.get('hasRegression') === 'true');
  const [currentUser, setCurrentUser] = useState<{ id: string; email: string } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [newBugsBanner, setNewBugsBanner] = useState(false);
  const [selectedBugs, setSelectedBugs] = useState<Set<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState('resolved');
  const [bulkLoading, setBulkLoading] = useState(false);
  const limit = 10;

  const activeFilters = selectedSeverities.length + selectedStatuses.length +
    (dateFrom ? 1 : 0) + (dateTo ? 1 : 0) +
    (assignedToMe ? 1 : 0) + (unassignedOnly ? 1 : 0) +
    (hasRegression ? 1 : 0) + (includeArchived ? 1 : 0);

  useEffect(() => {
    api.auth.me().then(setCurrentUser).catch(() => setCurrentUser(null));
  }, []);

  const handleSse = useCallback((msg: { event: string; data: unknown }) => {
    if (msg.event === 'bug:new') {
      const data = msg.data as { projectId: string };
      if (data.projectId === projectId) setNewBugsBanner(true);
    }
  }, [projectId]);
  useEventSource(handleSse);

  useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    const params: Record<string, string | string[] | number | undefined> = {
      page, limit,
      sortBy: SORT_OPTIONS[sortIdx].by,
      sortOrder: SORT_OPTIONS[sortIdx].order,
    };
    if (search.trim()) params.search = search.trim();
    if (selectedSeverities.length > 0) params.severities = selectedSeverities;
    if (selectedStatuses.length > 0) params.statuses = selectedStatuses;
    if (dateFrom) params.dateFrom = dateFrom;
    if (dateTo) params.dateTo = dateTo;
    if (assignedToMe && currentUser) params.assignedTo = 'me';
    else if (unassignedOnly) params.assignedTo = 'unassigned';
    if (hasRegression) params.hasRegression = 'true';
    if (includeArchived) params.includeArchived = 'true';
    api.bugs.list(projectId, params)
      .then((res) => { setBugs(res.items); setTotal(res.total); })
      .catch((e: unknown) => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, [projectId, search, selectedSeverities, selectedStatuses, dateFrom, dateTo, assignedToMe, unassignedOnly, hasRegression, sortIdx, includeArchived, currentUser, page]);

  function toggleSeverity(s: string) {
    setSelectedSeverities((p) => p.includes(s) ? p.filter((x) => x !== s) : [...p, s]);
    setPage(1);
  }
  function toggleStatus(s: string) {
    setSelectedStatuses((p) => p.includes(s) ? p.filter((x) => x !== s) : [...p, s]);
    setPage(1);
  }
  function clearAllFilters() {
    setSelectedSeverities([]); setSelectedStatuses([]);
    setDateFrom(''); setDateTo('');
    setAssignedToMe(false); setUnassignedOnly(false);
    setHasRegression(false); setIncludeArchived(false);
    setPage(1);
  }

  async function applyBulk() {
    if (!projectId || selectedBugs.size === 0) return;
    setBulkLoading(true);
    try {
      await api.bugs.bulkStatus(projectId, Array.from(selectedBugs), bulkStatus);
      setSelectedBugs(new Set());
      setPage(1);
    } catch (e: unknown) {
      setError((e as Error).message);
    } finally {
      setBulkLoading(false);
    }
  }

  const toggleSelected = (id: string) => {
    const next = new Set(selectedBugs);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelectedBugs(next);
  };

  return (
    <div className="h-full flex flex-col">
      {/* Toolbar */}
      <div className="border-th bg-th-bg px-4 sm:px-6 py-3 overflow-x-hidden">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-48 sm:max-w-72">
            <Input
              placeholder="Search bugs..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              icon={<Search size={12} />}
            />
          </div>

          <Select
            value={sortIdx}
            onChange={(e) => { setSortIdx(Number(e.target.value)); setPage(1); }}
            className="flex-1 sm:flex-none sm:w-38"
          >
            {SORT_OPTIONS.map((opt, i) => (
              <option key={i} value={i}>{opt.label}</option>
            ))}
          </Select>

          <Button
            variant={showFilters ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setShowFilters((v) => !v)}
            className="relative"
            aria-expanded={showFilters}
          >
            <SlidersHorizontal size={13} />
            Filters
            {activeFilters > 0 && (
              <span className="anim-pop absolute -top-1 -right-1 w-4 h-4 rounded-full bg-th-accent text-[9px] font-bold text-white flex items-center justify-center">
                {activeFilters}
              </span>
            )}
          </Button>

          {activeFilters > 0 && (
            <button
              onClick={clearAllFilters}
              className="flex items-center gap-1 text-xs text-th-3 hover:text-th-2 transition-colors duration-150 pointer-coarse:px-2 pointer-coarse:py-2.5"
            >
              <X size={11} />
              Clear
            </button>
          )}

          <div className="ml-auto text-xs text-th-3 tabular-nums">
            {total.toLocaleString()} bug{total !== 1 ? 's' : ''}
          </div>
        </div>

        {/* Filter panel */}
        <AnimatePresence>
          {showFilters && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="overflow-hidden"
            >
              <div className="pt-3 space-y-3 border-t border-th-sub mt-3">
                {/* Row 1: Severity + Status chips */}
                <div className="flex items-start gap-6 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-semibold text-th-3 uppercase tracking-widest whitespace-nowrap">Severity</span>
                    <div className="flex gap-1 flex-wrap">
                      {SEVERITIES.map((s) => (
                        <button
                          key={s}
                          onClick={() => toggleSeverity(s)}
                          className={cn(
                            'text-[11px] px-2.5 py-0.5 pointer-coarse:px-3 pointer-coarse:py-1.5 rounded-full border transition-all duration-150 capitalize',
                            selectedSeverities.includes(s)
                              ? s === 'critical' ? 'bg-red-500/15 border-red-500/50 text-red-500'
                              : s === 'high' ? 'bg-orange-500/15 border-orange-500/50 text-orange-500'
                              : s === 'medium' ? 'bg-amber-500/15 border-amber-500/50 text-amber-600'
                              : 'bg-green-500/15 border-green-500/50 text-green-600'
                              : 'bg-transparent border-th text-th-3 hover:border-th hover:text-th-2'
                          )}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="w-px h-5 bg-th-surface-2 self-center hidden sm:block" />

                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-semibold text-th-3 uppercase tracking-widest whitespace-nowrap">Status</span>
                    <div className="flex gap-1 flex-wrap">
                      {STATUSES.map((s) => (
                        <button
                          key={s}
                          onClick={() => toggleStatus(s)}
                          className={cn(
                            'text-[11px] px-2.5 py-0.5 pointer-coarse:px-3 pointer-coarse:py-1.5 rounded-full border transition-all duration-150',
                            selectedStatuses.includes(s)
                              ? 'bg-th-accent/15 border-th-accent/50 text-th-accent'
                              : 'bg-transparent border-th text-th-3 hover:border-th hover:text-th-2'
                          )}
                        >
                          {s === 'ai_failed' ? 'AI Failed' : s}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Row 2: Date range + toggle flags */}
                <div className="flex items-center gap-6 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-semibold text-th-3 uppercase tracking-widest whitespace-nowrap">Date</span>
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
                      className="h-6 pointer-coarse:h-10 bg-th-surface border border-th rounded px-2 text-[11px] text-th-2 focus:outline-none focus:border-th-accent"
                      style={{ colorScheme: 'var(--th-color-scheme, normal)' }}
                    />
                    <span className="text-th-3 text-xs">→</span>
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
                      className="h-6 pointer-coarse:h-10 bg-th-surface border border-th rounded px-2 text-[11px] text-th-2 focus:outline-none focus:border-th-accent"
                      style={{ colorScheme: 'var(--th-color-scheme, normal)' }}
                    />
                  </div>

                  <div className="w-px h-4 bg-th-surface-2 self-center hidden sm:block" />

                  <div className="flex items-center gap-3 flex-wrap">
                    {[
                      { label: 'Assigned to me', value: assignedToMe, set: (v: boolean) => { setAssignedToMe(v); if (v) setUnassignedOnly(false); setPage(1); } },
                      { label: 'Unassigned', value: unassignedOnly, set: (v: boolean) => { setUnassignedOnly(v); if (v) setAssignedToMe(false); setPage(1); } },
                      { label: 'Regressions', value: hasRegression, set: (v: boolean) => { setHasRegression(v); setPage(1); } },
                      { label: 'Archived', value: includeArchived, set: (v: boolean) => { setIncludeArchived(v); setPage(1); } },
                    ].map((t) => (
                      <button
                        key={t.label}
                        onClick={() => t.set(!t.value)}
                        className={cn(
                          'text-[11px] px-2.5 py-0.5 pointer-coarse:px-3 pointer-coarse:py-1.5 rounded-full border transition-all duration-150',
                          t.value
                            ? 'bg-th-surface-3 border-th-card-hov text-th'
                            : 'bg-transparent border-th text-th-3 hover:border-th hover:text-th-2'
                        )}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* New bugs banner */}
      <AnimatePresence>
        {newBugsBanner && (
          <motion.button
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="flex items-center justify-center gap-2 w-full py-2 bg-th-accent/10 border-b border-th-accent/20 text-xs text-th-accent-3 hover:bg-th-accent/15 transition-colors duration-150"
            onClick={() => { setNewBugsBanner(false); setPage(1); }}
          >
            <RefreshCw size={11} />
            New bugs detected — click to refresh
          </motion.button>
        )}
      </AnimatePresence>

      {/* Bulk action bar */}
      <AnimatePresence>
        {selectedBugs.size > 0 && projectId && canResolve(projectId) && (
          <motion.div
            initial={{ opacity: 0, y: isSmUp ? -4 : 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: isSmUp ? -4 : 24 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className={cn(
              'flex items-center gap-3 px-4 sm:px-6 py-2.5 bg-th-accent/10 border-b border-th-accent/20',
              // Phones: a floating bar at the bottom, in thumb reach
              'max-sm:fixed max-sm:z-30 max-sm:inset-x-3 max-sm:bottom-3 max-sm:rounded-xl max-sm:border max-sm:shadow-2xl max-sm:bg-[var(--th-surface)] max-sm:border-th-accent/30 max-sm:py-3',
            )}
            role="region"
            aria-label="Bulk actions"
          >
            <span className="text-xs text-th-accent-3 font-medium whitespace-nowrap">
              {selectedBugs.size} selected
            </span>
            <div className="flex items-center gap-2 ml-auto min-w-0">
              <Select value={bulkStatus} onChange={(e) => setBulkStatus(e.target.value)} className="w-28 sm:w-32 h-7 pointer-coarse:h-10 text-xs">
                {BULK_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
              <Button size="sm" onClick={applyBulk} loading={bulkLoading}>Apply</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelectedBugs(new Set())} aria-label="Clear selection">
                <X size={12} />
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Error */}
      {error && (
        <div className="flex items-center gap-2 text-xs text-red-400 bg-red-500/10 border-b border-red-500/20 px-4 sm:px-6 py-2">
          <AlertCircle size={12} /> {error}
        </div>
      )}

      {/* Bug list */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-6 py-4">
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => <SkeletonCard key={i} />)}
          </div>
        ) : bugs.length === 0 ? (
          <EmptyState
            icon={<Bug size={18} />}
            title="No bugs found"
            description={activeFilters > 0
              ? 'Try adjusting your filters — nothing matched the current criteria.'
              : 'No bugs have been captured yet. Install the Chrome extension to start monitoring.'}
            action={activeFilters > 0
              ? <Button variant="ghost" size="sm" onClick={clearAllFilters}><RotateCcw size={12} />Clear filters</Button>
              : undefined}
          />
        ) : (
          <div className={cn('space-y-1.5 max-w-100%', selectedBugs.size > 0 && 'max-sm:pb-20')}>
            {bugs.map((b, i) => (
              <motion.div
                key={b.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i, 12) * 0.025, duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                className="flex items-center gap-2 sm:gap-3"
              >
                {projectId && !isViewer(projectId) && (
                  <div
                    role="checkbox"
                    aria-checked={selectedBugs.has(b.id)}
                    aria-label={`Select bug: ${b.summary}`}
                    tabIndex={0}
                    className={cn(
                      'w-3.5 h-3.5 pointer-coarse:w-5 pointer-coarse:h-5 rounded border flex items-center justify-center flex-shrink-0 cursor-pointer transition-all duration-150',
                      selectedBugs.has(b.id) ? 'bg-th-accent border-th-accent scale-110' : 'bg-th-surface border-th hover:border-th-card-hov'
                    )}
                    onClick={() => toggleSelected(b.id)}
                    onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggleSelected(b.id); } }}
                  >
                    {selectedBugs.has(b.id) && (
                      <svg className="anim-pop w-2.5 h-2.5 pointer-coarse:w-3.5 pointer-coarse:h-3.5 text-white" fill="none" viewBox="0 0 12 12">
                        <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    )}
                  </div>
                )}

                <Link
                  to={`/projects/${projectId}/bugs/${b.id}`}
                  className={cn(
                    'flex-1 min-w-0 flex items-start gap-3 px-3.5 sm:px-4 py-3.5 rounded-lg bg-th-surface border border-th',
                    'pointer-fine:hover:-translate-y-px pointer-fine:hover:shadow-md active:scale-[0.995] motion-reduce:translate-none motion-reduce:scale-100',
                    'hover:border-th hover:bg-th-surface-2/50 transition-all duration-150 group',
                    b.archivedAt && 'opacity-50'
                  )}
                >
                  {/* Severity dot */}
                  <div className={cn(
                    'w-1.5 h-1.5 rounded-full flex-shrink-0 mt-1.5',
                    b.severity === 'critical' ? 'bg-red-400' :
                    b.severity === 'high'     ? 'bg-orange-400' :
                    b.severity === 'medium'   ? 'bg-amber-400' :
                    'bg-green-400'
                  )} />

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-th group-hover:text-th transition-colors duration-150 leading-snug">
                      {b.summary}
                    </div>
                    <div className="flex items-center flex-wrap gap-x-2 gap-y-1 mt-1.5">
                      <span className="text-[10px] font-mono text-th-3">{b.sessionId.slice(0, 8)}</span>
                      {b.assignee && (
                        <span className="text-[10px] text-th-3">· @{b.assignee.email.split('@')[0]}</span>
                      )}
                      <span className="text-[10px] text-th-3 ml-auto">{formatRelativeTime(b.createdAt)}</span>
                    </div>
                    <div className="flex items-center flex-wrap gap-1.5 mt-1.5">
                      {b.archivedAt && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-th-surface-3 text-th-3 uppercase tracking-wide">
                          Archived
                        </span>
                      )}
                      {b.regressionDetectedAt && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-red-500/10 text-red-400 border border-red-500/20 uppercase tracking-wide">
                          Regression
                        </span>
                      )}
                      <SeverityBadge severity={b.severity} />
                      <StatusBadge status={b.status} />
                    </div>
                  </div>
                </Link>
              </motion.div>
            ))}
          </div>
        )}
      </div>

      {/* Pagination */}
      <div className="border-t border-th px-4 sm:px-6 py-3">
        <Pagination page={page} limit={limit} total={total} onPageChange={setPage} />
      </div>
    </div>
  );
}
