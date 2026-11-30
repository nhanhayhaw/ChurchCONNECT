/**
 * Visitor routes.
 *
 * Visitors are church-wide: a Department Leader who ushers at the door is
 * capturing guests for the whole congregation, so there is no department
 * scoping here, unlike members and follow-ups.
 */
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, readPagination } from '../../utils/http.js';
import { validateBody, validateQuery, validateParams } from '../../middleware/validate.js';
import { authenticate, requireAuth } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { recordAudit } from '../../services/audit.service.js';
import { memberCreateSchema } from '../members/members.schema.js';
import { getMember } from '../members/members.service.js';
import { assignableOfficers } from '../followups/followups.service.js';
import {
  visitorCreateSchema, visitorUpdateSchema, visitorListQuerySchema, visitSchema, contactSchema,
  HOW_HEARD, CONTACT_METHODS,
} from './visitors.schema.js';
import * as service from './visitors.service.js';
import { visitorsToWorkbook } from '../reports/export.service.js';
import { today } from '../../utils/dates.js';

const router = Router();
const idParam = z.object({ id: z.coerce.number().int().positive() });
const visitParams = z.object({
  id: z.coerce.number().int().positive(),
  visitId: z.coerce.number().int().positive(),
});

router.use(authenticate);

router.get('/meta', requirePermission('visitors:read'), (_req, res) => {
  res.json({
    statuses: service.VISITOR_STATUSES,
    howHeard: service.HOW_HEARD_OPTIONS,
    howHeardValues: HOW_HEARD,
    contactMethods: CONTACT_METHODS,
    attentionAfterDays: service.ATTENTION_AFTER_DAYS,
  });
});

router.get(
  '/officers',
  requirePermission('visitors:read'),
  asyncHandler(async (_req, res) => {
    res.json({ officers: await assignableOfficers() });
  }),
);

router.get(
  '/summary',
  requirePermission('visitors:read'),
  asyncHandler(async (_req, res) => {
    const [summary, trend] = await Promise.all([service.visitorSummary(), service.visitorTrend(6)]);
    res.json({ summary, trend });
  }),
);

/** Quick lookup for the "returning visitor" box on the attendance screen. */
router.get(
  '/search',
  requirePermission('visitors:read'),
  validateQuery(z.object({ q: z.string().trim().min(1).max(120) })),
  asyncHandler(async (req, res) => {
    res.json({ visitors: await service.searchVisitors((req.query as any).q, 8) });
  }),
);

// --- export (before /:id so "export" is not read as an id) -------------------

router.get(
  '/export/excel',
  requirePermission('visitors:read', 'reports:export'),
  validateQuery(visitorListQuerySchema),
  asyncHandler(async (req, res) => {
    const rows = await service.exportVisitors(req.query as any);
    await recordAudit(req, {
      action: 'report.export',
      description: `Exported ${rows.length} visitor record(s) to Excel.`,
      entityType: 'visitor',
      metadata: { filters: req.query },
    });
    const workbook = await visitorsToWorkbook(rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="visitors-${today()}.xlsx"`);
    await workbook.xlsx.write(res);
    res.end();
  }),
);

// --- list -------------------------------------------------------------------

router.get(
  '/',
  requirePermission('visitors:read'),
  validateQuery(visitorListQuerySchema),
  asyncHandler(async (req, res) => {
    const { page, pageSize, offset } = readPagination(req, 20, 200);
    res.json(await service.listVisitors(req.query as any, { page, pageSize, offset }));
  }),
);

// --- single -----------------------------------------------------------------

router.get(
  '/:id',
  requirePermission('visitors:read'),
  validateParams(idParam),
  asyncHandler(async (req, res) => {
    res.json(await service.getVisitor(Number(req.params.id)));
  }),
);

router.post(
  '/',
  requirePermission('visitors:manage'),
  validateBody(visitorCreateSchema),
  asyncHandler(async (req, res) => {
    const auth = requireAuth(req);
    const id = await service.createVisitor(req.body, auth.userId);
    const detail = await service.getVisitor(id);
    await recordAudit(req, {
      action: 'visitor.create',
      description: `Welcomed visitor ${detail.visitor.fullName} (first visit ${detail.visitor.firstVisitDate}).`,
      entityType: 'visitor',
      entityId: id,
      metadata: { serviceId: req.body.serviceId ?? null },
    });
    res.status(201).json({ ...detail, message: `${detail.visitor.firstName} has been added as a visitor.` });
  }),
);

router.put(
  '/:id',
  requirePermission('visitors:manage'),
  validateParams(idParam),
  validateBody(visitorUpdateSchema),
  asyncHandler(async (req, res) => {
    const auth = requireAuth(req);
    const id = Number(req.params.id);
    await service.updateVisitor(id, req.body, auth.userId);
    const detail = await service.getVisitor(id);
    await recordAudit(req, {
      action: 'visitor.update',
      description: `Updated visitor ${detail.visitor.fullName} (now ${detail.visitor.statusLabel}).`,
      entityType: 'visitor',
      entityId: id,
      metadata: { fields: Object.keys(req.body) },
    });
    res.json({ ...detail, message: 'Visitor details saved.' });
  }),
);

router.delete(
  '/:id',
  requirePermission('visitors:manage'),
  validateParams(idParam),
  asyncHandler(async (req, res) => {
    const auth = requireAuth(req);
    const id = Number(req.params.id);
    const { visitor } = await service.getVisitor(id);
    await service.deleteVisitor(id, auth.userId);
    await recordAudit(req, {
      action: 'visitor.delete',
      description: `Removed visitor ${visitor.fullName} from the visitor list.`,
      entityType: 'visitor',
      entityId: id,
    });
    res.json({ ok: true, message: `${visitor.fullName} has been removed from the visitor list.` });
  }),
);

// --- visits -----------------------------------------------------------------

router.post(
  '/:id/visits',
  requirePermission('visitors:manage'),
  validateParams(idParam),
  validateBody(visitSchema),
  asyncHandler(async (req, res) => {
    const auth = requireAuth(req);
    const id = Number(req.params.id);
    await service.addVisit(id, req.body, auth.userId);
    const detail = await service.getVisitor(id);
    await recordAudit(req, {
      action: 'visitor.visit',
      description: `Logged a visit by ${detail.visitor.fullName} on ${req.body.visitDate}.`,
      entityType: 'visitor',
      entityId: id,
      metadata: { serviceId: req.body.serviceId ?? null },
    });
    res.status(201).json({
      ...detail,
      message: `Visit recorded. ${detail.visitor.firstName} has now visited ${detail.visitor.visitCount} time(s).`,
    });
  }),
);

router.delete(
  '/:id/visits/:visitId',
  requirePermission('visitors:manage'),
  validateParams(visitParams),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    await service.removeVisit(id, Number(req.params.visitId));
    const detail = await service.getVisitor(id);
    await recordAudit(req, {
      action: 'visitor.visit',
      description: `Removed a visit entry for ${detail.visitor.fullName}.`,
      entityType: 'visitor',
      entityId: id,
    });
    res.json({ ...detail, message: 'Visit removed.' });
  }),
);

// --- contact notes ----------------------------------------------------------

router.post(
  '/:id/contacts',
  requirePermission('visitors:manage'),
  validateParams(idParam),
  validateBody(contactSchema),
  asyncHandler(async (req, res) => {
    const auth = requireAuth(req);
    const id = Number(req.params.id);
    await service.addContact(id, req.body, auth.userId);
    const detail = await service.getVisitor(id);
    await recordAudit(req, {
      action: 'visitor.note',
      description: `Recorded a contact with visitor ${detail.visitor.fullName} (now ${detail.visitor.statusLabel}).`,
      entityType: 'visitor',
      entityId: id,
    });
    res.status(201).json({ ...detail, message: 'Contact saved.' });
  }),
);

// --- conversion -------------------------------------------------------------

/**
 * Turn a visitor into a member. The body is a full member registration (the
 * client pre-fills it from the visitor), so this needs members:create as well
 * as visitors:manage: a Tele Pastor may follow visitors up but does not
 * register members.
 */
router.post(
  '/:id/convert',
  requirePermission('visitors:manage', 'members:create'),
  validateParams(idParam),
  validateBody(memberCreateSchema),
  asyncHandler(async (req, res) => {
    const auth = requireAuth(req);
    const id = Number(req.params.id);
    const { memberId, visitorName } = await service.convertVisitor(id, req.body, auth.userId);
    const member = await getMember(memberId);
    await recordAudit(req, {
      action: 'visitor.convert',
      description: `Visitor ${visitorName} became member ${member.fullName} (${member.memberCode}).`,
      entityType: 'member',
      entityId: memberId,
      metadata: { visitorId: id },
    });
    await recordAudit(req, {
      action: 'member.create',
      description: `Registered new member ${member.fullName} (${member.memberCode}) from visitor record #${id}.`,
      entityType: 'member',
      entityId: memberId,
    });
    res.status(201).json({ member, message: `${member.firstName} is now a registered member. Welcome to the family!` });
  }),
);

export default router;
