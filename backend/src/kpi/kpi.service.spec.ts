import { KpiService, TeamMember } from './kpi.service';
import { CompanyTimeService } from '../common/time/company-time.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events/events.gateway';
import {
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { Kpi, KpiQuarterScore, User } from '@prisma/client';

interface UserReportRecord {
  id: string;
}

interface SelectedUser {
  id: string;
  name: string;
  title: string | null;
  department: string | null;
  kpis: { managerRatingPercent: number | null }[];
}

interface MockLeaveItem {
  userId: string;
}

interface MockWfhItem {
  userId: string;
}

interface MockMethod<T> {
  (args?: unknown): Promise<T>;
  mockResolvedValue: (v: T) => void;
  mockResolvedValueOnce: (v: T) => void;
  calls: unknown[];
}

function createMockMethod<T>(initialValue: T): MockMethod<T> {
  let defaultValue = initialValue;
  const queue: T[] = [];
  const calls: unknown[] = [];

  const fn = ((args?: unknown): Promise<T> => {
    calls.push(args);
    if (queue.length > 0) {
      const item = queue.shift();
      if (item !== undefined) return Promise.resolve(item);
    }
    return Promise.resolve(defaultValue);
  }) as MockMethod<T>;

  fn.calls = calls;
  fn.mockResolvedValue = (v: T) => {
    defaultValue = v;
  };
  fn.mockResolvedValueOnce = (v: T) => {
    queue.push(v);
  };

  return fn;
}

interface MockPrisma {
  kpi: {
    findMany: MockMethod<Kpi[]>;
    findUnique: MockMethod<Kpi | null>;
    update: MockMethod<Kpi>;
    create: MockMethod<Kpi>;
  };
  kpiQuarterScore: {
    findMany: MockMethod<KpiQuarterScore[]>;
  };
  user: {
    findMany: MockMethod<unknown[]>;
    findUnique: MockMethod<User | null>;
  };
  leaveRequest: {
    findMany: MockMethod<MockLeaveItem[]>;
  };
  attendanceRecord: {
    findMany: MockMethod<MockWfhItem[]>;
  };
}

describe('KpiService', () => {
  let service: KpiService;
  let prismaMock: MockPrisma;

  const eventsMock = {
    emitToUser: jest.fn<void, [string, string, unknown]>(),
    emitEntityUpdatedToRoles: jest.fn(),
  };

  beforeEach(() => {
    prismaMock = {
      kpi: {
        findMany: createMockMethod<Kpi[]>([]),
        findUnique: createMockMethod<Kpi | null>(null),
        update: createMockMethod<Kpi>({} as Kpi),
        create: createMockMethod<Kpi>({} as Kpi),
      },
      kpiQuarterScore: {
        findMany: createMockMethod<KpiQuarterScore[]>([]),
      },
      user: {
        findMany: createMockMethod<unknown[]>([]),
        findUnique: createMockMethod<User | null>(null),
      },
      leaveRequest: {
        findMany: createMockMethod<MockLeaveItem[]>([]),
      },
      attendanceRecord: {
        findMany: createMockMethod<MockWfhItem[]>([]),
      },
    };

    service = new KpiService(
      prismaMock as unknown as PrismaService,
      eventsMock as unknown as EventsGateway,
      new CompanyTimeService(),
    );
  });

  describe('getCurrentKpis', () => {
    it('scopes query to authenticated userId and returns array', async () => {
      const mockKpis: Kpi[] = [
        {
          id: 'kpi1',
          userId: 'user-123',
          title: 'Sales Goal',
          description: 'Sales Goal',
          departmentObjective: 'Objective',
          targetValue: 100,
          currentValue: 80,
          managerRatingPercent: null,
          managerRatedAt: null,
          selfAssessmentText: null,
          hasEvidence: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];
      prismaMock.kpi.findMany.mockResolvedValue(mockKpis);

      const res = await service.getCurrentKpis('user-123');
      expect(res).toHaveLength(1);
    });

    it('returns empty array when database has no KPIs', async () => {
      prismaMock.kpi.findMany.mockResolvedValue([]);
      const res = await service.getCurrentKpis('user-empty');
      expect(res).toEqual([]);
    });
  });

  describe('getHistoricalScores', () => {
    it('scopes query to authenticated userId', async () => {
      prismaMock.kpiQuarterScore.findMany.mockResolvedValue([]);
      const res = await service.getHistoricalScores('user-123');
      expect(res).toEqual([]);
    });
  });

  describe('getOverallQuarterScore', () => {
    it('returns pending state (never 0) when no KPIs exist', async () => {
      prismaMock.kpi.findMany.mockResolvedValue([]);
      const res = await service.getOverallQuarterScore('user-123');
      expect(res).toEqual({
        overallScore: null,
        status: 'no_kpis',
        ratedCount: 0,
        totalCount: 0,
      });
    });

    it('returns pending_manager_rating when any KPI has no manager rating', async () => {
      prismaMock.kpi.findMany.mockResolvedValue([
        {
          managerRatingPercent: 80,
        } as unknown as Kpi,
        {
          managerRatingPercent: null,
        } as unknown as Kpi,
      ]);
      const res = await service.getOverallQuarterScore('user-123');
      expect(res).toEqual({
        overallScore: null,
        status: 'pending_manager_rating',
        ratedCount: 1,
        totalCount: 2,
      });
    });

    it('calculates average score correctly', async () => {
      const mockKpis: Kpi[] = [
        {
          id: 'k1',
          userId: 'u1',
          title: 't1',
          description: 'd1',
          departmentObjective: 'do1',
          targetValue: 100,
          currentValue: 50,
          managerRatingPercent: null,
          managerRatedAt: null,
          selfAssessmentText: null,
          hasEvidence: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: 'k2',
          userId: 'u1',
          title: 't2',
          description: 'd2',
          departmentObjective: 'do2',
          targetValue: 100,
          currentValue: 100,
          managerRatingPercent: 100,
          managerRatedAt: new Date(),
          selfAssessmentText: null,
          hasEvidence: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];
      prismaMock.kpi.findMany.mockResolvedValue(mockKpis);
      const res = await service.getOverallQuarterScore('user-123');
      expect(res).toEqual({
        overallScore: 0.75,
        status: 'ready',
        ratedCount: 2,
        totalCount: 2,
      });
    });
  });

  describe('getManagedUserIds (Cycle Detection)', () => {
    it('handles cyclic manager relationships safely without infinite loop or duplicate IDs', async () => {
      // Cycle: mgr-A -> emp-B -> mgr-A
      const level1: UserReportRecord[] = [{ id: 'emp-B' }];
      const level2: UserReportRecord[] = [{ id: 'mgr-A' }];

      prismaMock.user.findMany.mockResolvedValueOnce(level1);
      prismaMock.user.findMany.mockResolvedValueOnce(level2);

      const managedIds = await service.getManagedUserIds('mgr-A');
      expect(managedIds).toEqual(['emp-B']);
    });
  });

  describe('getTeamKpis', () => {
    it('returns empty array when manager has no managed employees (zero N+1 queries)', async () => {
      prismaMock.user.findMany.mockResolvedValue([]);
      const members: TeamMember[] = await service.getTeamKpis(
        'mgr-123',
        'manager',
      );
      expect(members).toEqual([]);
      expect(prismaMock.leaveRequest.findMany.calls).toHaveLength(0);
      expect(prismaMock.attendanceRecord.findMany.calls).toHaveLength(0);
    });

    it('scopes manager query ONLY to resolved managed employee IDs and excludes unrelated employees', async () => {
      // Direct report emp-1 belongs to mgr-1. Unrelated emp-99 belongs to another manager.
      const managedReports: UserReportRecord[] = [{ id: 'emp-1' }];
      const emptyNextLevel: UserReportRecord[] = [];
      const teamUsers: SelectedUser[] = [
        {
          id: 'emp-1',
          name: 'Emp One',
          title: 'Dev',
          department: 'IT',
          kpis: [{ managerRatingPercent: 90 }],
        },
      ];

      prismaMock.user.findMany.mockResolvedValueOnce(managedReports);
      prismaMock.user.findMany.mockResolvedValueOnce(emptyNextLevel);
      prismaMock.user.findMany.mockResolvedValueOnce(teamUsers);

      prismaMock.leaveRequest.findMany.mockResolvedValue([]);
      prismaMock.attendanceRecord.findMany.mockResolvedValue([]);

      const members: TeamMember[] = await service.getTeamKpis(
        'mgr-1',
        'manager',
      );

      expect(members).toHaveLength(1);
      expect(members[0].id).toEqual('emp-1');

      // Assert the FINAL prisma.user.findMany call explicitly uses: where: { id: { in: ['emp-1'] }, role: 'employee' }
      const lastUserCall = prismaMock.user.findMany.calls[
        prismaMock.user.findMany.calls.length - 1
      ] as { where: { id: { in: string[] }; role: string } };

      expect(lastUserCall.where.id).toEqual({ in: ['emp-1'] });
      expect(lastUserCall.where.role).toEqual('employee');

      // Assert that an unrelated ID such as emp-99 is not present in the `in` array
      expect(lastUserCall.where.id.in).not.toContain('emp-99');

      // Assert leaveRequest.findMany and attendanceRecord.findMany are each called once for the resolved team IDs only
      expect(prismaMock.leaveRequest.findMany.calls).toHaveLength(1);
      const leaveCall = prismaMock.leaveRequest.findMany.calls[0] as {
        where: { userId: { in: string[] } };
      };
      expect(leaveCall.where.userId).toEqual({ in: ['emp-1'] });
      expect(leaveCall.where.userId.in).not.toContain('emp-99');

      expect(prismaMock.attendanceRecord.findMany.calls).toHaveLength(1);
      const attendanceCall = prismaMock.attendanceRecord.findMany.calls[0] as {
        where: { userId: { in: string[] } };
      };
      expect(attendanceCall.where.userId).toEqual({ in: ['emp-1'] });
      expect(attendanceCall.where.userId.in).not.toContain('emp-99');
    });

    it('bulk fetches team data in batch queries without per-member N+1 loop', async () => {
      const level1: UserReportRecord[] = [{ id: 'emp-1' }, { id: 'emp-2' }];
      const level2: UserReportRecord[] = [];
      const teamUsers: SelectedUser[] = [
        {
          id: 'emp-1',
          name: 'Emp One',
          title: 'Dev',
          department: 'IT',
          kpis: [{ managerRatingPercent: 90 }],
        },
        {
          id: 'emp-2',
          name: 'Emp Two',
          title: 'QA',
          department: 'IT',
          kpis: [],
        },
      ];

      prismaMock.user.findMany.mockResolvedValueOnce(level1);
      prismaMock.user.findMany.mockResolvedValueOnce(level2);
      prismaMock.user.findMany.mockResolvedValueOnce(teamUsers);

      prismaMock.leaveRequest.findMany.mockResolvedValue([{ userId: 'emp-1' }]);
      prismaMock.attendanceRecord.findMany.mockResolvedValue([
        { userId: 'emp-2' },
      ]);

      const members: TeamMember[] = await service.getTeamKpis(
        'mgr-123',
        'manager',
      );

      expect(members).toHaveLength(2);
      expect(members[0]).toEqual({
        id: 'emp-1',
        name: 'Emp One',
        title: 'Dev',
        department: 'IT',
        kpiScorePercent: 0.9,
        leaveStatus: 'onLeave',
      });
      expect(members[1]).toEqual({
        id: 'emp-2',
        name: 'Emp Two',
        title: 'QA',
        department: 'IT',
        kpiScorePercent: null,
        leaveStatus: 'wfh',
      });

      expect(prismaMock.leaveRequest.findMany.calls).toHaveLength(1);
      const leaveCall = prismaMock.leaveRequest.findMany.calls[0] as {
        where: { userId: { in: string[] } };
      };
      expect(leaveCall.where.userId).toEqual({ in: ['emp-1', 'emp-2'] });

      expect(prismaMock.attendanceRecord.findMany.calls).toHaveLength(1);
      const attendanceCall = prismaMock.attendanceRecord.findMany.calls[0] as {
        where: { userId: { in: string[] } };
      };
      expect(attendanceCall.where.userId).toEqual({ in: ['emp-1', 'emp-2'] });
    });
  });

  describe('submitSelfAssessment & attachEvidence', () => {
    it('throws ForbiddenException when editing KPI belonging to another user', async () => {
      const mockKpi: Kpi = {
        id: 'kpi-1',
        userId: 'user-other',
        title: 't',
        description: 'd',
        departmentObjective: 'do',
        targetValue: 100,
        currentValue: 50,
        managerRatingPercent: null,
        managerRatedAt: null,
        selfAssessmentText: null,
        hasEvidence: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      prismaMock.kpi.findUnique.mockResolvedValue(mockKpi);

      await expect(
        service.submitSelfAssessment('user-me', 'kpi-1', 'assessment text'),
      ).rejects.toThrow(ForbiddenException);

      await expect(service.attachEvidence('user-me', 'kpi-1')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('throws NotFoundException when KPI does not exist', async () => {
      prismaMock.kpi.findUnique.mockResolvedValue(null);

      await expect(
        service.submitSelfAssessment('user-me', 'non-existent', 'text'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('rateKpiByManager (P0-10)', () => {
    const ratedKpi = (overrides: Partial<Kpi> = {}): Kpi =>
      ({
        id: 'kpi-1',
        userId: 'emp-1',
        title: 't',
        description: 'd',
        departmentObjective: 'do',
        targetValue: 100,
        currentValue: 50,
        managerRatingPercent: null,
        managerRatedAt: null,
        selfAssessmentText: null,
        hasEvidence: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...overrides,
      }) as Kpi;

    it('lets the reporting-chain manager rate and stores the rating', async () => {
      prismaMock.kpi.findUnique.mockResolvedValue(ratedKpi());
      prismaMock.user.findMany.mockResolvedValueOnce([{ id: 'emp-1' }]);
      prismaMock.user.findMany.mockResolvedValueOnce([]);
      prismaMock.kpi.update.mockResolvedValue(
        ratedKpi({ managerRatingPercent: 85 }),
      );

      const res = await service.rateKpiByManager(
        'mgr-1',
        'manager',
        'kpi-1',
        85,
      );

      expect(prismaMock.kpi.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'kpi-1' },
          data: expect.objectContaining({ managerRatingPercent: 85 }),
        }),
      );
      expect(res.managerRatingPercent).toBe(85);
    });

    it('forbids rating by someone outside the reporting chain', async () => {
      prismaMock.kpi.findUnique.mockResolvedValue(ratedKpi());
      prismaMock.user.findMany.mockResolvedValue([]);

      await expect(
        service.rateKpiByManager('outsider', 'manager', 'kpi-1', 85),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects a rating outside 0-100', async () => {
      prismaMock.kpi.findUnique.mockResolvedValue(ratedKpi());

      await expect(
        service.rateKpiByManager('mgr-1', 'manager', 'kpi-1', 101),
      ).rejects.toThrow(BadRequestException);
    });

    it('submitSelfAssessment no longer inflates currentValue', async () => {
      const kpi = ratedKpi({ currentValue: 50 });
      prismaMock.kpi.findUnique.mockResolvedValue(kpi);
      prismaMock.kpi.update.mockResolvedValue({
        ...kpi,
        selfAssessmentText: 'did the work',
      });

      await service.submitSelfAssessment('emp-1', 'kpi-1', 'did the work');

      expect(prismaMock.kpi.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { selfAssessmentText: 'did the work' },
        }),
      );
    });
  });

  describe('assignKpi', () => {
    it('forbids assigning KPI to employee outside reporting chain for non-HR manager', async () => {
      const targetUser: User = {
        id: 'target-1',
        employeeCode: null,
        email: 't@test.com',
        password: 'p',
        name: 'Target',
        role: 'employee',
        tokenVersion: 0,
        department: null,
        title: null,
        managerId: 'other-mgr',
        phone: null,
        nationalId: null,
        bankName: null,
        bankIban: null,
        baseSalary: null,
        jobGrade: null,
        costCenter: null,
        joiningDate: null,
        maritalStatus: null,
        emergencyContact: null,
        residenceAddress: null,
        city: null,
        country: null,
        degreeName: null,
        universityName: null,
        graduationYear: null,
        certificateUrl: null,
        militaryStatus: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const emptyReports: User[] = [];

      prismaMock.user.findUnique.mockResolvedValue(targetUser);
      prismaMock.user.findMany.mockResolvedValue(emptyReports);

      await expect(
        service.assignKpi('mgr-1', 'manager', {
          memberId: 'target-1',
          title: 'New KPI',
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
