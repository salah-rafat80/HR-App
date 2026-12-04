import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events/events.gateway';
import { AssignKpiDto } from './dto/kpi.dto';
import { Kpi, KpiQuarterScore } from '@prisma/client';

import { CompanyTimeService } from '../common/time/company-time.service';

export interface TeamMember {
  id: string;
  name: string;
  title: string;
  department: string;
  // P0-10: null = no final result yet ("pending manager rating") — never 0.
  // A score exists only when every KPI of the member has a manager rating.
  kpiScorePercent: number | null;
  leaveStatus: string;
}

export type KpiScoreStatus =
  | 'ready'
  | 'pending_manager_rating'
  | 'no_kpis';

export interface OverallQuarterScore {
  // P0-10: null unless status is 'ready'. Never 0 as a stand-in for
  // "no manager rating yet".
  overallScore: number | null;
  status: KpiScoreStatus;
  ratedCount: number;
  totalCount: number;
}

@Injectable()
export class KpiService {
  constructor(
    private prisma: PrismaService,
    private events: EventsGateway,
    private companyTime: CompanyTimeService,
  ) {}

  async getCurrentKpis(userId: string): Promise<Kpi[]> {
    return this.prisma.kpi.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getHistoricalScores(userId: string): Promise<KpiQuarterScore[]> {
    return this.prisma.kpiQuarterScore.findMany({
      where: { userId },
      orderBy: { quarterLabel: 'desc' },
    });
  }

  async submitSelfAssessment(
    userId: string,
    kpiId: string,
    text: string,
  ): Promise<Kpi> {
    const kpi = await this.prisma.kpi.findUnique({
      where: { id: kpiId },
    });

    if (!kpi) throw new NotFoundException('KPI not found');
    if (kpi.userId !== userId) {
      throw new ForbiddenException(
        'You can only submit self-assessment for your own KPIs',
      );
    }

    // P0-10: self-assessment records the employee's text ONLY. The old
    // code silently added +5% of target to currentValue on every submit —
    // a self-graded score bump with no manager involved. Deleted; the
    // final result comes from the manager rating (see rateKpiByManager
    // and getOverallQuarterScore).
    const updated = await this.prisma.kpi.update({
      where: { id: kpiId },
      data: {
        selfAssessmentText: text,
      },
    });

    this.events.emitToUser(kpi.userId, 'updated', {
      type: 'Kpi',
      data: updated,
    });

    return updated;
  }

  /**
   * P0-10: manager rating. Only the KPI owner's manager (reporting chain)
   * or HR (hr / hrAdmin / superAdmin) may rate. Rating is a percent
   * 0-100; it is the ONLY input to the final KPI result. Re-rating
   * overwrites the previous rating (latest rating wins).
   */
  async rateKpiByManager(
    actorUserId: string,
    actorRole: string,
    kpiId: string,
    ratingPercent: number,
  ): Promise<Kpi> {
    if (
      !Number.isFinite(ratingPercent) ||
      ratingPercent < 0 ||
      ratingPercent > 100
    ) {
      throw new BadRequestException(
        'Manager rating must be between 0 and 100',
      );
    }

    const kpi = await this.prisma.kpi.findUnique({
      where: { id: kpiId },
    });
    if (!kpi) throw new NotFoundException('KPI not found');

    const isHr = ['hr', 'hrAdmin', 'superAdmin'].includes(actorRole);
    if (!isHr) {
      const managedIds = await this.getManagedUserIds(actorUserId);
      if (!managedIds.includes(kpi.userId)) {
        throw new ForbiddenException(
          'You can only rate KPIs of employees in your reporting chain',
        );
      }
    }

    const updated = await this.prisma.kpi.update({
      where: { id: kpiId },
      data: {
        managerRatingPercent: ratingPercent,
        managerRatedAt: new Date(),
      },
    });

    this.events.emitToUser(kpi.userId, 'updated', {
      type: 'Kpi',
      data: updated,
    });

    return updated;
  }

  async attachEvidence(userId: string, kpiId: string): Promise<Kpi> {
    const kpi = await this.prisma.kpi.findUnique({
      where: { id: kpiId },
    });

    if (!kpi) throw new NotFoundException('KPI not found');
    if (kpi.userId !== userId) {
      throw new ForbiddenException(
        'You can only attach evidence to your own KPIs',
      );
    }

    const updated = await this.prisma.kpi.update({
      where: { id: kpiId },
      data: { hasEvidence: true },
    });

    this.events.emitToUser(kpi.userId, 'updated', {
      type: 'Kpi',
      data: updated,
    });

    return updated;
  }

  /**
   * P0-10: the final KPI result comes ONLY from manager ratings.
   * - No KPIs at all -> { overallScore: null, status: 'no_kpis' }.
   * - Any KPI without a manager rating -> { overallScore: null,
   *   status: 'pending_manager_rating' }. Never 0, never auto-completed.
   * - All KPIs rated -> average of managerRatingPercent / 100.
   * Self-assessment text / currentValue never feed this result.
   */
  async getOverallQuarterScore(
    userId: string,
  ): Promise<OverallQuarterScore> {
    const kpis = await this.prisma.kpi.findMany({
      where: { userId },
      select: { managerRatingPercent: true },
    });

    if (kpis.length === 0) {
      return {
        overallScore: null,
        status: 'no_kpis',
        ratedCount: 0,
        totalCount: 0,
      };
    }

    const rated = kpis.filter(
      (kpi) =>
        kpi.managerRatingPercent !== null &&
        kpi.managerRatingPercent !== undefined,
    );

    if (rated.length !== kpis.length) {
      return {
        overallScore: null,
        status: 'pending_manager_rating',
        ratedCount: rated.length,
        totalCount: kpis.length,
      };
    }

    const total = rated.reduce(
      (sum: number, kpi) => sum + (kpi.managerRatingPercent as number),
      0,
    );

    return {
      overallScore: total / rated.length / 100,
      status: 'ready',
      ratedCount: rated.length,
      totalCount: kpis.length,
    };
  }

  /**
   * Optimized Breadth-First-Search resolution of managed reporting chain IDs.
   * Uses a visited Set to prevent infinite loops or duplicate IDs if data contains cyclic reporting managerId links.
   * Runs in O(depth) database queries instead of O(N) recursive individual user queries.
   */
  async getManagedUserIds(actorUserId: string): Promise<string[]> {
    let currentLevelIds = [actorUserId];
    const allManagedIds: string[] = [];
    const visited = new Set<string>([actorUserId]);

    while (currentLevelIds.length > 0) {
      const nextLevel = await this.prisma.user.findMany({
        where: { managerId: { in: currentLevelIds } },
        select: { id: true },
      });
      if (nextLevel.length === 0) break;

      const nextIds: string[] = [];
      for (const u of nextLevel) {
        if (!visited.has(u.id)) {
          visited.add(u.id);
          nextIds.push(u.id);
        }
      }
      if (nextIds.length === 0) break;

      allManagedIds.push(...nextIds);
      currentLevelIds = nextIds;
    }

    return allManagedIds;
  }

  /**
   * Optimized batch Team KPI endpoint:
   * 1. Fetches managed employee users and their KPIs in one query.
   * 2. Bulk fetches active leave requests & WFH attendance records for all team members in 2 parallel queries.
   * Eliminates the N+1 loop (reducing DB queries from 1 + 2N to 3 total).
   */
  async getTeamKpis(
    actorUserId: string,
    actorRole: string,
  ): Promise<TeamMember[]> {
    let whereCondition:
      { role: string } | { id: { in: string[] }; role: string };

    if (actorRole === 'hr' || actorRole === 'hrAdmin') {
      whereCondition = { role: 'employee' };
    } else {
      const managedIds = await this.getManagedUserIds(actorUserId);
      if (managedIds.length === 0) return [];
      whereCondition = {
        id: { in: managedIds },
        role: 'employee',
      };
    }

    const users = await this.prisma.user.findMany({
      where: whereCondition,
      select: {
        id: true,
        name: true,
        title: true,
        department: true,
        kpis: {
          select: {
            managerRatingPercent: true,
          },
        },
      },
    });

    if (users.length === 0) return [];

    const userIds = users.map((u) => u.id);
    const now = this.companyTime.serverNowUtc();
    const todayStr = this.companyTime.companyBusinessDate(now);
    const todayDateObj = new Date(todayStr);

    // Perform bulk queries in parallel for active leave & WFH attendance to avoid N+1 queries
    const [activeLeaves, wfhRecords] = await Promise.all([
      this.prisma.leaveRequest.findMany({
        where: {
          userId: { in: userIds },
          overallStatus: 'approved',
          startDate: { lte: todayDateObj },
          endDate: { gte: todayDateObj },
        },
        select: { userId: true },
      }),
      this.prisma.attendanceRecord.findMany({
        where: {
          userId: { in: userIds },
          status: 'workFromHome',
          date: todayDateObj,
        },
        select: { userId: true },
      }),
    ]);

    const onLeaveUserIds = new Set(activeLeaves.map((l) => l.userId));
    const wfhUserIds = new Set(wfhRecords.map((a) => a.userId));

    return users.map((u): TeamMember => {
      const kpis = u.kpis ?? [];
      // P0-10: team score is the average manager rating only. No KPIs, or
      // any KPI still unrated, means NO score (null = "pending manager
      // rating") — never a 0 that looks like a result, and never the
      // self-assessment-inflated currentValue.
      let kpiScorePercent: number | null = null;
      if (kpis.length > 0) {
        const ratings = kpis.map((k) => k.managerRatingPercent);
        if (ratings.every((r) => r !== null && r !== undefined)) {
          const total = (ratings as number[]).reduce(
            (sum: number, r) => sum + r,
            0,
          );
          kpiScorePercent = total / ratings.length / 100;
        }
      }

      let leaveStatus = 'present';
      if (onLeaveUserIds.has(u.id)) {
        leaveStatus = 'onLeave';
      } else if (wfhUserIds.has(u.id)) {
        leaveStatus = 'wfh';
      }

      return {
        id: u.id,
        name: u.name,
        title: u.title ?? '',
        department: u.department ?? '',
        kpiScorePercent,
        leaveStatus,
      };
    });
  }

  async assignKpi(
    actorUserId: string,
    actorRole: string,
    data: AssignKpiDto,
  ): Promise<Kpi> {
    const targetUser = await this.prisma.user.findUnique({
      where: { id: data.memberId },
      select: { id: true, managerId: true },
    });

    if (!targetUser) throw new NotFoundException('Target user not found');

    if (actorRole !== 'hr' && actorRole !== 'hrAdmin') {
      const managedIds = await this.getManagedUserIds(actorUserId);
      if (!managedIds.includes(data.memberId)) {
        throw new ForbiddenException(
          'You can only assign KPIs to employees in your reporting chain',
        );
      }
    }

    const kpi = await this.prisma.kpi.create({
      data: {
        userId: data.memberId,
        title: data.title,
        description: data.description || 'Newly assigned KPI',
        departmentObjective:
          data.departmentObjective || 'Improve overall team output',
        targetValue: data.targetValue || 100,
        currentValue: 0,
      },
    });

    this.events.emitToUser(kpi.userId, 'updated', {
      type: 'Kpi',
      data: updatedKpi(kpi),
    });

    return kpi;
  }
}

function updatedKpi(k: Kpi): Kpi {
  return k;
}
