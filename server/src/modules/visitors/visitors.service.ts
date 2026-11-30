/**
 * Visitor data access.
 *
 * The lifecycle is a funnel, and the status field is where a person stands in
 * it:
 *
 *   new            captured, nobody has reached out yet
 *   following_up   someone has made contact
 *   returning      has come back at least once since the first visit
 *   converted      a member record was created from this visitor
 *   not_continuing asked not to be contacted, moved away, or never responded
 *
 * The first three move automatically from what is recorded (a note moves
 * "new" to "following_up", a second visit moves either to "returning"); the
 * last two are decisions a person makes.
 */
import { query, queryOne, tx } from '../../config/db.js';
import { notFound, badRequest } from '../../utils/errors.js';
import { paginate, safeSort, type Paginated } from '../../utils/http.js';
import { ageOn, today, addDays } from '../../utils/dates.js';
import { insertMember } from '../members/members.service.js';
import type { MemberCreateInput } from '../members/members.schema.js';
import type {
  VisitorCreateInput, VisitorUpdateInput, VisitorListQuery, VisitInput, ContactInput,
} from './visitors.schema.js';

export const VISITOR_STATUSES = [
  { value: 'new', label: 'New', tone: 'amber' },
  { value: 'following_up', label: 'Being followed up', tone: 'sky' },
  { value: 'returning', label: 'Returning', tone: 'emerald' },
  { value: 'converted', label: 'Became a member', tone: 'navy' },
  { value: 'not_continuing', label: 'Not continuing', tone: 'slate' },
] as const;

export const HOW_HEARD_OPTIONS = [
  { value: 'invited_by_member', label: 'Invited by a member' },
  { value: 'family', label: 'Family or friend' },
  { value: 'walk_in', label: 'Walked in / passing by' },
  { value: 'outreach', label: 'Outreach or crusade' },
  { value: 'social_media', label: 'Social media' },
  { value: 'online', label: 'Website or online service' },
  { value: 'other', label: 'Other' },
] as const;

/** Still in the pipeline: not yet a member, not closed. */
const OPEN_STATUSES = "('new','following_up','returning')";

/** Days without any contact after which a new visitor needs attention. */
export const ATTENTION_AFTER_DAYS = 7;

export interface VisitorRow {
  id: number;
  firstName: string;
  lastName: string;
  fullName: string;
  gender: 'male' | 'female' | null;
  dateOfBirth: string | null;
  age: number | null;
  phone: string | null;
  email: string | null;
  firstVisitDate: string;
  lastVisitDate: string | null;
  visitCount: number;
  howHeard: string | null;
  invitedByMemberId: number | null;
  invitedByMemberName: string | null;
  invitedByName: string | null;
  wantsContact: boolean;
  status: string;
  statusLabel: string;
  assignedToId: number | null;
  assignedToName: string | null;
  nextFollowUpDate: string | null;
  lastContactAt: string | null;
  contactCount: number;
  needsAttention: boolean;
  isOverdue: boolean;
  convertedMemberId: number | null;
  convertedMemberCode: string | null;
  convertedAt: string | null;
  createdAt: string;
}

const SORT_COLUMNS: Record<string, string> = {
  name: 'v.last_name',
  firstVisit: 'v.first_visit_date',
  lastVisit: 'last_visit_date',
  visits: 'visit_count',
  status: 'v.status',
  nextDate: 'v.next_follow_up_date',
};

export function statusLabel(status: string): string {
  return VISITOR_STATUSES.find((s) => s.value === status)?.label ?? status;
}

/**
 * "Needs attention" is computed on read rather than stored: a visitor who
 * wants contact, is still in the pipeline, and has had no contact for a week
 * since arriving (or has a next-contact date that has passed).
 */
const ATTENTION_SQL = `(
  v.status IN ${OPEN_STATUSES}
  AND v.wants_contact
  AND (
    (v.next_follow_up_date IS NOT NULL AND v.next_follow_up_date < CURRENT_DATE)
    OR (v.last_contact_at IS NULL AND v.first_visit_date <= CURRENT_DATE - ${ATTENTION_AFTER_DAYS})
  )
)`;

const BASE_SELECT = `
  SELECT v.*,
         im.first_name AS inviter_first, im.last_name AS inviter_last,
         u.full_name AS assigned_to_name,
         cm.member_code AS converted_member_code,
         (SELECT COUNT(*)::int FROM visitor_visits x WHERE x.visitor_id = v.id) AS visit_count,
         (SELECT MAX(x.visit_date) FROM visitor_visits x WHERE x.visitor_id = v.id) AS last_visit_date,
         (SELECT COUNT(*)::int FROM visitor_contacts c WHERE c.visitor_id = v.id) AS contact_count,
         ${ATTENTION_SQL} AS needs_attention
    FROM visitors v
    LEFT JOIN members im ON im.id = v.invited_by_member_id
    LEFT JOIN members cm ON cm.id = v.converted_member_id
    LEFT JOIN users u    ON u.id = v.assigned_to
`;

function mapRow(r: any): VisitorRow {
  const isOpen = ['new', 'following_up', 'returning'].includes(r.status);
  return {
    id: r.id,
    firstName: r.first_name,
    lastName: r.last_name,
    fullName: `${r.first_name} ${r.last_name}`,
    gender: r.gender,
    dateOfBirth: r.date_of_birth,
    age: ageOn(r.date_of_birth),
    phone: r.phone,
    email: r.email,
    firstVisitDate: r.first_visit_date,
    lastVisitDate: r.last_visit_date,
    visitCount: r.visit_count,
    howHeard: r.how_heard,
    invitedByMemberId: r.invited_by_member_id,
    invitedByMemberName: r.inviter_first ? `${r.inviter_first} ${r.inviter_last}` : null,
    invitedByName: r.invited_by_name,
    wantsContact: r.wants_contact,
    status: r.status,
    statusLabel: statusLabel(r.status),
    assignedToId: r.assigned_to,
    assignedToName: r.assigned_to_name,
    nextFollowUpDate: r.next_follow_up_date,
    lastContactAt: r.last_contact_at,
    contactCount: r.contact_count,
    needsAttention: Boolean(r.needs_attention),
    isOverdue: isOpen && Boolean(r.next_follow_up_date) && r.next_follow_up_date < today(),
    convertedMemberId: r.converted_member_id,
    convertedMemberCode: r.converted_member_code,
    convertedAt: r.converted_at,
    createdAt: r.created_at,
  };
}

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------

export async function listVisitors(
  q: VisitorListQuery,
  opts: { page: number; pageSize: number; offset: number },
): Promise<Paginated<VisitorRow>> {
  const where: string[] = ['v.deleted_at IS NULL'];
  const params: unknown[] = [];

  if (q.status && q.status !== 'all') {
    params.push(q.status);
    where.push(`v.status = $${params.length}`);
  } else if (q.scope === 'attention') {
    where.push(ATTENTION_SQL);
  } else if (q.scope === 'open' || (!q.scope && !q.serviceId)) {
    where.push(`v.status IN ${OPEN_STATUSES}`);
  }

  if (q.assignedTo) {
    params.push(q.assignedTo);
    where.push(`v.assigned_to = $${params.length}`);
  }

  // Everyone logged as present at one particular service.
  if (q.serviceId) {
    params.push(q.serviceId);
    where.push(`EXISTS (SELECT 1 FROM visitor_visits x WHERE x.visitor_id = v.id AND x.service_id = $${params.length})`);
  }

  if (q.from) {
    params.push(q.from);
    where.push(`v.first_visit_date >= $${params.length}`);
  }
  if (q.to) {
    params.push(q.to);
    where.push(`v.first_visit_date <= $${params.length}`);
  }

  if (q.search) {
    params.push(`%${q.search.toLowerCase()}%`);
    const i = params.length;
    where.push(`(
      LOWER(v.first_name || ' ' || v.last_name) LIKE $${i}
      OR LOWER(v.last_name || ' ' || v.first_name) LIKE $${i}
      OR LOWER(COALESCE(v.email, '')) LIKE $${i}
      OR REPLACE(COALESCE(v.phone, ''), ' ', '') LIKE REPLACE($${i}, ' ', '')
    )`);
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;
  const orderSql = safeSort(q.sortBy, SORT_COLUMNS, 'firstVisit', q.sortDir ?? 'desc');

  const countRow = await queryOne<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM visitors v ${whereSql}`,
    params,
  );

  const { rows } = await query<any>(
    `${BASE_SELECT} ${whereSql}
     ORDER BY ${orderSql}, v.first_name ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, opts.pageSize, opts.offset],
  );

  return paginate(rows.map(mapRow), countRow?.total ?? 0, opts.page, opts.pageSize);
}

/** Every row matching the filters, for the Excel export. */
export async function exportVisitors(q: VisitorListQuery) {
  const result = await listVisitors(q, { page: 1, pageSize: 5000, offset: 0 });
  return result.data;
}

/** Name/phone lookup for "returning visitor" on the attendance screen. */
export async function searchVisitors(term: string, limit = 8, opts: { openOnly?: boolean } = { openOnly: true }) {
  const { rows } = await query<any>(
    `${BASE_SELECT}
      WHERE v.deleted_at IS NULL ${opts.openOnly === false ? '' : `AND v.status IN ${OPEN_STATUSES}`}
        AND (
          LOWER(v.first_name || ' ' || v.last_name) LIKE $1
          OR LOWER(v.last_name || ' ' || v.first_name) LIKE $1
          OR REPLACE(COALESCE(v.phone, ''), ' ', '') LIKE REPLACE($1, ' ', '')
        )
      ORDER BY last_visit_date DESC NULLS LAST, v.last_name
      LIMIT $2`,
    [`%${term.toLowerCase()}%`, limit],
  );
  return rows.map(mapRow);
}

// ---------------------------------------------------------------------------
// Read one
// ---------------------------------------------------------------------------

export async function getVisitor(id: number) {
  const row = await queryOne<any>(
    `${BASE_SELECT.replace('SELECT v.*,', 'SELECT v.*, cu.full_name AS created_by_name, uu.full_name AS updated_by_name,')}
       LEFT JOIN users cu ON cu.id = v.created_by
       LEFT JOIN users uu ON uu.id = v.updated_by
      WHERE v.id = $1 AND v.deleted_at IS NULL`,
    [id],
  );
  if (!row) throw notFound('That visitor record could not be found.');

  const [{ rows: visits }, { rows: contacts }] = await Promise.all([
    query<any>(
      `SELECT x.id, x.visit_date, x.service_id, x.notes, x.created_at,
              s.service_type, s.title AS service_title, u.full_name AS recorded_by
         FROM visitor_visits x
         LEFT JOIN attendance_services s ON s.id = x.service_id
         LEFT JOIN users u ON u.id = x.recorded_by
        WHERE x.visitor_id = $1
        ORDER BY x.visit_date DESC, x.id DESC`,
      [id],
    ),
    query<any>(
      `SELECT c.id, c.note, c.contact_method, c.status_at_time, c.created_at, u.full_name AS author
         FROM visitor_contacts c
         LEFT JOIN users u ON u.id = c.author_user_id
        WHERE c.visitor_id = $1
        ORDER BY c.created_at DESC`,
      [id],
    ),
  ]);

  return {
    visitor: {
      ...mapRow(row),
      address: row.address as string | null,
      churchElsewhere: row.church_elsewhere as string | null,
      prayerRequest: row.prayer_request as string | null,
      notes: row.notes as string | null,
      closedReason: row.closed_reason as string | null,
      createdByName: row.created_by_name as string | null,
      updatedByName: row.updated_by_name as string | null,
      updatedAt: row.updated_at as string,
    },
    visits: visits.map((x) => ({
      id: x.id,
      visitDate: x.visit_date,
      serviceId: x.service_id,
      serviceType: x.service_type,
      serviceTitle: x.service_title,
      notes: x.notes,
      recordedBy: x.recorded_by,
      createdAt: x.created_at,
    })),
    contacts: contacts.map((c) => ({
      id: c.id,
      note: c.note,
      contactMethod: c.contact_method,
      statusAtTime: c.status_at_time,
      author: c.author,
      createdAt: c.created_at,
    })),
  };
}

export type VisitorDetail = Awaited<ReturnType<typeof getVisitor>>;

// ---------------------------------------------------------------------------
// Create / update / delete
// ---------------------------------------------------------------------------

export async function createVisitor(input: VisitorCreateInput, userId: number): Promise<number> {
  if (input.serviceId) {
    const svc = await queryOne<{ service_date: string }>(
      `SELECT service_date FROM attendance_services WHERE id = $1`,
      [input.serviceId],
    );
    if (!svc) throw notFound('That service could not be found.');
  }

  return tx(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO visitors
         (first_name, last_name, gender, date_of_birth, phone, email, address,
          first_visit_date, how_heard, invited_by_member_id, invited_by_name, church_elsewhere,
          wants_contact, prayer_request, notes, assigned_to, next_follow_up_date, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       RETURNING id`,
      [
        input.firstName, input.lastName, input.gender ?? null, input.dateOfBirth ?? null,
        input.phone, input.email, input.address,
        input.firstVisitDate, input.howHeard ?? null, input.invitedByMemberId ?? null,
        input.invitedByName, input.churchElsewhere,
        input.wantsContact, input.prayerRequest, input.notes,
        input.assignedTo ?? null, input.nextFollowUpDate ?? null, userId,
      ],
    );
    const id = rows[0].id as number;

    // The first visit is a visit. Logging it here means the visit history and
    // the "visits" count are right from the start, not after a second entry.
    await client.query(
      `INSERT INTO visitor_visits (visitor_id, visit_date, service_id, recorded_by)
       VALUES ($1,$2,$3,$4)`,
      [id, input.firstVisitDate, input.serviceId ?? null, userId],
    );
    return id;
  });
}

const UPDATE_MAP: Record<string, string> = {
  firstName: 'first_name',
  lastName: 'last_name',
  gender: 'gender',
  dateOfBirth: 'date_of_birth',
  phone: 'phone',
  email: 'email',
  address: 'address',
  firstVisitDate: 'first_visit_date',
  howHeard: 'how_heard',
  invitedByMemberId: 'invited_by_member_id',
  invitedByName: 'invited_by_name',
  churchElsewhere: 'church_elsewhere',
  wantsContact: 'wants_contact',
  prayerRequest: 'prayer_request',
  notes: 'notes',
  assignedTo: 'assigned_to',
  nextFollowUpDate: 'next_follow_up_date',
  status: 'status',
  closedReason: 'closed_reason',
};

export async function updateVisitor(id: number, input: VisitorUpdateInput, userId: number): Promise<void> {
  const current = await queryOne<{ status: string }>(
    `SELECT status FROM visitors WHERE id = $1 AND deleted_at IS NULL`,
    [id],
  );
  if (!current) throw notFound('That visitor record could not be found.');
  if (current.status === 'converted' && input.status && input.status !== 'converted') {
    throw badRequest('This visitor has already become a member. Edit the member record instead.');
  }
  if (input.status === 'converted') {
    throw badRequest('Use "Make a member" to convert a visitor, so the member record is created properly.');
  }

  const sets: string[] = [];
  const params: unknown[] = [];

  // A reason only makes sense for "not continuing"; any other status clears
  // it, and the mapped assignment is skipped so the column is set once.
  const clearReason = Boolean(input.status) && input.status !== 'not_continuing';
  for (const [field, column] of Object.entries(UPDATE_MAP)) {
    if (field === 'closedReason' && clearReason) continue;
    const value = (input as any)[field];
    if (value === undefined) continue;
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  }
  if (clearReason) sets.push(`closed_reason = NULL`);
  if (sets.length === 0) throw badRequest('There is nothing to update.');

  params.push(userId);
  sets.push(`updated_by = $${params.length}`);
  params.push(id);

  const { rowCount } = await query(
    `UPDATE visitors SET ${sets.join(', ')} WHERE id = $${params.length} AND deleted_at IS NULL`,
    params,
  );
  if (rowCount === 0) throw notFound('That visitor record could not be found.');
}

export async function deleteVisitor(id: number, userId: number): Promise<void> {
  const { rowCount } = await query(
    `UPDATE visitors SET deleted_at = NOW(), updated_by = $2 WHERE id = $1 AND deleted_at IS NULL`,
    [id, userId],
  );
  if (rowCount === 0) throw notFound('That visitor record could not be found.');
}

// ---------------------------------------------------------------------------
// Visits
// ---------------------------------------------------------------------------

export async function addVisit(visitorId: number, input: VisitInput, userId: number): Promise<number> {
  return tx(async (client) => {
    const { rows: found } = await client.query(
      `SELECT status FROM visitors WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
      [visitorId],
    );
    if (!found[0]) throw notFound('That visitor record could not be found.');

    if (input.serviceId) {
      const { rows: svc } = await client.query(`SELECT id FROM attendance_services WHERE id = $1`, [input.serviceId]);
      if (!svc[0]) throw notFound('That service could not be found.');
    }

    const { rows } = await client.query(
      `INSERT INTO visitor_visits (visitor_id, visit_date, service_id, notes, recorded_by)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (visitor_id, visit_date, COALESCE(service_id, 0)) DO NOTHING
       RETURNING id`,
      [visitorId, input.visitDate, input.serviceId ?? null, input.notes ?? null, userId],
    );
    if (!rows[0]) throw badRequest('A visit on that date is already recorded for this visitor.');

    // A second visit turns a new or followed-up visitor into a returning one.
    // Converted and closed visitors keep their status: a closed visitor who
    // reappears is a decision for a person, not the database.
    if (['new', 'following_up'].includes(found[0].status)) {
      const { rows: count } = await client.query(
        `SELECT COUNT(*)::int AS n FROM visitor_visits WHERE visitor_id = $1`,
        [visitorId],
      );
      if (count[0].n >= 2) {
        await client.query(`UPDATE visitors SET status = 'returning', updated_by = $2 WHERE id = $1`, [visitorId, userId]);
      }
    }
    // An earlier first visit than the one recorded moves the start date back.
    await client.query(
      `UPDATE visitors SET first_visit_date = LEAST(first_visit_date, $2::date) WHERE id = $1`,
      [visitorId, input.visitDate],
    );
    return rows[0].id as number;
  });
}

export async function removeVisit(visitorId: number, visitId: number): Promise<void> {
  const { rowCount } = await query(
    `DELETE FROM visitor_visits WHERE id = $1 AND visitor_id = $2`,
    [visitId, visitorId],
  );
  if (rowCount === 0) throw notFound('That visit could not be found.');
}

// ---------------------------------------------------------------------------
// Contact notes
// ---------------------------------------------------------------------------

export async function addContact(visitorId: number, input: ContactInput, userId: number): Promise<void> {
  await tx(async (client) => {
    const { rows } = await client.query(
      `SELECT status FROM visitors WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
      [visitorId],
    );
    if (!rows[0]) throw notFound('That visitor record could not be found.');
    if (input.newStatus === 'converted') {
      throw badRequest('Use "Make a member" to convert a visitor, so the member record is created properly.');
    }

    // A first contact moves "new" along by itself; anything else is explicit.
    const nextStatus = input.newStatus ?? (rows[0].status === 'new' ? 'following_up' : rows[0].status);

    await client.query(
      `INSERT INTO visitor_contacts (visitor_id, author_user_id, note, contact_method, status_at_time)
       VALUES ($1,$2,$3,$4,$5)`,
      [visitorId, userId, input.note, input.contactMethod ?? null, nextStatus],
    );

    const sets = ['last_contact_at = NOW()', 'updated_by = $2', 'status = $3'];
    const params: unknown[] = [visitorId, userId, nextStatus];
    if (input.nextFollowUpDate !== undefined) {
      params.push(input.nextFollowUpDate);
      sets.push(`next_follow_up_date = $${params.length}`);
    }
    if (nextStatus === 'not_continuing') {
      params.push(input.closedReason ?? null);
      sets.push(`closed_reason = $${params.length}`);
      sets.push('next_follow_up_date = NULL');
    } else {
      sets.push('closed_reason = NULL');
    }
    await client.query(`UPDATE visitors SET ${sets.join(', ')} WHERE id = $1`, params);
  });
}

// ---------------------------------------------------------------------------
// Conversion
// ---------------------------------------------------------------------------

/**
 * Create the member record from a visitor, in one transaction: the member
 * is inserted, the visitor is marked converted and linked to it, and the
 * visitor's history is summarised in the member's notes so nothing is lost.
 */
export async function convertVisitor(
  visitorId: number,
  member: MemberCreateInput,
  userId: number,
): Promise<{ memberId: number; visitorName: string }> {
  return tx(async (client) => {
    const { rows } = await client.query(
      `SELECT v.*, (SELECT COUNT(*)::int FROM visitor_visits x WHERE x.visitor_id = v.id) AS visit_count
         FROM visitors v WHERE v.id = $1 AND v.deleted_at IS NULL FOR UPDATE`,
      [visitorId],
    );
    const v = rows[0];
    if (!v) throw notFound('That visitor record could not be found.');
    if (v.status === 'converted') throw badRequest('This visitor has already become a member.');

    const history =
      `Welcomed as a visitor on ${v.first_visit_date}` +
      ` (${v.visit_count} visit${v.visit_count === 1 ? '' : 's'} recorded before joining).` +
      (v.prayer_request ? ` Prayer request at first visit: ${v.prayer_request}` : '');
    const notes = [member.notes, history].filter(Boolean).join('\n\n');

    const memberId = await insertMember(client, { ...member, notes }, userId);

    await client.query(
      `UPDATE visitors
          SET status = 'converted', converted_member_id = $2, converted_at = NOW(),
              next_follow_up_date = NULL, closed_reason = NULL, updated_by = $3
        WHERE id = $1`,
      [visitorId, memberId, userId],
    );
    await client.query(
      `INSERT INTO visitor_contacts (visitor_id, author_user_id, note, contact_method, status_at_time)
       VALUES ($1,$2,$3,NULL,'converted')`,
      [visitorId, userId, 'Registered as a member of the church.'],
    );

    return { memberId, visitorName: `${v.first_name} ${v.last_name}` };
  });
}

// ---------------------------------------------------------------------------
// Dashboard / summary
// ---------------------------------------------------------------------------

export async function visitorSummary() {
  const row = await queryOne<any>(
    `SELECT
       COUNT(*) FILTER (WHERE status IN ${OPEN_STATUSES})::int AS open,
       COUNT(*) FILTER (WHERE status = 'new')::int AS new_status,
       COUNT(*) FILTER (WHERE status = 'following_up')::int AS following_up,
       COUNT(*) FILTER (WHERE status = 'returning')::int AS returning,
       COUNT(*) FILTER (WHERE status = 'not_continuing')::int AS not_continuing,
       COUNT(*) FILTER (WHERE first_visit_date >= date_trunc('month', CURRENT_DATE))::int AS new_this_month,
       COUNT(*) FILTER (WHERE first_visit_date >= CURRENT_DATE - interval '90 days')::int AS new_last_90_days,
       COUNT(*) FILTER (WHERE status = 'converted')::int AS converted_total,
       COUNT(*) FILTER (WHERE converted_at >= CURRENT_DATE - interval '90 days')::int AS converted_last_90_days,
       COUNT(*) FILTER (WHERE first_visit_date >= CURRENT_DATE - interval '90 days'
                          AND first_visit_date < CURRENT_DATE - interval '30 days')::int AS cohort_90_30,
       COUNT(*) FILTER (WHERE first_visit_date >= CURRENT_DATE - interval '90 days'
                          AND first_visit_date < CURRENT_DATE - interval '30 days'
                          AND status = 'converted')::int AS cohort_90_30_converted,
       COUNT(*) FILTER (WHERE ${ATTENTION_SQL})::int AS needs_attention
     FROM visitors v
     WHERE v.deleted_at IS NULL`,
  );
  const cohort = row?.cohort_90_30 ?? 0;
  return {
    open: row?.open ?? 0,
    new: row?.new_status ?? 0,
    followingUp: row?.following_up ?? 0,
    returning: row?.returning ?? 0,
    notContinuing: row?.not_continuing ?? 0,
    newThisMonth: row?.new_this_month ?? 0,
    newLast90Days: row?.new_last_90_days ?? 0,
    convertedTotal: row?.converted_total ?? 0,
    convertedLast90Days: row?.converted_last_90_days ?? 0,
    needsAttention: row?.needs_attention ?? 0,
    /**
     * Share of visitors who arrived 30 to 90 days ago and have since become
     * members. The last 30 days are left out because those people have not
     * had a fair chance to decide yet. Null when the cohort is empty.
     */
    conversionRate: cohort > 0 ? Math.round(((row?.cohort_90_30_converted ?? 0) / cohort) * 100) : null,
  };
}

/** First-time visitors per month, with how many of them went on to join. */
export async function visitorTrend(months = 6) {
  const { rows } = await query<any>(
    `WITH series AS (
       SELECT generate_series(
         date_trunc('month', CURRENT_DATE) - ($1::int - 1) * interval '1 month',
         date_trunc('month', CURRENT_DATE),
         interval '1 month'
       )::date AS month_start
     )
     SELECT s.month_start,
            COUNT(v.id)::int AS visitors,
            COUNT(v.id) FILTER (WHERE v.status = 'converted')::int AS converted
       FROM series s
       LEFT JOIN visitors v
              ON date_trunc('month', v.first_visit_date) = s.month_start
             AND v.deleted_at IS NULL
      GROUP BY s.month_start
      ORDER BY s.month_start`,
    [months],
  );
  return rows.map((r) => ({ month: r.month_start, visitors: r.visitors, converted: r.converted }));
}

/** Default next-contact date for a newly captured visitor: within the week. */
export function defaultNextContact(from: string = today()): string {
  return addDays(from, 3);
}
