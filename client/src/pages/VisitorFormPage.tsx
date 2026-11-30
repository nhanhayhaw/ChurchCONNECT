/**
 * Add or edit a visitor.
 *
 * Kept deliberately short: only the name and the date of the first visit are
 * required. The welcome team fills this in from a welcome card after the
 * service, and a form that demands a date of birth and an address at that
 * point is a form that does not get filled in.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Save, ArrowLeft, ChevronRight, Search, X } from 'lucide-react';
import { api, ApiError } from '@/api/client';
import { useToast } from '@/context/ToastContext';
import { useDebounced } from '@/hooks/useDebounced';
import {
  PageHeader, Button, Input, Select, Textarea, Checkbox, FormSection, LoadingState, ErrorState, Card,
} from '@/components/ui';
import { todayIso } from '@/utils/format';
import type { VisitorDetail } from '@/types';
import { VISITOR_STATUS_OPTIONS } from './VisitorsPage';

const GENDERS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
];

interface FormState {
  firstName: string;
  lastName: string;
  gender: string;
  dateOfBirth: string;
  phone: string;
  email: string;
  address: string;
  firstVisitDate: string;
  howHeard: string;
  invitedByMemberId: string;
  invitedByMemberName: string;
  invitedByName: string;
  churchElsewhere: string;
  wantsContact: boolean;
  prayerRequest: string;
  notes: string;
  assignedTo: string;
  nextFollowUpDate: string;
  status: string;
  closedReason: string;
}

const EMPTY: FormState = {
  firstName: '', lastName: '', gender: '', dateOfBirth: '', phone: '', email: '', address: '',
  firstVisitDate: todayIso(), howHeard: '', invitedByMemberId: '', invitedByMemberName: '', invitedByName: '',
  churchElsewhere: '', wantsContact: true, prayerRequest: '', notes: '', assignedTo: '', nextFollowUpDate: '',
  status: 'new', closedReason: '',
};

export default function VisitorFormPage() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);

  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['visitor', id],
    queryFn: () => api.get<{ visitor: VisitorDetail }>(`/api/visitors/${id}`),
    enabled: isEdit,
  });

  const { data: meta } = useQuery({
    queryKey: ['visitor-meta'],
    queryFn: () => api.get('/api/visitors/meta'),
    staleTime: Infinity,
  });

  const { data: officers } = useQuery({
    queryKey: ['visitor-officers'],
    queryFn: () => api.get('/api/visitors/officers'),
    staleTime: 300_000,
  });

  useEffect(() => {
    if (!data?.visitor) return;
    const v = data.visitor;
    setForm({
      firstName: v.firstName ?? '',
      lastName: v.lastName ?? '',
      gender: v.gender ?? '',
      dateOfBirth: v.dateOfBirth ?? '',
      phone: v.phone ?? '',
      email: v.email ?? '',
      address: v.address ?? '',
      firstVisitDate: v.firstVisitDate ?? todayIso(),
      howHeard: v.howHeard ?? '',
      invitedByMemberId: v.invitedByMemberId ? String(v.invitedByMemberId) : '',
      invitedByMemberName: v.invitedByMemberName ?? '',
      invitedByName: v.invitedByName ?? '',
      churchElsewhere: v.churchElsewhere ?? '',
      wantsContact: v.wantsContact,
      prayerRequest: v.prayerRequest ?? '',
      notes: v.notes ?? '',
      assignedTo: v.assignedToId ? String(v.assignedToId) : '',
      nextFollowUpDate: v.nextFollowUpDate ?? '',
      status: v.status,
      closedReason: v.closedReason ?? '',
    });
  }, [data]);

  const set = (key: keyof FormState) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
  ) => {
    setForm((prev) => ({ ...prev, [key]: e.target.value }));
    setErrors((prev) => (prev[key] ? { ...prev, [key]: '' } : prev));
  };

  const validate = (): boolean => {
    const next: Record<string, string> = {};
    if (form.firstName.trim().length < 2) next.firstName = 'Please enter the first name.';
    if (form.lastName.trim().length < 2) next.lastName = 'Please enter the last name.';
    if (!form.firstVisitDate) next.firstVisitDate = 'Please enter the date of the first visit.';
    if (form.firstVisitDate && form.firstVisitDate > todayIso()) next.firstVisitDate = 'The visit date cannot be in the future.';
    if (form.dateOfBirth && form.dateOfBirth > todayIso()) next.dateOfBirth = 'Date of birth cannot be in the future.';
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email)) next.email = 'Please enter a valid email address.';
    if (form.phone && !/^[+]?[0-9\s()-]{7,20}$/.test(form.phone)) next.phone = 'Please enter a valid phone number.';
    if (form.status === 'not_continuing' && !form.closedReason.trim()) next.closedReason = 'Please say briefly why this person is not continuing.';
    setErrors(next);
    if (Object.keys(next).length > 0) {
      const firstKey = Object.keys(next)[0]!;
      const element = formRef.current?.querySelector<HTMLElement>(`[name="${firstKey}"]`);
      element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      element?.focus({ preventScroll: true });
      return false;
    }
    return true;
  };

  const save = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = {
        firstName: form.firstName,
        lastName: form.lastName,
        gender: form.gender || null,
        dateOfBirth: form.dateOfBirth || null,
        phone: form.phone,
        email: form.email,
        address: form.address,
        firstVisitDate: form.firstVisitDate,
        howHeard: form.howHeard || null,
        invitedByMemberId: form.invitedByMemberId ? Number(form.invitedByMemberId) : null,
        invitedByName: form.invitedByName,
        churchElsewhere: form.churchElsewhere,
        wantsContact: form.wantsContact,
        prayerRequest: form.prayerRequest,
        notes: form.notes,
        assignedTo: form.assignedTo ? Number(form.assignedTo) : null,
        nextFollowUpDate: form.nextFollowUpDate || null,
      };
      if (isEdit) {
        if (form.status !== 'converted') payload.status = form.status;
        payload.closedReason = form.status === 'not_continuing' ? form.closedReason : '';
        return api.put<{ visitor: VisitorDetail; message: string }>(`/api/visitors/${id}`, payload);
      }
      return api.post<{ visitor: VisitorDetail; message: string }>('/api/visitors', payload);
    },
    onSuccess: (response) => {
      toast.success(response.message ?? 'Visitor saved.');
      queryClient.invalidateQueries({ queryKey: ['visitors'] });
      queryClient.invalidateQueries({ queryKey: ['visitor-summary'] });
      queryClient.invalidateQueries({ queryKey: ['visitor', String(response.visitor.id)] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      navigate(`/visitors/${response.visitor.id}`);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        if (err.fields) {
          setErrors(err.fields);
          const firstKey = Object.keys(err.fields)[0]!;
          formRef.current?.querySelector<HTMLElement>(`[name="${firstKey}"]`)?.focus();
        }
        toast.error('Could not save the visitor', err.message);
      } else {
        toast.error('Could not save the visitor', 'Please check your connection and try again.');
      }
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!validate()) {
      toast.warning('Please review the form', 'Some required information is missing or not valid.');
      return;
    }
    save.mutate();
  };

  if (isEdit && isLoading) return <LoadingState label="Loading visitor details..." />;
  if (isEdit && isError) {
    return (
      <Card>
        <ErrorState message={(error as Error)?.message} onRetry={() => navigate('/visitors')} />
      </Card>
    );
  }

  const isConverted = isEdit && data?.visitor.status === 'converted';
  const howHeardOptions = (meta?.howHeard ?? []).map((h: any) => ({ value: h.value, label: h.label }));

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate>
      <PageHeader
        breadcrumb={
          <nav className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400" aria-label="Breadcrumb">
            <Link to="/visitors" className="hover:underline">Visitors</Link>
            <ChevronRight className="h-3 w-3" aria-hidden />
            <span>{isEdit ? 'Edit' : 'Add'}</span>
          </nav>
        }
        title={isEdit ? `Edit ${data?.visitor.fullName ?? 'visitor'}` : 'Add a visitor'}
        description={
          isEdit
            ? 'Update what the welcome team knows about this visitor.'
            : 'Only the name and the date of the visit are required. Everything else can be filled in as you get to know them.'
        }
        actions={
          <>
            <Button variant="outline" onClick={() => navigate(-1)} leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Cancel
            </Button>
            <Button type="submit" isLoading={save.isPending} leftIcon={<Save className="h-4 w-4" />}>
              {isEdit ? 'Save changes' : 'Add visitor'}
            </Button>
          </>
        }
      />

      <div className="space-y-5">
        <FormSection title="Who came" description="As written on the welcome card.">
          <Input label="First name" name="firstName" value={form.firstName} onChange={set('firstName')} error={errors.firstName} required data-autofocus />
          <Input label="Last name" name="lastName" value={form.lastName} onChange={set('lastName')} error={errors.lastName} required />
          <Input label="Phone number" name="phone" type="tel" value={form.phone} onChange={set('phone')} error={errors.phone} placeholder="024 000 0000" />
          <Select label="Gender" name="gender" value={form.gender} onChange={set('gender')} options={GENDERS} placeholder="Not recorded" />
          <Input label="Email address" name="email" type="email" value={form.email} onChange={set('email')} error={errors.email} />
          <Input label="Date of birth" name="dateOfBirth" type="date" max={todayIso()} value={form.dateOfBirth} onChange={set('dateOfBirth')} error={errors.dateOfBirth} />
          <Textarea label="Area / address" name="address" value={form.address} onChange={set('address')} containerClassName="sm:col-span-2" rows={2} placeholder="Neighbourhood or landmark is enough for a visit." />
        </FormSection>

        <FormSection title="The visit" description="When they first came and how they found the church.">
          <Input
            label="Date of first visit"
            name="firstVisitDate"
            type="date"
            max={todayIso()}
            value={form.firstVisitDate}
            onChange={set('firstVisitDate')}
            error={errors.firstVisitDate}
            required
            disabled={isEdit}
            hint={isEdit ? 'Add or remove visits from the visitor\'s profile.' : 'This is also logged as their first visit.'}
          />
          <Select label="How did they hear about us?" name="howHeard" value={form.howHeard} onChange={set('howHeard')} options={howHeardOptions} placeholder="Not recorded" />
          <MemberPicker
            label="Invited by (a member)"
            value={form.invitedByMemberId}
            displayName={form.invitedByMemberName}
            onChange={(memberId, name) =>
              setForm((prev) => ({ ...prev, invitedByMemberId: memberId, invitedByMemberName: name }))
            }
          />
          <Input label="Invited by (not a member)" name="invitedByName" value={form.invitedByName} onChange={set('invitedByName')} placeholder="A friend, a colleague..." hint="Use this when the person who brought them is not on the register." />
          <Input label="Worships elsewhere?" name="churchElsewhere" value={form.churchElsewhere} onChange={set('churchElsewhere')} placeholder="Name of their home church, if any" containerClassName="sm:col-span-2" />
          <Textarea label="Prayer request" name="prayerRequest" value={form.prayerRequest} onChange={set('prayerRequest')} containerClassName="sm:col-span-2" rows={2} />
        </FormSection>

        <FormSection title="Welcome follow-up" description="Who looks after this visitor, and when.">
          <div className="sm:col-span-2">
            <Checkbox
              label="Happy to be contacted"
              description="Untick if the visitor asked not to be called or visited. They will not appear in 'needs attention'."
              checked={form.wantsContact}
              onChange={(e) => setForm((prev) => ({ ...prev, wantsContact: e.target.checked }))}
            />
          </div>
          <Select
            label="Assigned to"
            name="assignedTo"
            value={form.assignedTo}
            onChange={set('assignedTo')}
            placeholder="Unassigned"
            options={(officers?.officers ?? []).map((o: any) => ({ value: o.id, label: o.fullName }))}
          />
          <Input label="Next contact by" name="nextFollowUpDate" type="date" value={form.nextFollowUpDate} onChange={set('nextFollowUpDate')} hint="A new visitor with no contact after a week is flagged automatically." />
          {isEdit && !isConverted && (
            <>
              <Select
                label="Status"
                name="status"
                value={form.status}
                onChange={set('status')}
                options={VISITOR_STATUS_OPTIONS.filter((o) => o.value !== 'converted')}
                hint="Use 'Make a member' on the profile when they join."
              />
              {form.status === 'not_continuing' && (
                <Input label="Why not continuing?" name="closedReason" value={form.closedReason} onChange={set('closedReason')} error={errors.closedReason} placeholder="e.g. Moved away, worships elsewhere, asked not to be contacted" required />
              )}
            </>
          )}
          <Textarea label="Notes" name="notes" value={form.notes} onChange={set('notes')} containerClassName="sm:col-span-2" rows={3} placeholder="Anything the welcome team should know. Visible to staff only." />
        </FormSection>

        <div className="flex flex-wrap justify-end gap-2 pb-4">
          <Button variant="outline" onClick={() => navigate(-1)}>Cancel</Button>
          <Button type="submit" isLoading={save.isPending} leftIcon={<Save className="h-4 w-4" />}>
            {isEdit ? 'Save changes' : 'Add visitor'}
          </Button>
        </div>
      </div>
    </form>
  );
}

/**
 * Type-ahead over the member register for "invited by". Picks a member id;
 * the display name is kept alongside so the field reads sensibly on edit.
 */
function MemberPicker({
  label,
  value,
  displayName,
  onChange,
}: {
  label: string;
  value: string;
  displayName: string;
  onChange: (memberId: string, name: string) => void;
}) {
  const [term, setTerm] = useState('');
  const debounced = useDebounced(term.trim(), 300);

  const { data } = useQuery({
    queryKey: ['member-search', debounced],
    queryFn: () => api.get(`/api/search?q=${encodeURIComponent(debounced)}`),
    enabled: debounced.length >= 2 && !value,
    staleTime: 60_000,
  });

  if (value) {
    return (
      <div>
        <span className="cc-label">{label}</span>
        <div className="flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm dark:border-navy-700 dark:bg-navy-950/40">
          <span className="min-w-0 flex-1 truncate text-slate-900 dark:text-slate-100">{displayName || `Member #${value}`}</span>
          <button
            type="button"
            onClick={() => { onChange('', ''); setTerm(''); }}
            className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-navy-800"
            aria-label="Clear the inviting member"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>
    );
  }

  const results: any[] = data?.members ?? [];

  return (
    <div className="relative">
      <Input
        label={label}
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        placeholder="Start typing a member's name"
        leftIcon={<Search className="h-4 w-4" aria-hidden />}
        autoComplete="off"
      />
      {debounced.length >= 2 && results.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-navy-700 dark:bg-navy-900">
          {results.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => { onChange(String(m.id), m.fullName); setTerm(''); }}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-navy-800"
              >
                <span className="truncate text-slate-900 dark:text-slate-100">{m.fullName}</span>
                <span className="shrink-0 text-xs text-slate-400">{m.memberCode}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
