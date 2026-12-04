/* eslint-disable @typescript-eslint/unbound-method */
import { Test, TestingModule } from '@nestjs/testing';
import {
  OrgChartService,
  OrgChartUserRow,
  buildOrgTree,
  scopeUsersForViewer,
} from './org-chart.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Fixture: the real 15-user hierarchy from
 * `hr-app-hierarchy-and-db-cleanup/manager_assignments.json`
 * (codes / roles / departments / manager links; names as in the live DB).
 * No passwords anywhere in this file.
 */
const USERS: OrgChartUserRow[] = [
  { id: 'id-sa-001', employeeCode: 'TEST-SA-001', name: 'محمد عبد العزيز', role: 'superAdmin', department: 'IT', title: 'System Administrator', managerId: null },
  { id: 'id-mgr-002', employeeCode: 'TEST-MGR-002', name: 'إسلام فتحي', role: 'manager', department: 'IT', title: 'Engineering Manager', managerId: 'id-sa-001' },
  { id: 'id-mgr-001', employeeCode: 'TEST-MGR-001', name: 'وليد حسين', role: 'manager', department: 'الحسابات', title: 'Accounting Manager', managerId: 'id-sa-001' },
  { id: 'id-hra-001', employeeCode: 'TEST-HRA-001', name: 'شريف عبد الرحمن', role: 'hrAdmin', department: 'HR', title: 'HR Admin Lead', managerId: 'id-sa-001' },
  { id: 'id-tl-001', employeeCode: 'TEST-TL-001', name: 'باسل رضا', role: 'team_lead', department: 'IT', title: 'Engineering Team Lead', managerId: 'id-mgr-002' },
  { id: 'id-tl-002', employeeCode: 'TEST-TL-002', name: 'رانيا كمال', role: 'team_lead', department: 'الحسابات', title: 'Accounting Team Lead', managerId: 'id-mgr-001' },
  { id: 'id-tl-003', employeeCode: 'TEST-TL-003', name: 'هدى إبراهيم', role: 'team_lead', department: 'HR', title: 'HR Team Lead', managerId: 'id-hra-001' },
  { id: 'id-emp-001', employeeCode: 'TEST-EMP-001', name: 'ياسمين أحمد', role: 'employee', department: 'IT', title: 'Software Engineer', managerId: 'id-tl-001' },
  { id: 'id-emp-002', employeeCode: 'TEST-EMP-002', name: 'كريم محمد', role: 'employee', department: 'IT', title: 'Software Engineer', managerId: 'id-tl-001' },
  { id: 'id-emp-003', employeeCode: 'TEST-EMP-003', name: 'هالة سامي', role: 'team_lead', department: 'الحسابات', title: 'Accounting Team Lead', managerId: 'id-mgr-001' },
  { id: 'id-emp-004', employeeCode: 'TEST-EMP-004', name: 'مصطفى علي', role: 'employee', department: 'الحسابات', title: 'Accountant', managerId: 'id-tl-002' },
  { id: 'id-emp-005', employeeCode: 'TEST-EMP-005', name: 'نور حسن', role: 'employee', department: 'الحسابات', title: 'Accountant', managerId: 'id-tl-002' },
  { id: 'id-emp-006', employeeCode: 'TEST-EMP-006', name: 'منى عبد الله', role: 'employee', department: 'HR', title: 'HR Assistant', managerId: 'id-tl-003' },
  { id: 'id-emp-007', employeeCode: 'TEST-EMP-007', name: 'أحمد طارق', role: 'employee', department: 'HR', title: 'HR Assistant', managerId: 'id-tl-003' },
  { id: 'id-hr-001', employeeCode: 'TEST-HR-001', name: 'ليلى محمود', role: 'hr', department: 'HR', title: 'HR Specialist', managerId: 'id-hra-001' },
];

function countNodes(roots: ReturnType<typeof buildOrgTree>): number {
  let n = 0;
  const visit = (nodes: ReturnType<typeof buildOrgTree>) => {
    for (const node of nodes) {
      n += 1;
      visit(node.directReports);
    }
  };
  visit(roots);
  return n;
}

describe('buildOrgTree', () => {
  it('builds the real 15-user hierarchy with a single root', () => {
    const roots = buildOrgTree(USERS);
    expect(roots).toHaveLength(1);
    expect(roots[0].employeeCode).toBe('TEST-SA-001');
    expect(roots[0].directReports).toHaveLength(3);
    expect(countNodes(roots)).toBe(15);

    const itManager = roots[0].directReports.find(
      (n) => n.employeeCode === 'TEST-MGR-002',
    )!;
    expect(itManager.directReports).toHaveLength(1); // TL-001
    expect(itManager.directReports[0].directReports).toHaveLength(2); // EMP-001/002

    const accountsManager = roots[0].directReports.find(
      (n) => n.employeeCode === 'TEST-MGR-001',
    )!;
    // TL-002 + EMP-003 (a team_lead despite its EMP code)
    expect(accountsManager.directReports).toHaveLength(2);
  });

  it('returns one root per top-level user when no managers are assigned (live DB today)', () => {
    const flat = USERS.map((u) => ({ ...u, managerId: null }));
    const roots = buildOrgTree(flat);
    expect(roots).toHaveLength(15);
    expect(countNodes(roots)).toBe(15);
  });

  it('promotes a node with a broken manager link to a root instead of dropping it', () => {
    const broken = USERS.map((u) =>
      u.employeeCode === 'TEST-TL-001'
        ? { ...u, managerId: 'missing-user-id' }
        : u,
    );
    const roots = buildOrgTree(broken);
    const promoted = roots.find((r) => r.employeeCode === 'TEST-TL-001')!;
    expect(promoted).toBeDefined();
    expect(promoted.managerId).toBeNull();
    expect(countNodes(roots)).toBe(15);
  });

  it('does not hang on a managerId cycle and keeps every node visible', () => {
    const cyclic: OrgChartUserRow[] = [
      { id: 'a', employeeCode: 'A', name: 'A', role: 'manager', department: 'IT', title: null, managerId: 'b' },
      { id: 'b', employeeCode: 'B', name: 'B', role: 'team_lead', department: 'IT', title: null, managerId: 'a' },
      { id: 'c', employeeCode: 'C', name: 'C', role: 'employee', department: 'IT', title: null, managerId: 'a' },
    ];
    const roots = buildOrgTree(cyclic);
    expect(countNodes(roots)).toBe(3);
    expect(roots).toHaveLength(1);
    expect(roots[0].managerId).toBeNull();
  });

  it('treats a self-managed user as a root', () => {
    const selfManaged = USERS.map((u) =>
      u.employeeCode === 'TEST-EMP-001' ? { ...u, managerId: u.id } : u,
    );
    const roots = buildOrgTree(selfManaged);
    expect(roots.map((r) => r.employeeCode)).toContain('TEST-EMP-001');
    expect(countNodes(roots)).toBe(15);
  });
});

describe('scopeUsersForViewer', () => {
  it('gives HR roles the full tree', () => {
    for (const role of ['hr', 'hrAdmin', 'superAdmin']) {
      const { users, scope } = scopeUsersForViewer(USERS, 'id-hr-001', role);
      expect(scope).toBe('full');
      expect(users).toHaveLength(15);
    }
  });

  it('scopes an employee to self + ancestors + descendants only', () => {
    const { users, scope } = scopeUsersForViewer(
      USERS,
      'id-emp-001',
      'employee',
    );
    expect(scope).toBe('scoped');
    expect(users.map((u) => u.employeeCode).sort()).toEqual([
      'TEST-EMP-001',
      'TEST-MGR-002',
      'TEST-SA-001',
      'TEST-TL-001',
    ]);
  });

  it('scopes a team lead to their own subtree plus the chain above', () => {
    const { users, scope } = scopeUsersForViewer(
      USERS,
      'id-tl-001',
      'team_lead',
    );
    expect(scope).toBe('scoped');
    expect(users.map((u) => u.employeeCode).sort()).toEqual([
      'TEST-EMP-001',
      'TEST-EMP-002',
      'TEST-MGR-002',
      'TEST-SA-001',
      'TEST-TL-001',
    ]);
  });

  it('shows nothing when the viewer is not among the active users', () => {
    const { users, scope } = scopeUsersForViewer(
      USERS,
      'deactivated-user',
      'employee',
    );
    expect(scope).toBe('scoped');
    expect(users).toHaveLength(0);
  });
});

describe('OrgChartService', () => {
  let service: OrgChartService;
  let prisma: { user: { findMany: jest.Mock } };

  beforeEach(async () => {
    prisma = { user: { findMany: jest.fn().mockResolvedValue(USERS) } };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrgChartService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();
    service = module.get<OrgChartService>(OrgChartService);
  });

  it('returns the full tree for an hrAdmin', async () => {
    const tree = await service.getOrgChart({
      userId: 'id-hra-001',
      role: 'hrAdmin',
    });
    expect(tree.scope).toBe('full');
    expect(tree.totalUsers).toBe(15);
    expect(tree.roots).toHaveLength(1);
    expect(countNodes(tree.roots)).toBe(15);
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isActive: true } }),
    );
  });

  it('returns the scoped tree for an employee', async () => {
    const tree = await service.getOrgChart({
      userId: 'id-emp-001',
      role: 'employee',
    });
    expect(tree.scope).toBe('scoped');
    expect(tree.totalUsers).toBe(15);
    expect(countNodes(tree.roots)).toBe(4);
    expect(tree.roots[0].employeeCode).toBe('TEST-SA-001');
  });
});
