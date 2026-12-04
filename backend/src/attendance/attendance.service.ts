import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events/events.gateway';
import { NotificationService } from '../notifications/notification.service';
import { AttendanceStatus, Prisma } from '@prisma/client';
import { ClockInDto } from './dto/clock-in.dto';
import { ClockOutDto } from './dto/clock-out.dto';
import {
  egyptMinutesOfDay,
  formatEgyptTime,
  serverNow,
  startOfEgyptAttendanceDay,
} from '../common/time/egypt-time.util';

const MAX_ACCURACY_METRES = 50;

/**
 * P0-6: a GPS fix older than this is "stale" and the clock action is
 * rejected. 120 seconds covers a fresh fix plus mobile network latency,
 * while a fix older than 2 minutes may be a replayed / cached location
 * from somewhere else. No threshold existed in code before; this value is
 * the policy, stated here and enforced server-side on clock-in and
 * clock-out whenever the client sends locatedAt. (A malicious client can
 * lie about locatedAt, so this is defense-in-depth for honest clients
 * with cached GPS — the server clock, not the client, is always the
 * authoritative event time.)
 */
const MAX_LOCATION_AGE_SECONDS = 120;
/** Small allowance for device/server clock skew on future timestamps. */
const MAX_LOCATION_FUTURE_SECONDS = 60;

export interface GeofenceResult {
  withinRange: boolean;
  distanceMeters: number;
  allowedRadiusMeters: number;
  nearestBranch: string;
}

export interface ClockInResponse {
  id: string;
  date: Date;
  clockInTime: Date | null;
  clockOutTime: Date | null;
  status: AttendanceStatus;
  locationLabel: string;
  distanceMeters: number | null;
}

@Injectable()
export class AttendanceService {
  private readonly logger = new Logger(AttendanceService.name);

  constructor(
    private prisma: PrismaService,
    private events: EventsGateway,
    private notifications: NotificationService,
  ) {}

  async getTodayStatus(userId: string) {
    const now = serverNow();
    const today = startOfEgyptAttendanceDay(now);

    const isFriday = today.getUTCDay() === 5;
    const isHoliday = await this.prisma.companyHoliday.findFirst({
      where: { isActive: true, date: today },
    });
    const isWorkingDay = !isFriday && !isHoliday;

    if (isWorkingDay) {
      const activeLeaves = await this.prisma.leaveRequest.findMany({
        where: {
          userId,
          overallStatus: 'approved',
          startDate: { lte: today },
          endDate: { gte: today },
        },
      });

      if (activeLeaves.length > 0) {
        return {
          date: today,
          status: AttendanceStatus.onLeave,
          locationLabel: 'none',
        };
      }
    }

    const record = await this.prisma.attendanceRecord.findFirst({
      where: { userId, date: today },
    });

    if (record) {
      return record;
    }

    return {
      date: today,
      status: AttendanceStatus.none,
      locationLabel: 'none',
    };
  }

  private getDistanceFromLatLonInM(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number,
  ): number {
    const R = 6371000;
    const dLat = this.deg2rad(lat2 - lat1);
    const dLon = this.deg2rad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.deg2rad(lat1)) *
        Math.cos(this.deg2rad(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  private deg2rad(deg: number): number {
    return deg * (Math.PI / 180);
  }

  private assertCoordinatesValid(
    lat: number,
    lng: number,
    accuracy: number,
  ): void {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new BadRequestException('lat and lng must be finite numbers');
    }
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      throw new BadRequestException('lat or lng out of valid geographic range');
    }
    if (!Number.isFinite(accuracy) || accuracy <= 0) {
      throw new BadRequestException(
        'accuracy must be a positive finite number',
      );
    }
    if (accuracy > MAX_ACCURACY_METRES) {
      throw new BadRequestException(
        `GPS accuracy too low (${accuracy}m). Must be ≤ ${MAX_ACCURACY_METRES}m.`,
      );
    }
  }

  /**
   * Checks whether the given GPS coordinates are within the employee's
   * assigned office branch radius. Only the actor's assigned branch is
   * consulted — other active branches are never used for authorisation.
   */
  async checkGeofence(
    userId: string,
    lat: number,
    lng: number,
    accuracy: number,
  ): Promise<GeofenceResult> {
    this.assertCoordinatesValid(lat, lng, accuracy);

    const employee = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { branch: true },
    });
    if (!employee) throw new NotFoundException('Employee not found');
    if (!employee.branchId || !employee.branch) {
      throw new ForbiddenException(
        'No office branch is assigned to this employee',
      );
    }
    if (!employee.branch.isActive) {
      throw new ForbiddenException('The assigned office branch is inactive');
    }

    const distanceMeters = this.getDistanceFromLatLonInM(
      lat,
      lng,
      employee.branch.latitude,
      employee.branch.longitude,
    );
    return {
      withinRange: distanceMeters + accuracy <= employee.branch.radiusMeters,
      distanceMeters,
      allowedRadiusMeters: employee.branch.radiusMeters,
      nearestBranch: employee.branch.name,
    };
  }

  async clockIn(userId: string, data: ClockInDto): Promise<ClockInResponse> {
    const now = serverNow();
    const today = startOfEgyptAttendanceDay(now);

    // P0-6: reject a stale GPS fix before doing anything else.
    this.assertLocationFresh(data.locatedAt, now);

    const isFriday = today.getUTCDay() === 5;
    const isHoliday = await this.prisma.companyHoliday.findFirst({
      where: { isActive: true, date: today },
    });
    const isWorkingDay = !isFriday && !isHoliday;

    if (isWorkingDay) {
      const activeLeaves = await this.prisma.leaveRequest.findMany({
        where: {
          userId,
          overallStatus: 'approved',
          startDate: { lte: today },
          endDate: { gte: today },
        },
      });

      if (activeLeaves.length > 0) {
        throw new ForbiddenException('APPROVED_LEAVE_ACTIVE');
      }
    }

    let record = await this.prisma.attendanceRecord.findFirst({
      where: { userId, date: today },
    });

    if (record) {
      if (record.clockOutTime !== null) {
        throw new ConflictException('Today attendance is closed');
      }
      if (record.clockInTime !== null) {
        throw new ConflictException('Employee is already clocked in today');
      }
    }

    const geofence = await this.checkGeofence(
      userId,
      data.lat,
      data.lng,
      data.accuracy,
    );
    if (!geofence.withinRange) {
      throw new ForbiddenException(
        `You are ${Math.round(geofence.distanceMeters)}m from ${geofence.nearestBranch}, ` +
          `outside the allowed range (${geofence.allowedRadiusMeters}m).`,
      );
    }

    const locationLabel = geofence.nearestBranch;

    // P0-6: status is computed SERVER-side from the employee's shift, never
    // taken from the client. The old `data.mode` let any client mark itself
    // present / late / workFromHome / onLeave at will.
    const status = await this.resolveClockInStatus(userId, now);

    const updateData = {
      clockInTime: now,
      status,
      locationLabel,
      clockInLat: data.lat,
      clockInLng: data.lng,
      distanceMeters: geofence.distanceMeters,
    };

    if (record) {
      record = await this.prisma.attendanceRecord.update({
        where: { id: record.id },
        data: updateData,
      });
    } else {
      try {
        record = await this.prisma.attendanceRecord.create({
          data: {
            userId,
            date: today,
            ...updateData,
          },
        });
      } catch (error) {
        // P0-5: two concurrent clock-ins race here; the DB unique
        // constraint on (userId, date) rejects the second one. Surface it
        // as a clean 409, never a 500 or a duplicate row.
        if (this.isUniqueConstraintError(error)) {
          throw new ConflictException('Employee is already clocked in today');
        }
        throw error;
      }
    }

    this.events.emitToUser(userId, 'updated', {
      type: 'AttendanceRecord',
      data: record,
    });

    void this.sendAttendanceFcm(userId, record.id, record.clockInTime!);

    return {
      id: record.id,
      date: record.date,
      clockInTime: record.clockInTime,
      clockOutTime: record.clockOutTime,
      status: record.status,
      locationLabel: record.locationLabel,
      distanceMeters: record.distanceMeters,
    };
  }

  private async sendAttendanceFcm(
    userId: string,
    recordId: string,
    clockInTime: Date,
  ): Promise<void> {
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { fcmToken: true },
      });
      if (!user?.fcmToken) return;

      const timeStr = formatEgyptTime(clockInTime);

      await this.notifications.sendToDevice({
        token: user.fcmToken,
        title: '✅ تم تسجيل حضورك',
        body: `تم تسجيل حضورك اليوم الساعة ${timeStr}`,
        data: { type: 'attendance_clock_in', id: recordId },
      });
    } catch (err) {
      this.logger.error(
        `FCM attendance notification failed for userId=${userId}: ${String(err)}`,
      );
    }
  }

  /**
   * P0-6: clock-out now takes the same location payload as clock-in and
   * applies the SAME geofence check (assigned branch, radius, accuracy)
   * and the SAME staleness check. Previously clock-out took no location
   * at all and could be done from anywhere.
   */
  async clockOut(userId: string, data: ClockOutDto) {
    const now = serverNow();
    const today = startOfEgyptAttendanceDay(now);

    const record = await this.prisma.attendanceRecord.findFirst({
      where: { userId, date: today },
    });

    if (!record) {
      throw new NotFoundException('No clock-in record found for today');
    }

    if (record.clockInTime === null) {
      throw new ConflictException('No active clock-in exists today');
    }

    if (record.clockOutTime !== null) {
      throw new ConflictException('Employee is already clocked out today');
    }

    // Same location rules as clock-in: fresh fix + inside assigned branch.
    this.assertLocationFresh(data.locatedAt, now);
    const geofence = await this.checkGeofence(
      userId,
      data.lat,
      data.lng,
      data.accuracy,
    );
    if (!geofence.withinRange) {
      throw new ForbiddenException(
        `You are ${Math.round(geofence.distanceMeters)}m from ${geofence.nearestBranch}, ` +
          `outside the allowed range (${geofence.allowedRadiusMeters}m).`,
      );
    }

    const updated = await this.prisma.attendanceRecord.update({
      where: { id: record.id },
      data: { clockOutTime: now },
    });

    this.events.emitToUser(userId, 'updated', {
      type: 'AttendanceRecord',
      data: updated,
    });
    return updated;
  }

  async getHistory(userId: string) {
    return this.prisma.attendanceRecord.findMany({
      where: { userId },
      orderBy: { date: 'desc' },
      take: 30,
    });
  }

  async getShift(userId: string) {
    return this.prisma.shiftInfo.findFirst({
      where: { userId },
    });
  }

  /**
   * P0-6: present / late is decided here, on the server, from the
   * employee's shift start time (Egypt wall-clock) vs the server clock-in
   * time. Clocking in at or before shift start is present, after it is
   * late. No grace period is applied: no grace value exists anywhere in
   * the codebase, and inventing one would be arbitrary policy — if the
   * business wants a grace window it belongs in ShiftInfo / company
   * settings, not hardcoded here. No shift on file means present.
   * `absent` is derived (no record for a working day), never set here.
   */
  private async resolveClockInStatus(
    userId: string,
    now: Date,
  ): Promise<AttendanceStatus> {
    const shift = await this.prisma.shiftInfo.findFirst({
      where: { userId },
    });
    if (!shift) return AttendanceStatus.present;
    const shiftStartMinutes = egyptMinutesOfDay(shift.startTime);
    const clockInMinutes = egyptMinutesOfDay(now);
    return clockInMinutes <= shiftStartMinutes
      ? AttendanceStatus.present
      : AttendanceStatus.late;
  }

  /**
   * P0-6: rejects a GPS fix whose timestamp is stale relative to the clock
   * action (older than MAX_LOCATION_AGE_SECONDS) or implausibly in the
   * future. Absent locatedAt is accepted during the mobile migration —
   * older clients do not send it — but whenever it IS sent it is enforced.
   */
  private assertLocationFresh(
    locatedAt: string | undefined,
    now: Date,
  ): void {
    if (!locatedAt) return;
    const fixTime = new Date(locatedAt).getTime();
    if (!Number.isFinite(fixTime)) {
      throw new BadRequestException('locatedAt must be a valid date-time');
    }
    const ageSeconds = (now.getTime() - fixTime) / 1000;
    if (ageSeconds > MAX_LOCATION_AGE_SECONDS) {
      throw new BadRequestException(
        `Location fix is stale (${Math.round(ageSeconds)}s old). ` +
          `Must be at most ${MAX_LOCATION_AGE_SECONDS}s old.`,
      );
    }
    if (ageSeconds < -MAX_LOCATION_FUTURE_SECONDS) {
      throw new BadRequestException(
        'Location fix timestamp is in the future',
      );
    }
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
  }

  // P0-6 break: REMOVED. startBreak/endBreak were fake — they returned a
  // static "Break started/ended" string, recorded nothing server-side
  // (no times, no persistence), so any break UI built on them was fiction.
  // A real break needs a Break model + policy (a new feature, not a P0
  // fix), so the endpoints are deleted instead of left fake. The mobile /
  // web break UI must be removed by the frontend agent (see MANIFEST).
}
