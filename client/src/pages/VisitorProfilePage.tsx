/**
 * Visitor profile: who they are, every visit, every contact, and the door
 * into membership.
 */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ChevronRight, ArrowLeft, Pencil, Trash2, Phone, Mail, MessageSquarePlus, CalendarPlus,
  UserCheck, HeartHandshake, Clock, Footprints,
} from 'lucide-react';
import { api, ApiError } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import {
  PageHeader, Card, CardHeader, Button, Select, Input, Textarea, Avatar, Badge, VisitorStatusBadge,
  EmptyState, ErrorState, LoadingState, Modal, ConfirmDialog,
} from '@/components/ui';
import { formatDate, formatDateShort, formatDateTime, formatRelative, titleCase, todayIso, addDaysIso } from '@/utils/format';
import type { VisitorDetail, VisitorVisit, VisitorContact } from '@/types';
import { VISITOR_STATUS_OPTIONS } from './VisitorsPage';

const CONTACT_METHODS = [
  { value: 'phone', label: 'Phone call' },
  { value: 'sms', label: 'SMS' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'visit', label: 'Home visit' },
  { value: 'in_person', label: 'Spoke in person' },
  { value: 'email', label: 'Email' },
  { value: 'other', label: 'Other' },
];

type Detail = { visitor: VisitorDetail; visits: VisitorVisit[]; contacts: VisitorContact[] };

export default function VisitorProfilePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { can } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [isContactOpen, setIsContactOpen] = useState(false);
  const [isVisitOpen, setIsVisitOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['visitor', id],
    queryFn: () => api.get<Detail>(`/api/visitors/${id}`),
    enabled: Boolean(id),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['visitor', id] });
    queryClient.invalidateQueries({ queryKey: ['visitors'] });
    queryClient.invalidateQueries({ queryKey: ['visitor-summary'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const remove = useMutation({
    mutationFn: () => api.delete(`/api/visitors/${id}`),
    onSuccess: (response) => {
      toast.success(response.message ?? 'Visitor removed.');
      invalidate();
      navigate('/visitors');
    },
    onError: (err) => toast.error('Could not remove the visitor', err instanceof ApiError ? err.message : undefined),
  });

  const removeVisit = useMutation({
    mutationFn: (visitId: number) => api.delete(`/api/visitors/${id}/visits/${visitId}`),
    onSuccess: (response) => {
      toast.success(response.message ?? 'Visit removed.');
      invalidate();
    },
    onError: (err) => toast.error('Could not remove the visit', err instanceof ApiError ? err.message : undefined),
  });

  if (isLoading) return <LoadingState label="Loading the visitor..." />;
  if (isError || !data) {
    return (
      <Card>
        <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
      </Card>
    );
  }

  const { visitor, visits, contacts } = data;
  const canManage = can('visitors:manage');
  const canConvert = canManage && can('members:create') && visitor.status !== 'converted';
  const isOpen = ['new', 'following_up', 'returning'].includes(visitor.status);

  return (
    <>
      <PageHeader
        breadcrumb={
          <nav className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400" aria-label="Breadcrumb">
            <Link to="/visitors" className="hover:underline">Visitors</Link>
            <ChevronRight className="h-3 w-3" aria-hidden />
            <span className="truncate">{visitor.fullName}</span>
          </nav>
        }
        title={visitor.fullName}
        description={`First visited ${formatDate(visitor.firstVisitDate)} - ${visitor.visitCount} visit(s) recorded.`}
        actions={
          <>
            <Button variant="outline" onClick={() => navigate('/visitors')} leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Back
            </Button>
            {canManage && (
              <Button variant="outline" onClick={() => navigate(`/visitors/${id}/edit`)} leftIcon={<Pencil className="h-4 w-4" />}>
                Edit
              </Button>
            )}
            {canManage && isOpen && (
              <Button variant="outline" onClick={() => setIsVisitOpen(true)} leftIcon={<CalendarPlus className="h-4 w-4" />}>
                Log a visit
              </Button>
            )}
            {canManage && visitor.status !== 'converted' && (
              <Button variant="outline" onClick={() => setIsContactOpen(true)} leftIcon={<MessageSquarePlus className="h-4 w-4" />}>
                Record contact
              </Button>
            )}
            {canConvert && (
              <Button onClick={() => setConvertOpen(true)} leftIcon={<UserCheck className="h-4 w-4" />}>
                Make a member
              </Button>
            )}
          </>
        }
      />

      {visitor.status === 'converted' && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-800/60 dark:bg-emerald-900/20">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
            <HeartHandshake className="h-5 w-5" aria-hidden />
          </span>
          <p className="min-w-0 flex-1 text-sm text-emerald-900 dark:text-emerald-200">
            <strong>{visitor.firstName} is now a member</strong>
            {visitor.convertedAt ? ` since ${formatDateShort(visitor.convertedAt)}` : ''}.
            {visitor.convertedMemberCode ? ` Member ID ${visitor.convertedMemberCode}.` : ''}
          </p>
          {visitor.convertedMemberId && (
            <Button size="sm" variant="outline" onClick={() => navigate(`/members/${visitor.convertedMemberId}`)}>
              Open member profile
            </Button>
          )}
        </div>
      )}

      {visitor.needsAttention && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-800/60 dark:bg-amber-900/20">
          <Clock className="h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
          <p className="min-w-0 flex-1 text-sm text-amber-900 dark:text-amber-200">
            {visitor.lastContactAt
              ? 'The planned contact date has passed. Reach out and record what happened.'
              : `Nobody has reached out to ${visitor.firstName} yet. A call in the first week makes the difference.`}
          </p>
          {canManage && (
            <Button size="sm" onClick={() => setIsContactOpen(true)}>Record contact</Button>
          )}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        {/* --- Summary ------------------------------------------------------- */}
        <Card className="lg:col-span-1">
          <div className="p-5">
            <div className="flex items-center gap-3">
              <Avatar name={visitor.fullName} size="lg" />
              <div className="min-w-0">
                <p className="truncate font-semibold text-slate-900 dark:text-slate-100">{visitor.fullName}</p>
                <div className="mt-1"><VisitorStatusBadge status={visitor.status} label={visitor.statusLabel} /></div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {visitor.phone && (
                <a href={`tel:${visitor.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-navy-700 hover:bg-navy-50 dark:border-navy-700 dark:text-navy-200 dark:hover:bg-navy-800">
                  <Phone className="h-3.5 w-3.5" aria-hidden />{visitor.phone}
                </a>
              )}
              {visitor.email && (
                <a href={`mailto:${visitor.email}`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-navy-700 hover:bg-navy-50 dark:border-navy-700 dark:text-navy-200 dark:hover:bg-navy-800">
                  <Mail className="h-3.5 w-3.5" aria-hidden />{visitor.email}
                </a>
              )}
              {!visitor.wantsContact && <Badge tone="slate">Asked not to be contacted</Badge>}
            </div>

            <dl className="mt-5">
              <Row label="Gender" value={visitor.gender ? titleCase(visitor.gender) : 'Not recorded'} />
              <Row label="Age" value={visitor.age != null ? `${visitor.age} (${formatDate(visitor.dateOfBirth)})` : 'Not recorded'} />
              <Row label="Area" value={visitor.address ?? 'Not recorded'} />
              <Row label="First visit" value={formatDate(visitor.firstVisitDate)} />
              <Row label="Last visit" value={visitor.lastVisitDate ? formatDate(visitor.lastVisitDate) : '-'} />
              <Row label="Heard about us" value={visitor.howHeard ? titleCase(visitor.howHeard) : 'Not recorded'} />
              <Row
                label="Invited by"
                value={
                  visitor.invitedByMemberId ? (
                    <Link to={`/members/${visitor.invitedByMemberId}`} className="hover:underline">{visitor.invitedByMemberName}</Link>
                  ) : (
                    visitor.invitedByName ?? '-'
                  )
                }
              />
              {visitor.churchElsewhere && <Row label="Worships at" value={visitor.churchElsewhere} />}
              <Row label="Assigned to" value={visitor.assignedToName ?? 'Unassigned'} />
              <Row label="Last contact" value={visitor.lastContactAt ? formatRelative(visitor.lastContactAt) : 'No contact yet'} />
              <Row
                label="Next contact"
                value={
                  visitor.nextFollowUpDate ? (
                    <span className={visitor.isOverdue ? 'text-red-600 dark:text-red-400' : undefined}>
                      {formatDate(visitor.nextFollowUpDate)}{visitor.isOverdue && ' (overdue)'}
                    </span>
                  ) : 'Not scheduled'
                }
              />
              {visitor.closedReason && <Row label="Not continuing" value={visitor.closedReason} />}
            </dl>

            {visitor.prayerRequest && (
              <div className="mt-4 rounded-lg bg-slate-50 p-3 dark:bg-navy-950/40">
                <p className="text-2xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Prayer request</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-300">{visitor.prayerRequest}</p>
              </div>
            )}
            {visitor.notes && (
              <div className="mt-3 rounded-lg bg-slate-50 p-3 dark:bg-navy-950/40">
                <p className="text-2xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Notes</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-300">{visitor.notes}</p>
              </div>
            )}

            {canManage && (
              <div className="mt-5 border-t border-slate-100 pt-4 dark:border-navy-800">
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)} leftIcon={<Trash2 className="h-4 w-4" />}>
                  Remove visitor
                </Button>
              </div>
            )}
          </div>
        </Card>

        <div className="space-y-5 lg:col-span-2">
          {/* --- Visits ------------------------------------------------------ */}
          <Card>
            <CardHeader
              title="Visits"
              description="Every time this visitor has been with us."
              action={
                canManage && isOpen && (
                  <Button size="sm" variant="outline" onClick={() => setIsVisitOpen(true)} leftIcon={<CalendarPlus className="h-4 w-4" />}>
                    Log a visit
                  </Button>
                )
              }
            />
            {visits.length === 0 ? (
              <EmptyState icon={<Footprints className="h-6 w-6" aria-hidden />} title="No visits recorded" />
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-navy-800">
                {visits.map((visit) => (
                  <li key={visit.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <span className="tabular w-28 shrink-0 text-sm font-medium text-slate-900 dark:text-slate-100">
                      {formatDateShort(visit.visitDate)}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm text-slate-600 dark:text-slate-300">
                      {visit.serviceId ? (
                        <Link to={`/attendance/services/${visit.serviceId}`} className="hover:underline">
                          {visit.serviceTitle ?? titleCase(visit.serviceType)}
                        </Link>
                      ) : (
                        <span className="text-slate-400">Logged by hand</span>
                      )}
                      {visit.notes && <span className="ml-2 text-xs text-slate-400">{visit.notes}</span>}
                    </span>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => removeVisit.mutate(visit.id)}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20"
                        aria-label={`Remove the visit on ${formatDateShort(visit.visitDate)}`}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* --- Contacts ---------------------------------------------------- */}
          <Card>
            <CardHeader
              title="Contact history"
              description="Every call, message and visit from the welcome team, newest first."
              action={
                canManage && visitor.status !== 'converted' && (
                  <Button size="sm" variant="outline" onClick={() => setIsContactOpen(true)} leftIcon={<MessageSquarePlus className="h-4 w-4" />}>
                    Record contact
                  </Button>
                )
              }
            />
            {contacts.length === 0 ? (
              <EmptyState
                icon={<MessageSquarePlus className="h-6 w-6" aria-hidden />}
                title="No contact recorded yet"
                description="Once someone reaches out, record what was said so the next person knows where things stand."
                action={canManage && visitor.status !== 'converted' && <Button onClick={() => setIsContactOpen(true)}>Record the first contact</Button>}
              />
            ) : (
              <ol className="divide-y divide-slate-100 dark:divide-navy-800">
                {contacts.map((note) => (
                  <li key={note.id} className="p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100">{note.author ?? 'System'}</span>
                      {note.contactMethod && <Badge tone="slate">{titleCase(note.contactMethod)}</Badge>}
                      {note.statusAtTime && <VisitorStatusBadge status={note.statusAtTime} />}
                      <span className="ml-auto text-xs text-slate-400">{formatDateTime(note.createdAt)}</span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-300">{note.note}</p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>

      <RecordContactDialog
        isOpen={isContactOpen}
        onClose={() => setIsContactOpen(false)}
        visitorId={Number(id)}
        currentStatus={visitor.status}
        onSaved={invalidate}
      />
      <LogVisitDialog
        isOpen={isVisitOpen}
        onClose={() => setIsVisitOpen(false)}
        visitorId={Number(id)}
        onSaved={invalidate}
      />

      <ConfirmDialog
        isOpen={convertOpen}
        onClose={() => setConvertOpen(false)}
        onConfirm={() => navigate(`/members/new?fromVisitor=${id}`)}
        tone="primary"
        title={`Welcome ${visitor.firstName} into membership?`}
        confirmLabel="Continue to registration"
        message={
          <>
            <p>
              The member registration form opens with everything already known about {visitor.firstName} filled in.
              Add the remaining details and save.
            </p>
            <p className="mt-2 text-xs">
              The visitor record is then marked as converted and linked to the new member, and the visit history is
              kept on the member's notes. This visitor will no longer appear in the welcome pipeline.
            </p>
          </>
        }
      />

      <ConfirmDialog
        isOpen={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => remove.mutate()}
        isLoading={remove.isPending}
        title={`Remove ${visitor.fullName} from the visitor list?`}
        confirmLabel="Remove"
        message="The record is hidden from every list but is kept for the audit trail. Use 'Not continuing' instead if the person simply chose not to come back."
      />
    </>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 py-2.5 last:border-b-0 dark:border-navy-800">
      <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="text-right text-sm font-medium text-slate-900 dark:text-slate-100">{value}</dd>
    </div>
  );
}

export function RecordContactDialog({
  isOpen,
  onClose,
  visitorId,
  currentStatus,
  onSaved,
}: {
  isOpen: boolean;
  onClose: () => void;
  visitorId: number;
  currentStatus: string;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [contactMethod, setContactMethod] = useState('phone');
  const [newStatus, setNewStatus] = useState(currentStatus === 'new' ? 'following_up' : currentStatus);
  const [nextDate, setNextDate] = useState(addDaysIso(todayIso(), 7));
  const [closedReason, setClosedReason] = useState('');
  const [error, setError] = useState('');

  const submit = useMutation({
    mutationFn: () =>
      api.post(`/api/visitors/${visitorId}/contacts`, {
        note: note.trim(),
        contactMethod,
        newStatus,
        nextFollowUpDate: newStatus === 'not_continuing' ? null : nextDate || null,
        closedReason: newStatus === 'not_continuing' ? closedReason : '',
      }),
    onSuccess: (response) => {
      toast.success(response.message ?? 'Contact saved.');
      onSaved();
      setNote('');
      setClosedReason('');
      onClose();
    },
    onError: (err) => toast.error('Could not save the contact', err instanceof ApiError ? err.message : undefined),
  });

  const onSubmit = () => {
    if (note.trim().length < 3) {
      setError('Please write a short note about what happened.');
      return;
    }
    setError('');
    submit.mutate();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Record a contact"
      description="What happened when you reached out?"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submit.isPending}>Cancel</Button>
          <Button onClick={onSubmit} isLoading={submit.isPending}>Save</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Textarea
          label="What happened?"
          value={note}
          onChange={(e) => { setNote(e.target.value); if (error) setError(''); }}
          error={error}
          rows={4}
          required
          data-autofocus
          placeholder="e.g. Called to say thank you for coming. She enjoyed the service and plans to come again on Sunday."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="How did you make contact?" value={contactMethod} onChange={(e) => setContactMethod(e.target.value)} options={CONTACT_METHODS} />
          <Select
            label="Where do things stand now?"
            value={newStatus}
            onChange={(e) => setNewStatus(e.target.value)}
            options={VISITOR_STATUS_OPTIONS.filter((o) => o.value !== 'converted')}
          />
        </div>
        {newStatus === 'not_continuing' ? (
          <Input label="Why not continuing?" value={closedReason} onChange={(e) => setClosedReason(e.target.value)} placeholder="e.g. Worships elsewhere, moved away, asked not to be contacted" />
        ) : (
          <Input label="Next contact by" type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} hint="Keeps this visitor on the welcome team's radar." />
        )}
      </div>
    </Modal>
  );
}

export function LogVisitDialog({
  isOpen,
  onClose,
  visitorId,
  onSaved,
}: {
  isOpen: boolean;
  onClose: () => void;
  visitorId: number;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [visitDate, setVisitDate] = useState(todayIso());
  const [notes, setNotes] = useState('');

  const submit = useMutation({
    mutationFn: () => api.post(`/api/visitors/${visitorId}/visits`, { visitDate, notes }),
    onSuccess: (response) => {
      toast.success(response.message ?? 'Visit recorded.');
      onSaved();
      setNotes('');
      onClose();
    },
    onError: (err) => toast.error('Could not record the visit', err instanceof ApiError ? err.message : undefined),
  });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Log a visit"
      description="Visits taken on the Record Attendance screen are logged automatically; use this for one that was missed."
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submit.isPending}>Cancel</Button>
          <Button onClick={() => submit.mutate()} isLoading={submit.isPending}>Save visit</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input label="Date of visit" type="date" max={todayIso()} value={visitDate} onChange={(e) => setVisitDate(e.target.value)} required data-autofocus />
        <Input label="Note" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Came with her sister" />
      </div>
    </Modal>
  );
}
