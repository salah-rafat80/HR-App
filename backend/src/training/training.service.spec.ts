/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-explicit-any */
import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  TrainingService,
  deriveEnrollmentStatus,
} from './training.service';
import { TrainingEnrollmentStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events/events.gateway';
import { KpiService } from '../kpi/kpi.service';

const COURSE = {
  id: 'course-1',
  title: 'Data Privacy & Compliance 101',
  description: 'Handling personal data the lawful way.',
  category: 'compliance',
  durationDays: 2,
  isMandatory: true,
  isActive: true,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
};

const ENROLLMENT = {
  id: 'enr-1',
  userId: 'user-emp-001',
  courseId: 'course-1',
  status: TrainingEnrollmentStatus.enrolled,
  progress: 0,
  completedAt: null,
  createdAt: new Date('2026-01-02T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  course: COURSE,
};

function buildModule(prismaOverrides: Record<string, any> = {}) {
  const prisma = {
    trainingCourse: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    trainingEnrollment: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    ...prismaOverrides,
  };
  const events = { emitEntityUpdated: jest.fn() };
  const kpiService = { getManagedUserIds: jest.fn() };
  return { prisma, events, kpiService };
}

async function buildService(overrides: Record<string, any> = {}) {
  const { prisma, events, kpiService } = buildModule(overrides);
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      TrainingService,
      { provide: PrismaService, useValue: prisma },
      { provide: EventsGateway, useValue: events },
      { provide: KpiService, useValue: kpiService },
    ],
  }).compile();
  return {
    service: module.get<TrainingService>(TrainingService),
    prisma,
    events,
    kpiService,
  };
}

describe('deriveEnrollmentStatus', () => {
  it('maps 0 to enrolled, 1–99 to in_progress, 100 to completed', () => {
    expect(deriveEnrollmentStatus(0)).toBe(
      TrainingEnrollmentStatus.enrolled,
    );
    expect(deriveEnrollmentStatus(1)).toBe(
      TrainingEnrollmentStatus.in_progress,
    );
    expect(deriveEnrollmentStatus(99)).toBe(
      TrainingEnrollmentStatus.in_progress,
    );
    expect(deriveEnrollmentStatus(100)).toBe(
      TrainingEnrollmentStatus.completed,
    );
  });
});

describe('TrainingService.listCourses', () => {
  it('hides inactive courses from employees even with includeInactive=true', async () => {
    const { service, prisma } = await buildService();
    prisma.trainingCourse.findMany.mockResolvedValue([
      { ...COURSE, enrollments: [] },
    ]);
    const courses = await service.listCourses('u1', 'employee', {
      includeInactive: true,
    });
    expect(courses).toHaveLength(1);
    expect(prisma.trainingCourse.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isActive: true }),
      }),
    );
  });

  it('shows inactive courses to hrAdmin when includeInactive=true', async () => {
    const { service, prisma } = await buildService();
    prisma.trainingCourse.findMany.mockResolvedValue([]);
    await service.listCourses('u1', 'hrAdmin', { includeInactive: true });
    expect(prisma.trainingCourse.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.not.objectContaining({ isActive: true }),
      }),
    );
  });

  it('filters to mandatory courses when requested', async () => {
    const { service, prisma } = await buildService();
    prisma.trainingCourse.findMany.mockResolvedValue([]);
    await service.listCourses('u1', 'employee', { mandatoryOnly: true });
    expect(prisma.trainingCourse.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isMandatory: true }),
      }),
    );
  });

  it('annotates a course with the caller enrollment only', async () => {
    const { service, prisma } = await buildService();
    prisma.trainingCourse.findMany.mockResolvedValue([
      { ...COURSE, enrollments: [{ ...ENROLLMENT, progress: 40 }] },
    ]);
    const [course] = await service.listCourses('user-emp-001', 'employee');
    expect(course.isEnrolled).toBe(true);
    expect(course.progress).toBe(40);
    expect(course.enrollmentId).toBe('enr-1');
  });
});

describe('TrainingService.enroll', () => {
  it('rejects enrollment in a missing or inactive course', async () => {
    const { service, prisma } = await buildService();
    prisma.trainingCourse.findUnique.mockResolvedValue(null);
    await expect(service.enroll('missing', 'u1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    prisma.trainingCourse.findUnique.mockResolvedValue({
      ...COURSE,
      isActive: false,
    });
    await expect(service.enroll('course-1', 'u1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('maps the unique-violation race to 409 instead of creating a duplicate', async () => {
    const { service, prisma } = await buildService();
    prisma.trainingCourse.findUnique.mockResolvedValue(COURSE);
    prisma.trainingEnrollment.create.mockRejectedValue({ code: 'P2002' });
    await expect(service.enroll('course-1', 'u1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('creates the enrollment, audits it, and emits the socket event', async () => {
    const { service, prisma, events } = await buildService();
    prisma.trainingCourse.findUnique.mockResolvedValue(COURSE);
    prisma.trainingEnrollment.create.mockResolvedValue(ENROLLMENT);
    const result = await service.enroll('course-1', 'user-emp-001');
    expect(result.id).toBe('enr-1');
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'training.enrolled' }),
      }),
    );
    expect(events.emitEntityUpdated).toHaveBeenCalledWith(
      'TrainingEnrollment',
      'created',
      expect.anything(),
    );
  });
});

describe('TrainingService.updateProgress', () => {
  it('rejects progress updates from anyone but the enrollment owner', async () => {
    const { service, prisma } = await buildService();
    prisma.trainingEnrollment.findUnique.mockResolvedValue(ENROLLMENT);
    await expect(
      service.updateProgress('enr-1', 'someone-else', 50),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('marks 100 as completed and stamps completedAt', async () => {
    const { service, prisma } = await buildService();
    prisma.trainingEnrollment.findUnique.mockResolvedValue(ENROLLMENT);
    prisma.trainingEnrollment.update.mockImplementation(async ({ data }: any) => ({
      ...ENROLLMENT,
      ...data,
    }));
    const updated = await service.updateProgress('enr-1', 'user-emp-001', 100);
    expect(updated.status).toBe(TrainingEnrollmentStatus.completed);
    expect(updated.completedAt).toBeInstanceOf(Date);
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'training.completed' }),
      }),
    );
  });

  it('clears completedAt when progress drops back below 100', async () => {
    const { service, prisma } = await buildService();
    const completed = {
      ...ENROLLMENT,
      status: TrainingEnrollmentStatus.completed,
      progress: 100,
      completedAt: new Date('2026-01-05T00:00:00.000Z'),
    };
    prisma.trainingEnrollment.findUnique.mockResolvedValue(completed);
    prisma.trainingEnrollment.update.mockImplementation(async ({ data }: any) => ({
      ...completed,
      ...data,
    }));
    const updated = await service.updateProgress('enr-1', 'user-emp-001', 50);
    expect(updated.status).toBe(TrainingEnrollmentStatus.in_progress);
    expect(updated.completedAt).toBeNull();
  });

  it('keeps 0 as enrolled', async () => {
    const { service, prisma } = await buildService();
    prisma.trainingEnrollment.findUnique.mockResolvedValue({
      ...ENROLLMENT,
      status: TrainingEnrollmentStatus.in_progress,
      progress: 40,
    });
    prisma.trainingEnrollment.update.mockImplementation(async ({ data }: any) => ({
      ...ENROLLMENT,
      ...data,
    }));
    const updated = await service.updateProgress('enr-1', 'user-emp-001', 0);
    expect(updated.status).toBe(TrainingEnrollmentStatus.enrolled);
  });
});

describe('TrainingService.listEnrollments', () => {
  it('lets HR see every enrollment with the employee attached', async () => {
    const { service, prisma } = await buildService();
    prisma.trainingEnrollment.findMany.mockResolvedValue([
      {
        ...ENROLLMENT,
        user: {
          id: 'user-emp-001',
          name: 'Test Employee',
          employeeCode: 'TEST-EMP-001',
          department: 'IT',
        },
      },
    ]);
    const rows = await service.listEnrollments('u-hr', 'hr');
    expect(rows).toHaveLength(1);
    expect((rows[0] as any).user.name).toBe('Test Employee');
    expect(prisma.trainingEnrollment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} }),
    );
  });

  it('scopes a manager to their reporting subtree', async () => {
    const { service, prisma, kpiService } = await buildService();
    kpiService.getManagedUserIds.mockResolvedValue(['user-emp-001']);
    prisma.trainingEnrollment.findMany.mockResolvedValue([]);
    await service.listEnrollments('u-mgr', 'manager');
    expect(kpiService.getManagedUserIds).toHaveBeenCalledWith('u-mgr');
    expect(prisma.trainingEnrollment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: { in: ['user-emp-001'] } },
      }),
    );
  });

  it('returns an empty list for a manager with no reports without querying', async () => {
    const { service, prisma, kpiService } = await buildService();
    kpiService.getManagedUserIds.mockResolvedValue([]);
    const rows = await service.listEnrollments('u-mgr', 'manager');
    expect(rows).toEqual([]);
    expect(prisma.trainingEnrollment.findMany).not.toHaveBeenCalled();
  });
});

describe('TrainingService.getMyCertifications', () => {
  it('derives certificates from completed enrollments only', async () => {
    const { service, prisma } = await buildService();
    prisma.trainingEnrollment.findMany.mockResolvedValue([
      {
        ...ENROLLMENT,
        status: TrainingEnrollmentStatus.completed,
        progress: 100,
        completedAt: new Date('2026-01-05T00:00:00.000Z'),
      },
    ]);
    const certs = await service.getMyCertifications('user-emp-001');
    expect(certs).toHaveLength(1);
    expect(certs[0]).toEqual({
      id: 'enr-1',
      title: 'Data Privacy & Compliance 101',
      dateEarned: new Date('2026-01-05T00:00:00.000Z'),
    });
    expect(prisma.trainingEnrollment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: TrainingEnrollmentStatus.completed,
        }),
      }),
    );
  });
});
