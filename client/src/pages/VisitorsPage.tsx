/**
 * Visitor list - the welcome funnel.
 *
 * Filters live in the URL so the dashboard tiles and sidebar entries can link
 * straight to "needs attention" or "returning", and the ordering defaults to
 * most recent first visit: the person who walked in on Sunday is the one the
 * welcome team wants to see at the top on Monday.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, UserPlus, ChevronRight, HeartHandshake, Clock, X, Phone, FileSpreadsheet } from 'lucide-react';
import clsx from 'clsx';
import { api, buildQuery, downloadFile, ApiError } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useDebounced } from '@/hooks/useDebounced';
import {
  PageHeader, Card, Button, Select, Avatar, Badge, VisitorStatusBadge, DataTable, Pagination,
  EmptyState, ErrorState, TableSkeleton, type Column, type SortState,
} from '@/components/ui';
import { formatDateShort, formatNumber, titleCase, todayIso } from '@/utils/format';
import type { Visitor, VisitorSummary, Paginated } from '@/types';

export const VISITOR_STATUS_OPTIONS = [
  { value: 'new', label: 'New' },
  { value: 'following_up', label: 'Being followed up' },
  { value: 'returning', label: 'Returning' },
  { value: 'converted', label: 'Became a member' },
  { value: 'not_continuing', label: 'Not continuing' },
];

export default function VisitorsPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const toast = useToast();

  const [searchInput, setSearchInput] = useState(params.get('search') ?? '');
  const debouncedSearch = useDebounced(searchInput, 300);

  const filters = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      scope: params.get('scope') ?? 'open',
      status: params.get('status') ?? '',
      page: Number(params.get('page') ?? 1),
      pageSize: Number(params.get('pageSize') ?? 20),
      sortBy: params.get('sortBy') ?? 'firstVisit',
      sortDir: (params.get('sortDir') ?? 'desc') as 'asc' | 'desc',
    }),
    [params, debouncedSearch],
  );

  const setParam = (key: string, value: string | number | undefined) => {
    const next = new URLSearchParams(params);
    if (value === undefined || value === '') next.delete(key);
    else next.set(key, String(value));
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  const queryString = buildQuery(filters);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['visitors', queryString],
    queryFn: () => api.get<Paginated<Visitor>>(`/api/visitors${queryString}`),
    placeholderData: (previous) => previous,
  });

  const summary = useQuery({
    queryKey: ['visitor-summary'],
    queryFn: () => api.get<{ summary: VisitorSummary }>('/api/visitors/summary'),
  });

  const sort: SortState = { by: filters.sortBy, dir: filters.sortDir };

  // Exports what is on screen: the same filters, every page.
  const exportExcel = async () => {
    try {
      await downloadFile(`/api/visitors/export/excel${queryString}`, `visitors-${todayIso()}.xlsx`);
      toast.success('Export started', 'The Excel file is downloading.');
    } catch (err) {
      toast.error('Export failed', err instanceof ApiError ? err.message : undefined);
    }
  };

  const columns: Column<Visitor>[] = [
    {
      key: 'name',
      header: 'Visitor',
      sortable: true,
      render: (v) => (
        <div className="flex items-center gap-3">
          <Avatar name={v.fullName} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900 dark:text-slate-100">{v.fullName}</p>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              {v.phone ?? 'No phone recorded'}
              {v.gender ? ` - ${titleCase(v.gender)}` : ''}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'firstVisit',
      header: 'First visit',
      sortable: true,
      render: (v) => <span className="tabular whitespace-nowrap">{formatDateShort(v.firstVisitDate)}</span>,
    },
    {
      key: 'visits',
      header: 'Visits',
      sortable: true,
      hideBelow: 'md',
      render: (v) => (
        <span className="tabular">
          {v.visitCount}
          {v.lastVisitDate && v.visitCount > 1 && (
            <span className="ml-1 text-xs text-slate-400">last {formatDateShort(v.lastVisitDate)}</span>
          )}
        </span>
      ),
    },
    {
      key: 'source',
      header: 'Came through',
      hideBelow: 'lg',
      render: (v) =>
        v.invitedByMemberName ?? v.invitedByName ?? (v.howHeard ? titleCase(v.howHeard) : <span className="text-slate-400">-</span>),
    },
    {
      key: 'assigned',
      header: 'Assigned to',
      hideBelow: 'xl',
      render: (v) => v.assignedToName ?? <span className="text-slate-400">Unassigned</span>,
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      render: (v) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <VisitorStatusBadge status={v.status} label={v.statusLabel} />
          {v.needsAttention && <Badge tone="red" icon={<Clock className="h-3 w-3" aria-hidden />}>Needs attention</Badge>}
        </div>
      ),
    },
    { key: 'chevron', header: '', className: 'w-px', render: () => <ChevronRight className="h-4 w-4 text-slate-300" aria-hidden /> },
  ];

  const s = summary.data?.summary;

  return (
    <>
      <PageHeader
        title="Visitors"
        description={data ? `${formatNumber(data.total)} visitor(s) in this view.` : 'Loading visitors...'}
        actions={
          <>
            {can('reports:export') && (
              <Button variant="outline" onClick={exportExcel} leftIcon={<FileSpreadsheet className="h-4 w-4" />}>
                Export to Excel
              </Button>
            )}
            {can('visitors:manage') && (
              <Button onClick={() => navigate('/visitors/new')} leftIcon={<UserPlus className="h-4 w-4" />}>
                Add visitor
              </Button>
            )}
          </>
        }
      />

      {s && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <MiniStat label="In the pipeline" value={s.open} onClick={() => { setParam('status', ''); setParam('scope', 'open'); }} />
          <MiniStat label="New this month" value={s.newThisMonth} onClick={() => { setParam('scope', 'all'); setParam('status', 'new'); }} />
          <MiniStat label="Needs attention" value={s.needsAttention} tone="text-red-600 dark:text-red-400" onClick={() => { setParam('status', ''); setParam('scope', 'attention'); }} />
          <MiniStat label="Returning" value={s.returning} tone="text-emerald-600 dark:text-emerald-400" onClick={() => setParam('status', 'returning')} />
          <MiniStat
            label="Became members"
            value={s.convertedTotal}
            hint={s.conversionRate != null ? `${s.conversionRate}% of those who came 1-3 months ago` : undefined}
            tone="text-navy-700 dark:text-navy-200"
            onClick={() => setParam('status', 'converted')}
          />
        </div>
      )}

      <Card>
        <div className="grid gap-3 border-b border-slate-200 p-4 dark:border-navy-800 sm:grid-cols-3">
          <div className="relative sm:col-span-1">
            <label htmlFor="visitor-search" className="cc-label">Search</label>
            <Search className="pointer-events-none absolute left-3 top-[2.3rem] h-4 w-4 text-slate-400" aria-hidden />
            <input
              id="visitor-search"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Name or phone number"
              className="cc-input pl-9"
            />
          </div>
          <Select
            label="View"
            value={filters.status ? 'all' : filters.scope}
            onChange={(e) => {
              setParam('status', '');
              setParam('scope', e.target.value);
            }}
            options={[
              { value: 'open', label: 'Still in the pipeline' },
              { value: 'attention', label: 'Needs attention' },
              { value: 'all', label: 'Everyone, including members and closed' },
            ]}
          />
          <Select
            label="Status"
            value={filters.status}
            onChange={(e) => setParam('status', e.target.value)}
            placeholder="Any status"
            options={VISITOR_STATUS_OPTIONS}
          />
        </div>

        {isError ? (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        ) : (
          <div className={isFetching && !isLoading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
            <DataTable<Visitor>
              columns={columns}
              rows={data?.data ?? []}
              rowKey={(v) => v.id}
              sort={sort}
              onSortChange={(next) => {
                setParam('sortBy', next.by);
                setParam('sortDir', next.dir);
              }}
              isLoading={isLoading}
              loadingState={<TableSkeleton rows={6} columns={6} />}
              onRowClick={(v) => navigate(`/visitors/${v.id}`)}
              renderMobileCard={(v) => (
                <Link to={`/visitors/${v.id}`} className="block">
                  <div className="flex items-center gap-3">
                    <Avatar name={v.fullName} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-slate-900 dark:text-slate-100">{v.fullName}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        First visit {formatDateShort(v.firstVisitDate)} - {v.visitCount} visit(s)
                      </p>
                    </div>
                    {v.phone && (
                      <a
                        href={`tel:${v.phone.replace(/\s/g, '')}`}
                        onClick={(e) => e.stopPropagation()}
                        className="rounded-lg p-2 text-navy-700 hover:bg-navy-50 dark:text-navy-300 dark:hover:bg-navy-800"
                        aria-label={`Call ${v.fullName}`}
                      >
                        <Phone className="h-4 w-4" aria-hidden />
                      </a>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <VisitorStatusBadge status={v.status} label={v.statusLabel} />
                    {v.needsAttention && <Badge tone="red">Needs attention</Badge>}
                  </div>
                </Link>
              )}
              emptyState={
                <EmptyState
                  icon={<HeartHandshake className="h-6 w-6" aria-hidden />}
                  title={searchInput ? 'No visitor matches that search' : 'No visitors in this view'}
                  description={
                    searchInput
                      ? 'Check the spelling, or clear the search.'
                      : 'First-time visitors are added here from the Record Attendance screen, or with the Add visitor button.'
                  }
                  action={
                    searchInput ? (
                      <Button variant="outline" onClick={() => setSearchInput('')} leftIcon={<X className="h-4 w-4" />}>Clear search</Button>
                    ) : can('visitors:manage') ? (
                      <Button onClick={() => navigate('/visitors/new')} leftIcon={<UserPlus className="h-4 w-4" />}>Add a visitor</Button>
                    ) : undefined
                  }
                />
              }
            />

            {data && (
              <Pagination
                page={data.page}
                pageSize={data.pageSize}
                total={data.total}
                totalPages={data.totalPages}
                onPageChange={(page) => setParam('page', page)}
                onPageSizeChange={(size) => setParam('pageSize', size)}
              />
            )}
          </div>
        )}
      </Card>
    </>
  );
}

function MiniStat({
  label,
  value,
  hint,
  tone = 'text-slate-900 dark:text-white',
  onClick,
}: {
  label: string;
  value: number;
  hint?: string;
  tone?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="cc-card p-3 text-left transition hover:shadow-card-hover">
      <p className="text-2xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p>
      <p className={clsx('tabular mt-1 text-xl font-semibold', tone)}>{formatNumber(value)}</p>
      {hint && <p className="mt-0.5 truncate text-2xs text-slate-400">{hint}</p>}
    </button>
  );
}
