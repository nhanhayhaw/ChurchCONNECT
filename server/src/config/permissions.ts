/**
 * Permission catalogue and the default role -> permission mapping.
 *
 * Permissions are plain "resource:action" strings. Routes declare what they
 * need (see middleware/rbac.ts); roles carry a list of what they hold. Adding
 * a capability therefore means touching two places, never a chain of if/else.
 *
 * The wildcard "*" is honoured only for the Super Administrator.
 */

export const PERMISSIONS = [
  // Members
  'members:read',
  'members:create',
  'members:update',
  'members:delete',
  'members:export',
  // Attendance
  'attendance:read',
  'attendance:record',
  'attendance:delete',
  // Follow-ups
  'followups:read',
  'followups:manage',
  // Visitors (first-timers, before they become members)
  'visitors:read',
  'visitors:manage',
  // Birthdays
  'birthdays:read',
  // Departments & groups
  'departments:read',
  'departments:manage',
  'groups:read',
  'groups:manage',
  // Reports & dashboard
  'reports:read',
  'reports:export',
  'dashboard:read',
  // Administration
  'users:read',
  'users:manage',
  'settings:read',
  'settings:manage',
  'audit:read',
  'notifications:read',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_NAMES = {
  SUPER_ADMIN: 'super_admin',
  PASTOR: 'pastor',
  CHURCH_ADMIN: 'church_admin',
  DEPARTMENT_LEADER: 'department_leader',
  TELE_PASTOR: 'tele_pastor',
  VIEWER: 'viewer',
} as const;

export type RoleName = (typeof ROLE_NAMES)[keyof typeof ROLE_NAMES];

interface RoleDefinition {
  name: RoleName;
  label: string;
  description: string;
  permissions: string[];
}

/**
 * Default roles seeded into the `roles` table. A Super Administrator may edit
 * the permission array of any non-system role afterwards from Settings.
 */
export const DEFAULT_ROLES: RoleDefinition[] = [
  {
    name: ROLE_NAMES.SUPER_ADMIN,
    label: 'Super Administrator',
    description: 'Unrestricted access, including user management, settings and audit logs.',
    permissions: ['*'],
  },
  {
    name: ROLE_NAMES.PASTOR,
    label: 'Pastor',
    description:
      'Leads the congregation: full access to members, attendance, follow-ups, departments, groups, reports, user accounts and settings.',
    permissions: [
      'members:read',
      'members:create',
      'members:update',
      'members:delete',
      'members:export',
      'attendance:read',
      'attendance:record',
      'attendance:delete',
      'followups:read',
      'followups:manage',
      'visitors:read',
      'visitors:manage',
      'birthdays:read',
      'departments:read',
      'departments:manage',
      'groups:read',
      'groups:manage',
      'reports:read',
      'reports:export',
      'dashboard:read',
      'users:read',
      'users:manage',
      'settings:read',
      'settings:manage',
      'notifications:read',
    ],
  },
  {
    name: ROLE_NAMES.CHURCH_ADMIN,
    label: 'Church Administrator',
    description: 'Day-to-day administration: registration, attendance, departments, groups and follow-ups.',
    permissions: [
      'members:read',
      'members:create',
      'members:update',
      'members:export',
      'attendance:read',
      'attendance:record',
      'attendance:delete',
      'followups:read',
      'followups:manage',
      'visitors:read',
      'visitors:manage',
      'birthdays:read',
      'departments:read',
      'departments:manage',
      'groups:read',
      'groups:manage',
      'reports:read',
      'reports:export',
      'dashboard:read',
      'notifications:read',
    ],
  },
  {
    name: ROLE_NAMES.DEPARTMENT_LEADER,
    label: 'Department Leader',
    description: 'Sees and follows up members of their own department only.',
    permissions: [
      'members:read',
      'attendance:read',
      'attendance:record',
      'followups:read',
      'followups:manage',
      'visitors:read',
      'visitors:manage',
      'birthdays:read',
      'departments:read',
      'groups:read',
      'reports:read',
      'dashboard:read',
      'notifications:read',
    ],
  },
  {
    name: ROLE_NAMES.TELE_PASTOR,
    label: 'Tele Pastor',
    description:
      'Pastoral care by phone, visitation and prayer. Sees members, absences, birthdays and follow-ups church-wide, and records the calls and visits made. Cannot edit member records, export data or change settings.',
    permissions: [
      'members:read', // names, phone numbers and the pastoral history behind a call
      'attendance:read', // who has been absent, and for how long
      'followups:read',
      'followups:manage', // record calls, visits and outcomes; close resolved cases
      'visitors:read',
      'visitors:manage', // follow up first-timers and welcome them into membership
      'birthdays:read', // birthday and anniversary calls
      'departments:read',
      'groups:read', // connect new converts to a cell or department
      'reports:read', // the weekly report to the Pastor, without export
      'dashboard:read',
      'notifications:read', // absence alerts and birthday reminders are addressed to this role
    ],
  },
  {
    name: ROLE_NAMES.VIEWER,
    label: 'Viewer',
    description: 'Read-only access to members, attendance and reports.',
    permissions: [
      'members:read',
      'attendance:read',
      'followups:read',
      'visitors:read',
      'birthdays:read',
      'departments:read',
      'groups:read',
      'reports:read',
      'dashboard:read',
      'notifications:read',
    ],
  },
];

/** True when a permission list satisfies the required permission. */
export function hasPermission(held: string[], required: string): boolean {
  return held.includes('*') || held.includes(required);
}
