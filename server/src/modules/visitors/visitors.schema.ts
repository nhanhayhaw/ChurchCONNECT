/**
 * Visitor validation schemas.
 *
 * Deliberately lighter than the member schema: a visitor is captured at the
 * door in under a minute, so only a name and the date of the visit are
 * required. Everything else is filled in during follow-up.
 */
import { z } from 'zod';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Please use the date picker to choose a valid date.');

const phone = z
  .string()
  .trim()
  .regex(/^[+]?[0-9\s()-]{7,20}$/, 'Please enter a valid phone number.');

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Please keep this under ${max} characters.`)
    .optional()
    .or(z.literal(''))
    .transform((v) => (v ? v : null));

export const VISITOR_STATUSES = ['new', 'following_up', 'returning', 'converted', 'not_continuing'] as const;
export const HOW_HEARD = ['invited_by_member', 'walk_in', 'outreach', 'social_media', 'online', 'family', 'other'] as const;
export const CONTACT_METHODS = ['phone', 'sms', 'whatsapp', 'visit', 'email', 'in_person', 'other'] as const;

const visitorFields = z.object({
  firstName: z.string().trim().min(2, 'First name is required.').max(80),
  lastName: z.string().trim().min(2, 'Last name is required.').max(80),
  gender: z.enum(['male', 'female']).optional().nullable().or(z.literal('')).transform((v) => (v ? v : null)),
  dateOfBirth: isoDate.optional().nullable().or(z.literal('')).transform((v) => (v ? v : null)),
  phone: phone.optional().or(z.literal('')).transform((v) => (v ? v : null)),
  email: z
    .string()
    .trim()
    .email('Please enter a valid email address.')
    .optional()
    .or(z.literal(''))
    .transform((v) => (v ? v.toLowerCase() : null)),
  address: optionalText(500),

  firstVisitDate: isoDate,
  howHeard: z.enum(HOW_HEARD).optional().nullable().or(z.literal('')).transform((v) => (v ? v : null)),
  invitedByMemberId: z.coerce.number().int().positive().optional().nullable(),
  invitedByName: optionalText(120),
  churchElsewhere: optionalText(160),
  wantsContact: z.boolean().default(true),
  prayerRequest: optionalText(2000),
  notes: optionalText(2000),

  assignedTo: z.coerce.number().int().positive().optional().nullable(),
  nextFollowUpDate: isoDate.optional().nullable().or(z.literal('')).transform((v) => (v ? v : null)),
});

const dobNotFuture = (d: { dateOfBirth?: string | null }) =>
  !d.dateOfBirth || d.dateOfBirth <= new Date().toISOString().slice(0, 10);
const visitNotFuture = (d: { firstVisitDate?: string }) =>
  !d.firstVisitDate || d.firstVisitDate <= new Date().toISOString().slice(0, 10);

export const visitorCreateSchema = visitorFields
  .extend({
    /** When captured from the Record Attendance screen, the first visit is tied to that register. */
    serviceId: z.coerce.number().int().positive().optional().nullable(),
  })
  .refine(dobNotFuture, { message: 'Date of birth cannot be in the future.', path: ['dateOfBirth'] })
  .refine(visitNotFuture, { message: 'The visit date cannot be in the future.', path: ['firstVisitDate'] });

export const visitorUpdateSchema = visitorFields
  .partial()
  .extend({
    status: z.enum(VISITOR_STATUSES).optional(),
    closedReason: optionalText(200),
  })
  .refine(dobNotFuture, { message: 'Date of birth cannot be in the future.', path: ['dateOfBirth'] })
  .refine(visitNotFuture, { message: 'The visit date cannot be in the future.', path: ['firstVisitDate'] });

export const visitorListQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(200).optional(),
  search: z.string().trim().max(120).optional(),
  status: z.enum([...VISITOR_STATUSES, 'all']).optional(),
  /** open = everyone still in the pipeline (not converted, not closed). */
  scope: z.enum(['open', 'attention', 'all']).optional(),
  assignedTo: z.coerce.number().int().positive().optional(),
  serviceId: z.coerce.number().int().positive().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  sortBy: z.enum(['name', 'firstVisit', 'lastVisit', 'visits', 'status', 'nextDate']).optional(),
  sortDir: z.enum(['asc', 'desc']).optional(),
});

export const visitSchema = z.object({
  visitDate: isoDate.refine((d) => d <= new Date().toISOString().slice(0, 10), 'The visit date cannot be in the future.'),
  serviceId: z.coerce.number().int().positive().optional().nullable(),
  notes: optionalText(500),
});

export const contactSchema = z.object({
  note: z.string().trim().min(3, 'Please write a short note about the contact.').max(2000),
  contactMethod: z.enum(CONTACT_METHODS).optional().nullable(),
  newStatus: z.enum(VISITOR_STATUSES).optional().nullable(),
  nextFollowUpDate: isoDate.optional().nullable().or(z.literal('')).transform((v) => (v ? v : null)),
  closedReason: optionalText(200),
});

export type VisitorCreateInput = z.infer<typeof visitorCreateSchema>;
export type VisitorUpdateInput = z.infer<typeof visitorUpdateSchema>;
export type VisitorListQuery = z.infer<typeof visitorListQuerySchema>;
export type VisitInput = z.infer<typeof visitSchema>;
export type ContactInput = z.infer<typeof contactSchema>;
