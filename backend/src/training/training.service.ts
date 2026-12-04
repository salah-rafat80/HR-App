import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  TrainingCourse,
  TrainingEnrollment,
  TrainingEnrollmentStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events/events.gateway';
import { KpiService } from '../kpi/kpi.service';
import { CreateTrainingCourseDto } from './dto/create-training-course.dto';
import { UpdateTrainingCourseDto } from './dto/update-training-course.dto';

export type TrainingViewerRole = string;

export type EnrollmentWithCourse = TrainingEnrollment & {
  course: TrainingCourse;
};

export type EnrollmentWithCourseAndUser = EnrollmentWithCourse & {
  user: {
    id: string;
    name: string;
    employeeCode: string | null;
    department: string | null;
  };
};

/**
 * The single source of truth for enrollment status. The client never sends
 * a status — it sends progress (0–100) and the server derives this.
 * Pure function, unit-tested in `training.service.spec.ts`.
 */
export function deriveEnrollmentStatus(
  progress: number,
): TrainingEnrollmentStatus {
  if (progress >= 100) return TrainingEnrollmentStatus.completed;
  if (progress > 0) return TrainingEnrollmentStatus.in_progress;
  return TrainingEnrollmentStatus.enrolled;
}

@Injectable()
export class TrainingService {
  private readonly logger = new Logger(TrainingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
    private readonly kpiService: KpiService,
  ) {}

  // ── Courses ──────────────────────────────────────────────────────────────

  async listCourses(
    viewerId: string,
    viewerRole: TrainingViewerRole,
    opts: { mandatoryOnly?: boolean; includeInactive?: boolean } = {},
  ) {
    const canSeeInactive =
      opts.includeInactive === true &&
      (viewerRole === 'hrAdmin' || viewerRole === 'superAdmin');

    const courses = await this.prisma.trainingCourse.findMany({
      where: {
        ...(opts.mandatoryOnly ? { isMandatory: true } : {}),
        ...(canSeeInactive ? {} : { isActive: true }),
      },
      include: { enrollments: { where: { userId: viewerId } } },
      orderBy: [{ isMandatory: 'desc' }, { title: 'asc' }],
    });
    return courses.map((c) =>
      this.toCourseResponse(c, c.enrollments?.[0] ?? null),
    );
  }

  async getCourse(viewerId: string, courseId: string) {
    const course = await this.prisma.trainingCourse.findUnique({
      where: { id: courseId },
      include: { enrollments: { where: { userId: viewerId } } },
    });
    if (!course) throw new NotFoundException('Course not found');
    return this.toCourseResponse(course, course.enrollments?.[0] ?? null);
  }

  async createCourse(dto: CreateTrainingCourseDto, actorId: string) {
    const course = await this.prisma.trainingCourse.create({
      data: {
        title: dto.title,
        description: dto.description ?? null,
        category: dto.category,
        durationDays: dto.durationDays,
        isMandatory: dto.isMandatory ?? false,
      },
    });
    await this.writeAudit(actorId, 'training.course.created', 'TrainingCourse', course.id, {
      title: course.title,
      category: course.category,
    });
    this.events.emitEntityUpdated('TrainingCourse', 'created', course);
    return this.toCourseResponse(course, null);
  }

  async updateCourse(
    courseId: string,
    dto: UpdateTrainingCourseDto,
    actorId: string,
  ) {
    const existing = await this.prisma.trainingCourse.findUnique({
      where: { id: courseId },
    });
    if (!existing) throw new NotFoundException('Course not found');

    const course = await this.prisma.trainingCourse.update({
      where: { id: courseId },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description }
          : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.durationDays !== undefined
          ? { durationDays: dto.durationDays }
          : {}),
        ...(dto.isMandatory !== undefined
          ? { isMandatory: dto.isMandatory }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: { enrollments: { where: { userId: actorId } } },
    });
    await this.writeAudit(actorId, 'training.course.updated', 'TrainingCourse', course.id, {
      title: course.title,
    });
    this.events.emitEntityUpdated('TrainingCourse', 'updated', course);
    return this.toCourseResponse(
      course,
      course.enrollments?.[0] ?? null,
    );
  }

  // ── Enrollments ──────────────────────────────────────────────────────────

  async enroll(courseId: string, userId: string) {
    const course = await this.prisma.trainingCourse.findUnique({
      where: { id: courseId },
    });
    if (!course || !course.isActive) {
      throw new NotFoundException('Course not found');
    }

    let enrollment: EnrollmentWithCourse;
    try {
      enrollment = await this.prisma.trainingEnrollment.create({
        data: { userId, courseId },
        include: { course: true },
      });
    } catch (err) {
      // The @@unique([userId, courseId]) constraint is the race guard:
      // two concurrent enroll taps can only ever create one row.
      if (
        err &&
        typeof err === 'object' &&
        (err as { code?: string }).code === 'P2002'
      ) {
        throw new ConflictException('Already enrolled in this course');
      }
      throw err;
    }

    await this.writeAudit(userId, 'training.enrolled', 'TrainingEnrollment', enrollment.id, {
      courseId,
      courseTitle: course.title,
    });
    this.events.emitEntityUpdated('TrainingEnrollment', 'created', enrollment);
    return this.toEnrollmentResponse(enrollment);
  }

  async getMyEnrollments(userId: string) {
    const enrollments = await this.prisma.trainingEnrollment.findMany({
      where: { userId },
      include: { course: true },
      orderBy: { createdAt: 'desc' },
    });
    return enrollments.map((e) => this.toEnrollmentResponse(e));
  }

  async getMyCertifications(userId: string) {
    const completed = await this.prisma.trainingEnrollment.findMany({
      where: { userId, status: TrainingEnrollmentStatus.completed },
      include: { course: true },
      orderBy: { completedAt: 'desc' },
    });
    return completed.map((e) => ({
      id: e.id,
      title: e.course.title,
      dateEarned: e.completedAt,
    }));
  }

  /**
   * HR overview of enrollments. HR roles see everyone; a manager / team lead
   * sees only their reporting subtree (same BFS as `KpiService`).
   * Employees do not reach this method — the route guard rejects them.
   */
  async listEnrollments(viewerId: string, viewerRole: TrainingViewerRole) {
    let where: { userId?: { in: string[] } } = {};
    if (viewerRole !== 'hr' && viewerRole !== 'hrAdmin' && viewerRole !== 'superAdmin') {
      const managedIds = await this.kpiService.getManagedUserIds(viewerId);
      if (managedIds.length === 0) return [];
      where = { userId: { in: managedIds } };
    }

    const enrollments = await this.prisma.trainingEnrollment.findMany({
      where,
      include: {
        course: true,
        user: {
          select: { id: true, name: true, employeeCode: true, department: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return enrollments.map((e) => this.toEnrollmentResponse(e, true));
  }

  async updateProgress(
    enrollmentId: string,
    userId: string,
    progress: number,
  ) {
    const enrollment = await this.prisma.trainingEnrollment.findUnique({
      where: { id: enrollmentId },
      include: { course: true },
    });
    if (!enrollment) throw new NotFoundException('Enrollment not found');
    if (enrollment.userId !== userId) {
      throw new ForbiddenException(
        'You can only update your own training progress',
      );
    }

    const status = deriveEnrollmentStatus(progress);
    const wasCompleted =
      enrollment.status === TrainingEnrollmentStatus.completed;
    const becomesCompleted = status === TrainingEnrollmentStatus.completed;

    const updated = await this.prisma.trainingEnrollment.update({
      where: { id: enrollmentId },
      data: {
        progress,
        status,
        // Stamp completion when progress first reaches 100; clear it again
        // if progress is moved back below 100, so the certificate list
        // can never show a course that is no longer complete.
        completedAt: becomesCompleted
          ? (enrollment.completedAt ?? new Date())
          : null,
      },
      include: { course: true },
    });

    await this.writeAudit(
      userId,
      becomesCompleted && !wasCompleted
        ? 'training.completed'
        : 'training.progress.updated',
      'TrainingEnrollment',
      updated.id,
      { courseId: updated.courseId, progress },
    );
    this.events.emitEntityUpdated('TrainingEnrollment', 'updated', updated);
    return this.toEnrollmentResponse(updated);
  }

  // ── Response shaping ─────────────────────────────────────────────────────

  /**
   * One course, annotated with the *caller's* enrollment only. `progress`
   * is the stored 0–100 int; Flutter divides by 100 for its 0–1
   * `progressPercent`. `status`/`enrollmentId` are null when not enrolled.
   */
  toCourseResponse(
    course: TrainingCourse,
    enrollment: TrainingEnrollment | null,
  ) {
    return {
      id: course.id,
      title: course.title,
      description: course.description,
      category: course.category,
      durationDays: course.durationDays,
      isMandatory: course.isMandatory,
      isActive: course.isActive,
      isEnrolled: enrollment !== null,
      status: enrollment?.status ?? null,
      progress: enrollment?.progress ?? 0,
      enrollmentId: enrollment?.id ?? null,
      createdAt: course.createdAt,
      updatedAt: course.updatedAt,
    };
  }

  toEnrollmentResponse(
    enrollment: EnrollmentWithCourse | EnrollmentWithCourseAndUser,
    includeUser = false,
  ) {
    const base = {
      id: enrollment.id,
      userId: enrollment.userId,
      courseId: enrollment.courseId,
      status: enrollment.status,
      progress: enrollment.progress,
      completedAt: enrollment.completedAt,
      createdAt: enrollment.createdAt,
      updatedAt: enrollment.updatedAt,
      course: this.toCourseResponse(enrollment.course, enrollment),
    };
    if (includeUser && 'user' in enrollment && enrollment.user) {
      return { ...base, user: enrollment.user };
    }
    return base;
  }

  private async writeAudit(
    actorUserId: string,
    action: string,
    targetType: string,
    targetId: string,
    metadata: Record<string, unknown>,
  ) {
    try {
      await this.prisma.auditLog.create({
        data: { actorUserId, action, targetType, targetId, metadata },
      });
    } catch (err) {
      // Auditing must never fail the user's request.
      this.logger.error(`AuditLog write failed (${action}): ${err}`);
    }
  }
}
