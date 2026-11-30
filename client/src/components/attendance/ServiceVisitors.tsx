/**
 * Visitors at a service - shown under the register on the Record Attendance
 * screen.
 *
 * Three things an usher needs on a Sunday, each one tap away: add a first-
 * timer from their welcome card, mark a returning visitor as back, and write
 * down how many guests there were who did not leave a card.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { UserPlus, Repeat, Search, HeartHandshake, Hash, Check } from 'lucide-react';
import { api, ApiError } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useDebounced } from '@/hooks/useDebounced';
import { Card, CardHeader, Button, Input, Select, Checkbox, Avatar, Modal, VisitorStatusBadge } from '@/components/ui';
import { formatDateShort } from '@/utils/format';
import type { Paginated, ServiceSummary, Visitor } from '@/types';

export function ServiceVisitors({ service }: { service: ServiceSummary }) {
  const { can } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [firstTimerOpen, setFirstTimerOpen] = useState(false);
  const [returningOpen, setReturningOpen] = useState(false);
  const [headcount, setHeadcount] = useState(service.visitorHeadcount == null ? '' : String(service.visitorHeadcount));

  useEffect(() => {
    setHeadcount(service.visitorHeadcount == null ? '' : String(service.visitorHeadcount));
  }, [service.visitorHeadcount]);

  const canRead = can('visitors:read');
  const canManage = can('visitors:manage');
  const canRecord = can('attendance:record');

  const { data } = useQuery({
    queryKey: ['service-visitors', service.id],
    queryFn: () => api.get<Paginated<Visitor>>(`/api/visitors?serviceId=${service.id}&scope=all&pageSize=200`),
    enabled: canRead,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['service-visitors', service.id] });
    queryClient.invalidateQueries({ queryKey: ['visitors'] });
    queryClient.invalidateQueries({ queryKey: ['visitor-summary'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const saveHeadcount = useMutation({
    mutationFn: () =>
      api.patch(`/api/attendance/services/${service.id}/visitor-headcount`, {
        visitorHeadcount: headcount === '' ? null : Number(headcount),
      }),
    onSuccess: (response) => {
      toast.success(response.message ?? 'Headcount saved.');
      queryClient.invalidateQueries({ queryKey: ['register', service.id] });
      queryClient.invalidateQueries({ queryKey: ['services'] });
    },
    onError: (err) => toast.error('Could not save the headcount', err instanceof ApiError ? err.message : undefined),
  });

  if (!canRead) return null;

  const visitors = data?.data ?? [];
  const headcountDirty = headcount !== (service.visitorHeadcount == null ? '' : String(service.visitorHeadcount));

  return (
    <Card className="mb-4">
      <CardHeader
        title="Visitors at this service"
        description={
          visitors.length === 0
            ? 'No named visitors logged yet.'
            : `${visitors.length} visitor(s) logged, ${visitors.filter((v) => v.firstVisitDate === service.serviceDate).length} of them first-timers.`
        }
        action={
          canManage && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setReturningOpen(true)} leftIcon={<Repeat className="h-4 w-4" />}>
                Returning visitor
              </Button>
              <Button size="sm" onClick={() => setFirstTimerOpen(true)} leftIcon={<UserPlus className="h-4 w-4" />}>
                First-time visitor
              </Button>
            </div>
          )
        }
      />

      {visitors.length > 0 && (
        <ul className="divide-y divide-slate-100 dark:divide-navy-800">
          {visitors.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <Avatar name={v.fullName} size="sm" />
              <div className="min-w-0 flex-1">
                <Link to={`/visitors/${v.id}`} className="block truncate text-sm font-medium text-slate-900 hover:underline dark:text-slate-100">
                  {v.fullName}
                </Link>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {v.firstVisitDate === service.serviceDate ? 'First visit' : `Visit ${v.visitCount} - first came ${formatDateShort(v.firstVisitDate)}`}
                  {v.phone ? ` - ${v.phone}` : ''}
                </p>
              </div>
              <VisitorStatusBadge status={v.status} label={v.statusLabel} />
            </li>
          ))}
        </ul>
      )}

      {canRecord && (
        <div className="flex flex-wrap items-end gap-3 border-t border-slate-200 px-4 py-3 dark:border-navy-800">
          <Input
            label="Other guests (no welcome card)"
            type="number"
            min={0}
            max={10000}
            inputMode="numeric"
            value={headcount}
            onChange={(e) => setHeadcount(e.target.value)}
            leftIcon={<Hash className="h-4 w-4" aria-hidden />}
            containerClassName="w-full sm:w-64"
            hint="A simple headcount so the total number of guests is still known."
          />
          <Button
            variant={headcountDirty ? 'primary' : 'outline'}
            onClick={() => saveHeadcount.mutate()}
            isLoading={saveHeadcount.isPending}
            disabled={!headcountDirty}
            leftIcon={<Check className="h-4 w-4" />}
            className="mb-6"
          >
            Save headcount
          </Button>
        </div>
      )}

      <FirstTimerDialog
        isOpen={firstTimerOpen}
        onClose={() => setFirstTimerOpen(false)}
        service={service}
        onSaved={invalidate}
      />
      <ReturningVisitorDialog
        isOpen={returningOpen}
        onClose={() => setReturningOpen(false)}
        service={service}
        alreadyLogged={new Set(visitors.map((v) => v.id))}
        onSaved={invalidate}
      />
    </Card>
  );
}

function FirstTimerDialog({
  isOpen,
  onClose,
  service,
  onSaved,
}: {
  isOpen: boolean;
  onClose: () => void;
  service: ServiceSummary;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState({ firstName: '', lastName: '', phone: '', gender: '', howHeard: '', invitedByName: '', wantsContact: true });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const { data: meta } = useQuery({
    queryKey: ['visitor-meta'],
    queryFn: () => api.get('/api/visitors/meta'),
    staleTime: Infinity,
    enabled: isOpen,
  });

  const submit = useMutation({
    mutationFn: () =>
      api.post<{ visitor: Visitor; message: string }>('/api/visitors', {
        ...form,
        gender: form.gender || null,
        howHeard: form.howHeard || null,
        firstVisitDate: service.serviceDate,
        serviceId: service.id,
      }),
    onSuccess: (response) => {
      toast.success(response.message, 'Welcome them properly - the follow-up team will see them on the Visitors page.');
      onSaved();
      setForm({ firstName: '', lastName: '', phone: '', gender: '', howHeard: '', invitedByName: '', wantsContact: true });
      setErrors({});
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      toast.error('Could not add the visitor', err instanceof ApiError ? err.message : undefined);
    },
  });

  const onSubmit = () => {
    const next: Record<string, string> = {};
    if (form.firstName.trim().length < 2) next.firstName = 'Please enter the first name.';
    if (form.lastName.trim().length < 2) next.lastName = 'Please enter the last name.';
    if (form.phone && !/^[+]?[0-9\s()-]{7,20}$/.test(form.phone)) next.phone = 'Please enter a valid phone number.';
    setErrors(next);
    if (Object.keys(next).length === 0) submit.mutate();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="First-time visitor"
      description={`Logged as a first visit on ${formatDateShort(service.serviceDate)}. The rest can be filled in later from the Visitors page.`}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submit.isPending}>Cancel</Button>
          <Button onClick={onSubmit} isLoading={submit.isPending} leftIcon={<HeartHandshake className="h-4 w-4" />}>Add visitor</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="First name" value={form.firstName} onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))} error={errors.firstName} required data-autofocus />
        <Input label="Last name" value={form.lastName} onChange={(e) => setForm((f) => ({ ...f, lastName: e.target.value }))} error={errors.lastName} required />
        <Input label="Phone number" type="tel" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} error={errors.phone} placeholder="024 000 0000" />
        <Select label="Gender" value={form.gender} onChange={(e) => setForm((f) => ({ ...f, gender: e.target.value }))} placeholder="Not recorded" options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]} />
        <Select
          label="How did they hear about us?"
          value={form.howHeard}
          onChange={(e) => setForm((f) => ({ ...f, howHeard: e.target.value }))}
          placeholder="Not recorded"
          options={(meta?.howHeard ?? []).map((h: any) => ({ value: h.value, label: h.label }))}
        />
        <Input label="Invited by" value={form.invitedByName} onChange={(e) => setForm((f) => ({ ...f, invitedByName: e.target.value }))} placeholder="Name of who brought them" />
        <div className="sm:col-span-2">
          <Checkbox
            label="Happy to be contacted"
            checked={form.wantsContact}
            onChange={(e) => setForm((f) => ({ ...f, wantsContact: e.target.checked }))}
          />
        </div>
      </div>
    </Modal>
  );
}

function ReturningVisitorDialog({
  isOpen,
  onClose,
  service,
  alreadyLogged,
  onSaved,
}: {
  isOpen: boolean;
  onClose: () => void;
  service: ServiceSummary;
  alreadyLogged: Set<number>;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [term, setTerm] = useState('');
  const debounced = useDebounced(term.trim(), 250);

  const { data, isFetching } = useQuery({
    queryKey: ['visitor-search', debounced],
    queryFn: () => api.get<{ visitors: Visitor[] }>(`/api/visitors/search?q=${encodeURIComponent(debounced)}`),
    enabled: isOpen && debounced.length >= 2,
    staleTime: 30_000,
  });

  const logVisit = useMutation({
    mutationFn: (visitorId: number) =>
      api.post(`/api/visitors/${visitorId}/visits`, { visitDate: service.serviceDate, serviceId: service.id }),
    onSuccess: (response) => {
      toast.success(response.message ?? 'Visit recorded.');
      onSaved();
    },
    onError: (err) => toast.error('Could not record the visit', err instanceof ApiError ? err.message : undefined),
  });

  const results = (data?.visitors ?? []).filter((v) => !alreadyLogged.has(v.id));

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Returning visitor"
      description="Find someone who has visited before and mark them as present today."
      size="sm"
      footer={<Button variant="outline" onClick={onClose}>Done</Button>}
    >
      <Input
        label="Search visitors"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        placeholder="Name or phone number"
        leftIcon={<Search className="h-4 w-4" aria-hidden />}
        autoComplete="off"
        data-autofocus
      />
      <ul className="mt-3 max-h-72 divide-y divide-slate-100 overflow-y-auto dark:divide-navy-800">
        {debounced.length < 2 ? (
          <li className="py-6 text-center text-sm text-slate-400">Type at least two letters.</li>
        ) : results.length === 0 ? (
          <li className="py-6 text-center text-sm text-slate-400">
            {isFetching ? 'Searching...' : 'No visitor matches. If they are new, add them as a first-time visitor.'}
          </li>
        ) : (
          results.map((v) => (
            <li key={v.id} className="flex items-center gap-3 py-2.5">
              <Avatar name={v.fullName} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">{v.fullName}</p>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {v.visitCount} visit(s), first came {formatDateShort(v.firstVisitDate)}
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => logVisit.mutate(v.id)} isLoading={logVisit.isPending && logVisit.variables === v.id}>
                Here today
              </Button>
            </li>
          ))
        )}
      </ul>
    </Modal>
  );
}
