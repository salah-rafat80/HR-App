import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events/events.gateway';
import { PayrollStatus, PayslipLineItemType } from '@prisma/client';

/**
 * P0-4: company-wide standard allowance / deduction schedule. These amounts
 * are uniform for every employee by company policy — they are NOT
 * per-employee salary data. Per-employee base salary comes from the
 * employee's own stored User.baseSalary (see approveRun). A per-employee
 * allowance/deduction configuration (and a real tax engine) is a follow-up,
 * not invented here.
 */
const STANDARD_ALLOWANCES = [
  { label: 'housing_allowance', amount: 3000.0 },
  { label: 'transport_allowance', amount: 1000.0 },
];
const STANDARD_DEDUCTIONS = [
  { label: 'tax_deduction', amount: 500.0 },
  { label: 'social_insurance', amount: 1200.0 },
];

/** Roles allowed to receive payroll-run events over the socket. */
const PAYROLL_AUDIENCE_ROLES = ['hr', 'hrAdmin', 'superAdmin'];

export interface SkippedPayrollEmployee {
  userId: string;
  employeeCode: string | null;
  reason: string;
}

@Injectable()
export class PayrollService {
  constructor(
    private prisma: PrismaService,
    private events: EventsGateway,
  ) {}

  // Employee-facing endpoints
  async getPayslips(userId: string) {
    return this.prisma.payslip.findMany({
      where: { userId },
      include: { lineItems: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getPayslipDetail(userId: string, monthLabel: string) {
    const payslip = await this.prisma.payslip.findFirst({
      where: { userId, monthLabel },
      include: { lineItems: true },
    });
    if (!payslip) {
      throw new NotFoundException(`Payslip for ${monthLabel} not found`);
    }
    return payslip;
  }

  async getYtdSummary(userId: string) {
    const payslips = await this.prisma.payslip.findMany({
      where: { userId },
      include: { lineItems: true },
    });

    let totalEarnings = 0;
    let totalDeductions = 0;

    for (const payslip of payslips) {
      totalEarnings += Number(payslip.baseSalary);
      for (const item of payslip.lineItems) {
        const amt = Number(item.amount);
        if (item.type === PayslipLineItemType.allowance) {
          totalEarnings += amt;
        } else if (item.type === PayslipLineItemType.deduction) {
          totalDeductions += amt;
        }
      }
    }

    return {
      totalEarnings,
      totalDeductions,
    };
  }

  async getCurrentBonusNotice(userId: string) {
    return this.prisma.bonusNotice.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Admin-facing endpoints
  async getPayrollRuns() {
    return this.prisma.payrollRun.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  async createRun(periodLabel: string) {
    const existing = await this.prisma.payrollRun.findFirst({
      where: { periodLabel },
    });
    if (existing) {
      throw new BadRequestException(
        `Payroll run for ${periodLabel} already exists`,
      );
    }

    const run = await this.prisma.payrollRun.create({
      data: {
        periodLabel,
        status: PayrollStatus.draft,
        totalAmount: 0,
        employeeCount: 0,
      },
    });

    this.events.emitEntityUpdatedToRoles(
      'PayrollRun',
      'created',
      PAYROLL_AUDIENCE_ROLES,
      run,
    );
    return run;
  }

  async processRun(runId: string) {
    const run = await this.prisma.payrollRun.findUnique({
      where: { id: runId },
    });
    if (!run) throw new NotFoundException('Payroll run not found');
    if (run.status !== PayrollStatus.draft) {
      throw new BadRequestException('Can only process draft payroll runs');
    }

    const updated = await this.prisma.payrollRun.update({
      where: { id: runId },
      data: { status: PayrollStatus.pendingApproval },
    });

    this.events.emitEntityUpdatedToRoles(
      'PayrollRun',
      'updated',
      PAYROLL_AUDIENCE_ROLES,
      updated,
    );
    return updated;
  }

  /**
   * P0-4: approve a pending run and generate real payslips.
   *
   * - Base salary comes from each employee's own stored User.baseSalary.
   *   Employees with no stored salary are SKIPPED (listed in
   *   skippedEmployees) — payroll is refused for them instead of using a
   *   fake default. The old hardcoded base (12000 for everyone) and the
   *   hardcoded 5000 "Performance Bonus" notice are deleted; no bonus is
   *   created because no real bonus data exists.
   * - Every role gets a payslip (employees, team leads, managers, HR,
   *   admins) — managers were previously excluded entirely.
   * - The whole run (all payslips + line items + run totals + status) is
   *   created inside ONE Prisma $transaction: either every payslip lands
   *   or none does. Socket events are emitted only after commit.
   * - State machine: draft -> pendingApproval -> approved -> paid.
   *   This step moves pendingApproval -> approved only.
   */
  async approveRun(runId: string) {
    const run = await this.prisma.payrollRun.findUnique({
      where: { id: runId },
    });
    if (!run) throw new NotFoundException('Payroll run not found');
    if (run.status !== PayrollStatus.pendingApproval) {
      throw new BadRequestException(
        'Can only approve runs that are pending approval',
      );
    }

    // All active staff, every role — not just role 'employee'.
    const employees = await this.prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, employeeCode: true, baseSalary: true },
    });

    const skippedEmployees: SkippedPayrollEmployee[] = [];
    const payable = employees.filter((employee) => {
      if (employee.baseSalary === null || employee.baseSalary === undefined) {
        skippedEmployees.push({
          userId: employee.id,
          employeeCode: employee.employeeCode,
          reason: 'NO_STORED_SALARY',
        });
        return false;
      }
      return true;
    });

    const totalAllowances = STANDARD_ALLOWANCES.reduce(
      (sum, item) => sum + item.amount,
      0,
    );
    const totalDeductions = STANDARD_DEDUCTIONS.reduce(
      (sum, item) => sum + item.amount,
      0,
    );

    const { updated, createdPayslips, totalAmount } =
      await this.prisma.$transaction(async (tx) => {
        let total = 0;
        const created: { userId: string; payslip: unknown }[] = [];

        for (const employee of payable) {
          const existingPayslip = await tx.payslip.findFirst({
            where: { userId: employee.id, payrollRunId: run.id },
          });
          if (existingPayslip) continue;

          const baseSalary = Number(employee.baseSalary);
          const netPay = baseSalary + totalAllowances - totalDeductions;

          const payslip = await tx.payslip.create({
            data: {
              userId: employee.id,
              monthLabel: run.periodLabel,
              baseSalary,
              netPay,
              payrollRunId: run.id,
              lineItems: {
                create: [
                  ...STANDARD_ALLOWANCES.map((item) => ({
                    label: item.label,
                    amount: item.amount,
                    type: PayslipLineItemType.allowance,
                  })),
                  ...STANDARD_DEDUCTIONS.map((item) => ({
                    label: item.label,
                    amount: item.amount,
                    type: PayslipLineItemType.deduction,
                  })),
                ],
              },
            },
            include: { lineItems: true },
          });

          total += netPay;
          created.push({ userId: employee.id, payslip });
        }

        const updatedRun = await tx.payrollRun.update({
          where: { id: runId },
          data: {
            status: PayrollStatus.approved,
            totalAmount: total,
            employeeCount: created.length,
          },
        });

        return { updated: updatedRun, createdPayslips: created, totalAmount: total };
      });

    // Post-commit only: payslips go to their owner alone, the run update
    // goes to HR roles only. No global broadcast (P0-2).
    for (const { userId, payslip } of createdPayslips) {
      this.events.emitToUser(userId, 'created', {
        type: 'Payslip',
        data: payslip,
      });
    }
    this.events.emitEntityUpdatedToRoles(
      'PayrollRun',
      'updated',
      PAYROLL_AUDIENCE_ROLES,
      updated,
    );

    return { ...updated, skippedEmployees };
  }

  /**
   * P0-4: explicit paid transition. Only an approved run can be marked
   * paid — never directly from draft or pendingApproval, and never twice.
   * The actual money movement happens outside this system; this records
   * the state transition.
   */
  async markPaid(runId: string) {
    const run = await this.prisma.payrollRun.findUnique({
      where: { id: runId },
    });
    if (!run) throw new NotFoundException('Payroll run not found');
    if (run.status !== PayrollStatus.approved) {
      throw new BadRequestException('Can only mark approved runs as paid');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      return tx.payrollRun.update({
        where: { id: runId },
        data: { status: PayrollStatus.paid },
      });
    });

    this.events.emitEntityUpdatedToRoles(
      'PayrollRun',
      'updated',
      PAYROLL_AUDIENCE_ROLES,
      updated,
    );
    return updated;
  }
}
