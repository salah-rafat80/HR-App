import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Role } from '../auth/roles.enum';

/**
 * Org Chart — real, derived from the live `User.managerId` tree.
 *
 * No new table, no migration: the hierarchy already exists in `User`
 * (self-relation `ManagerHierarchy`). The endpoint returns the tree
 * built from the active users only.
 *
 * Scoping (agreed design, BUILD_REAL_DESIGN.md §2):
 * - `hr`, `hrAdmin`, `superAdmin` see the whole tree (`scope: 'full'`).
 * - Everyone else sees a scoped tree (`scope: 'scoped'`): themselves,
 *   their ancestors up to the root, and all of their descendants.
 *   This is what makes the chart usable for an employee without
 *   leaking the whole company tree to every account.
 *
 * Data-integrity guards (the live data is messy today — all 15 users
 * still have `managerId` NULL until the backfill lands):
 * - A node whose manager is missing/inactive, or who manages
 *   themselves, becomes a root instead of disappearing, and reports
 *   `managerId: null` in the response — a root has no manager in the
 *   returned tree, so every client can derive "root" from that one rule.
 * - A `managerId` cycle (A -> B -> A) cannot hang the builder: any
 *   node unreachable from the roots is promoted to a root.
 * - Multiple roots are returned as-is (`roots` array); the clients
 *   render every root. No synthetic node is ever invented.
 */

export interface OrgChartUserRow {
  id: string;
  employeeCode: string | null;
  name: string;
  role: string;
  department: string | null;
  title: string | null;
  managerId: string | null;
}

export interface OrgChartNode {
  id: string;
  employeeCode: string | null;
  name: string;
  role: string;
  department: string | null;
  title: string | null;
  managerId: string | null;
  directReports: OrgChartNode[];
}

export type OrgChartScope = 'full' | 'scoped';

export interface OrgChartTree {
  scope: OrgChartScope;
  /** Active users in the database (before scoping). */
  totalUsers: number;
  roots: OrgChartNode[];
}

const HR_ROLES: string[] = [Role.hr, Role.hrAdmin, Role.superAdmin];

/** Pure: build the forest from a flat user list. Cycle- and gap-safe. */
export function buildOrgTree(users: OrgChartUserRow[]): OrgChartNode[] {
  const byId = new Map<string, OrgChartNode>();
  for (const u of users) {
    byId.set(u.id, {
      id: u.id,
      employeeCode: u.employeeCode,
      name: u.name,
      role: u.role,
      department: u.department,
      title: u.title,
      managerId: u.managerId,
      directReports: [],
    });
  }

  const roots: OrgChartNode[] = [];
  for (const u of users) {
    const node = byId.get(u.id)!;
    const managerId = u.managerId;
    const manager = managerId !== null ? byId.get(managerId) : undefined;
    // Root when: no manager, manager not in the visible set, or self-managed.
    // A root reports managerId null: in the returned tree it has no
    // manager, and every client derives "root" from that one rule.
    if (manager === undefined || managerId === u.id) {
      node.managerId = null;
      roots.push(node);
    } else {
      manager.directReports.push(node);
    }
  }

  // Cycle guard: any node unreachable from the roots (e.g. A -> B -> A)
  // is detached from its manager and promoted to a root, so no one ever
  // disappears from the chart and the tree can never contain a cycle.
  const reachable = new Set<string>();
  const visit = (node: OrgChartNode) => {
    if (reachable.has(node.id)) return;
    reachable.add(node.id);
    for (const child of node.directReports) visit(child);
  };
  for (const root of roots) visit(root);
  for (const node of byId.values()) {
    if (!reachable.has(node.id)) {
      const manager =
        node.managerId !== null ? byId.get(node.managerId) : undefined;
      if (manager) {
        manager.directReports = manager.directReports.filter(
          (c) => c.id !== node.id,
        );
      }
      node.managerId = null;
      roots.push(node);
      visit(node);
    }
  }

  const byName = (a: OrgChartNode, b: OrgChartNode) =>
    a.name.localeCompare(b.name);
  const sortTree = (nodes: OrgChartNode[]) => {
    nodes.sort(byName);
    for (const n of nodes) sortTree(n.directReports);
  };
  sortTree(roots);
  return roots;
}

/** Pure: which users a viewer may see, and at which scope. */
export function scopeUsersForViewer(
  users: OrgChartUserRow[],
  viewerId: string,
  viewerRole: string,
): { users: OrgChartUserRow[]; scope: OrgChartScope } {
  if (HR_ROLES.includes(viewerRole)) {
    return { users, scope: 'full' };
  }

  const byId = new Map(users.map((u) => [u.id, u]));
  const viewer = byId.get(viewerId);
  // Viewer not among the active users (e.g. deactivated after login):
  // show nothing rather than leaking the tree.
  if (!viewer) return { users: [], scope: 'scoped' };

  const visible = new Map<string, OrgChartUserRow>();
  // Self + ancestors up to the root (cycle-safe).
  let current: OrgChartUserRow | undefined = viewer;
  const seenUp = new Set<string>();
  while (current && !seenUp.has(current.id)) {
    seenUp.add(current.id);
    visible.set(current.id, current);
    current =
      current.managerId !== null ? byId.get(current.managerId) : undefined;
  }

  // All descendants (cycle-safe).
  const childrenOf = new Map<string, OrgChartUserRow[]>();
  for (const u of users) {
    if (u.managerId !== null) {
      const list = childrenOf.get(u.managerId) ?? [];
      list.push(u);
      childrenOf.set(u.managerId, list);
    }
  }
  const queue = [viewer.id];
  const seenDown = new Set<string>([viewer.id]);
  while (queue.length > 0) {
    const id = queue.pop()!;
    for (const child of childrenOf.get(id) ?? []) {
      if (!seenDown.has(child.id)) {
        seenDown.add(child.id);
        visible.set(child.id, child);
        queue.push(child.id);
      }
    }
  }

  return { users: [...visible.values()], scope: 'scoped' };
}

@Injectable()
export class OrgChartService {
  private readonly logger = new Logger(OrgChartService.name);

  constructor(private readonly prisma: PrismaService) {}

  async getOrgChart(viewer: {
    userId: string;
    role: string;
  }): Promise<OrgChartTree> {
    const users = await this.prisma.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        employeeCode: true,
        name: true,
        role: true,
        department: true,
        title: true,
        managerId: true,
      },
      orderBy: { name: 'asc' },
    });

    // Warn (do not fail) on stored manager links that point nowhere:
    // those users are shown as roots until the data is fixed.
    const ids = new Set(users.map((u) => u.id));
    const brokenLinks = users.filter(
      (u) =>
        u.managerId !== null && (u.managerId === u.id || !ids.has(u.managerId)),
    );
    if (brokenLinks.length > 0) {
      this.logger.warn(
        `Org chart: ${brokenLinks.length} user(s) have a broken manager link and are shown as roots: ${brokenLinks
          .map((u) => u.employeeCode ?? u.id)
          .join(', ')}`,
      );
    }

    const { users: visible, scope } = scopeUsersForViewer(
      users,
      viewer.userId,
      viewer.role,
    );

    return {
      scope,
      totalUsers: users.length,
      roots: buildOrgTree(visible),
    };
  }
}
