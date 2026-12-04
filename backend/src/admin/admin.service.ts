import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import * as bcrypt from 'bcrypt';

const BCRYPT_SALT_ROUNDS = 10;

/** User fields safe to return — the password hash is never exposed. */
const SAFE_USER_SELECT = {
  id: true,
  employeeCode: true,
  email: true,
  name: true,
  role: true,
  isActive: true,
  department: true,
  title: true,
  managerId: true,
  branchId: true,
  baseSalary: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class AdminService {
  constructor(private prisma: PrismaService) {}

  /**
   * P0-9c: create an employee. Admin / Super-Admin only (enforced by
   * RolesGuard on the controller, re-checked here by the caller contract).
   * The password is supplied by the admin in the request body and hashed
   * immediately; it is never stored or logged in plaintext.
   */
  async createEmployee(actorUserId: string, data: CreateEmployeeDto) {
    const email = data.email
      ? data.email.trim().toLowerCase()
      : `${data.employeeCode.toLowerCase()}@demo.com`;

    const [codeTaken, emailTaken] = await Promise.all([
      this.prisma.user.findUnique({
        where: { employeeCode: data.employeeCode },
        select: { id: true },
      }),
      this.prisma.user.findUnique({
        where: { email },
        select: { id: true },
      }),
    ]);
    if (codeTaken) {
      throw new ConflictException('EMPLOYEE_CODE_ALREADY_EXISTS');
    }
    if (emailTaken) {
      throw new ConflictException('EMAIL_ALREADY_EXISTS');
    }

    if (data.managerId) {
      const manager = await this.prisma.user.findUnique({
        where: { id: data.managerId },
        select: { id: true, isActive: true },
      });
      if (!manager || !manager.isActive) {
        throw new BadRequestException('INVALID_MANAGER');
      }
    }

    const passwordHash = await bcrypt.hash(data.password, BCRYPT_SALT_ROUNDS);

    const created = await this.prisma.user.create({
      data: {
        employeeCode: data.employeeCode,
        email,
        password: passwordHash,
        name: data.name,
        role: data.role,
        department: data.department ?? null,
        title: data.title ?? null,
        managerId: data.managerId ?? null,
        baseSalary:
          data.baseSalary === undefined ? null : data.baseSalary,
      },
      select: SAFE_USER_SELECT,
    });

    await this.prisma.auditLog.create({
      data: {
        actorUserId,
        action: 'ADMIN_CREATE_EMPLOYEE',
        targetType: 'User',
        targetId: created.id,
        metadata: {
          employeeCode: created.employeeCode,
          role: created.role,
        },
      },
    });

    return created;
  }

  /**
   * P0-9c: reset a user's password. Admin / Super-Admin only. The reset
   * revokes the user's existing tokens through the P0-3 mechanism
   * (tokenVersion bump + passwordChangedAt) in the SAME update as the new
   * hash, so no previously issued access or refresh token survives the
   * reset — the user must log in again with the new password.
   */
  async resetPassword(
    actorUserId: string,
    targetUserId: string,
    data: ResetPasswordDto,
  ) {
    const target = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, employeeCode: true },
    });
    if (!target) {
      throw new NotFoundException('User not found');
    }

    const passwordHash = await bcrypt.hash(
      data.newPassword,
      BCRYPT_SALT_ROUNDS,
    );

    await this.prisma.user.update({
      where: { id: targetUserId },
      data: {
        password: passwordHash,
        passwordChangedAt: new Date(),
        tokenVersion: { increment: 1 },
      },
    });

    await this.prisma.auditLog.create({
      data: {
        actorUserId,
        action: 'ADMIN_RESET_PASSWORD',
        targetType: 'User',
        targetId: targetUserId,
        metadata: { employeeCode: target.employeeCode },
      },
    });

    return {
      success: true,
      message:
        'Password reset successfully. Existing sessions were revoked.',
    };
  }
}
