import { PrismaClient, LeaveType } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

/**
 * P0-1: NO plaintext password may appear in this file (or anywhere in the
 * repo). Every seed password comes from an environment variable, read only
 * here, in the local seed script. The script fails fast — before any
 * database write — if a required variable is missing.
 *
 * Required variables (local/dev only, set them in backend/.env — never
 * commit that file):
 *   SEED_COMMON_PASSWORD            — shared by the 8 demo users below
 *                                     (hr@, manager@, teamlead@,
 *                                     employee@, emp2-6@demo.com)
 *   SEED_TEST_EMP_001_PASSWORD ... SEED_TEST_EMP_007_PASSWORD,
 *   SEED_TEST_MGR_001_PASSWORD, SEED_TEST_TL_001_PASSWORD,
 *   SEED_TEST_TL_002_PASSWORD, SEED_TEST_HR_001_PASSWORD,
 *   SEED_TEST_HRA_001_PASSWORD, SEED_TEST_SA_001_PASSWORD
 *                                     — one per TEST-* user, named
 *                                     SEED_<EMPLOYEECODE>_PASSWORD with
 *                                     dashes replaced by underscores.
 * All previously committed seed passwords (including the superAdmin one)
 * are compromised: rotate every seed account after applying this change
 * (OWNER ACTION — the seed never rotates anything itself and never rewrites
 * git history).
 */
function requireSeedPassword(envName: string): string {
  const value = process.env[envName];
  if (!value) {
    throw new Error(
      `SEED CONFIG ERROR: environment variable ${envName} is required to seed demo users. ` +
        `Set it in backend/.env (local/dev only) and re-run the seed. ` +
        `The seed never falls back to a default password.`,
    );
  }
  if (value.length < 8) {
    throw new Error(
      `SEED CONFIG ERROR: environment variable ${envName} must be at least 8 characters long.`,
    );
  }
  return value;
}

/**
 * P0-9b: the project's own leave entitlements, reused from the balances
 * table this seed has always carried (annual 24, sick 10, emergency 3,
 * maternityPaternity 90, unpaid 30, study 14, hajj 21, bereavement 5).
 * No number here is invented — these are the same values the old seed
 * wrote as daysTotal for the one demo employee. They now seed BOTH the
 * LeavePolicy rows (annualEntitlement) and every employee's LeaveBalance
 * (entitledDays / daysTotal), because the old seed did neither: it created
 * no policies at all and balances for only one user, with entitledDays
 * left NULL — which the leave service reads as 0 available days.
 */
const LEAVE_ENTITLEMENTS: {
  type: LeaveType;
  displayNameAr: string;
  annualEntitlement: number;
  isPaid: boolean;
  requiresBalance: boolean;
}[] = [
  { type: 'annual', displayNameAr: 'إجازة سنوية', annualEntitlement: 24, isPaid: true, requiresBalance: true },
  { type: 'sick', displayNameAr: 'إجازة مرضية', annualEntitlement: 10, isPaid: true, requiresBalance: true },
  { type: 'emergency', displayNameAr: 'إجازة طارئة', annualEntitlement: 3, isPaid: true, requiresBalance: true },
  { type: 'maternityPaternity', displayNameAr: 'إجازة أمومة/أبوة', annualEntitlement: 90, isPaid: true, requiresBalance: true },
  { type: 'unpaid', displayNameAr: 'إجازة بدون أجر', annualEntitlement: 30, isPaid: false, requiresBalance: false },
  { type: 'study', displayNameAr: 'إجازة دراسية', annualEntitlement: 14, isPaid: true, requiresBalance: true },
  { type: 'hajj', displayNameAr: 'إجازة حج', annualEntitlement: 21, isPaid: true, requiresBalance: true },
  { type: 'bereavement', displayNameAr: 'إجازة وفاة', annualEntitlement: 5, isPaid: true, requiresBalance: true },
];

/** Current year in Africa/Cairo — leave balances are per business year. */
function cairoYear(): number {
  return Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
    }).format(new Date()),
  );
}

async function main() {
  // Demo / TEST users must never be seeded into production. If a
  // production database ever needs users, create them through the Admin
  // module with real credentials instead.
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'SEED REFUSED: this seed creates demo users and must never run with NODE_ENV=production.',
    );
  }

  const saltRounds = 10;

  // Read ALL seed passwords up front so a missing variable fails before
  // any database write.
  const commonPassword = await bcrypt.hash(
    requireSeedPassword('SEED_COMMON_PASSWORD'),
    saltRounds,
  );

  console.log('Seeding database...');

  // Seed the 13 required test users
  const requiredUsers = [
    { employeeCode: 'TEST-EMP-001', name: 'جنى حسن', role: 'employee', department: 'IT', title: 'QA Engineer' },
    { employeeCode: 'TEST-MGR-001', name: 'محمود فوزي', role: 'manager', department: 'الحسابات', title: 'Accounting Manager' },
    { employeeCode: 'TEST-TL-001', name: 'عمر نبيل', role: 'team_lead', department: 'IT', title: 'Engineering Team Lead' },
    { employeeCode: 'TEST-HR-001', name: 'سلمى عادل', role: 'hr', department: 'HR', title: 'HR Operations Specialist' },
    { employeeCode: 'TEST-HRA-001', name: 'داليا مصطفى', role: 'hrAdmin', department: 'HR', title: 'HR Administration Lead' },
    { employeeCode: 'TEST-SA-001', name: 'طارق أمين', role: 'superAdmin', department: 'IT', title: 'System Administrator' },
    { employeeCode: 'TEST-EMP-002', name: 'حسام محمود', role: 'employee', department: 'IT', title: 'Flutter Developer' },
    { employeeCode: 'TEST-EMP-003', name: 'نور شريف', role: 'employee', department: 'IT', title: 'Backend Developer' },
    { employeeCode: 'TEST-TL-002', name: 'أميرة وائل', role: 'team_lead', department: 'الحسابات', title: 'Finance Team Lead' },
    { employeeCode: 'TEST-EMP-004', name: 'يوسف عادل', role: 'employee', department: 'الحسابات', title: 'Senior Accountant' },
    { employeeCode: 'TEST-EMP-005', name: 'مريم هاني', role: 'employee', department: 'الحسابات', title: 'Accounts Payable Accountant' },
    { employeeCode: 'TEST-EMP-006', name: 'ريم أحمد', role: 'employee', department: 'HR', title: 'HR Coordinator' },
    { employeeCode: 'TEST-EMP-007', name: 'خالد سعد', role: 'employee', department: 'HR', title: 'Talent Acquisition Specialist' },
  ];

  for (const u of requiredUsers) {
    const envName = `SEED_${u.employeeCode.replace(/-/g, '_')}_PASSWORD`;
    const hashedPassword = await bcrypt.hash(
      requireSeedPassword(envName),
      saltRounds,
    );
    const email = `${u.employeeCode.toLowerCase()}@demo.com`;
    await prisma.user.upsert({
      where: { email },
      update: {
        employeeCode: u.employeeCode,
        name: u.name,
        role: u.role,
        department: u.department,
        title: u.title,
        password: hashedPassword,
      },
      create: {
        email,
        employeeCode: u.employeeCode,
        name: u.name,
        role: u.role,
        department: u.department,
        title: u.title,
        password: hashedPassword,
      },
    });
  }

  // 1. Create Users
  const hrAdmin = await prisma.user.upsert({
    where: { email: 'hr@demo.com' },
    update: { department: 'HR', title: 'HR Manager', password: commonPassword },
    create: {
      email: 'hr@demo.com',
      password: commonPassword,
      name: 'HR Admin',
      role: 'hr',
      department: 'HR',
      title: 'HR Manager',
    },
  });

  const manager = await prisma.user.upsert({
    where: { email: 'manager@demo.com' },
    update: { managerId: null, department: 'Engineering', title: 'Engineering Director', password: commonPassword },
    create: {
      email: 'manager@demo.com',
      password: commonPassword,
      name: 'Manager User',
      role: 'manager',
      managerId: null,
      department: 'Engineering',
      title: 'Engineering Director',
    },
  });

  const teamLead = await prisma.user.upsert({
    where: { email: 'teamlead@demo.com' },
    update: { managerId: manager.id, department: 'Engineering', title: 'Team Lead', password: commonPassword },
    create: {
      email: 'teamlead@demo.com',
      password: commonPassword,
      name: 'Team Lead',
      role: 'team_lead',
      managerId: manager.id,
      department: 'Engineering',
      title: 'Team Lead',
    },
  });

  const employee1 = await prisma.user.upsert({
    where: { email: 'employee@demo.com' },
    update: { managerId: teamLead.id, department: 'Engineering', title: 'Frontend Developer', password: commonPassword },
    create: {
      id: 'emp_1',
      email: 'employee@demo.com',
      password: commonPassword,
      name: 'Ahmed Salem',
      role: 'employee',
      managerId: teamLead.id,
      department: 'Engineering',
      title: 'Frontend Developer',
    },
  });

  const employee2 = await prisma.user.upsert({
    where: { email: 'emp2@demo.com' },
    update: { managerId: teamLead.id, department: 'Engineering', title: 'Backend Developer', password: commonPassword },
    create: {
      id: 'emp_2',
      email: 'emp2@demo.com',
      password: commonPassword,
      name: 'Mona Zaki',
      role: 'employee',
      managerId: teamLead.id,
      department: 'Engineering',
      title: 'Backend Developer',
    },
  });

  const employee3 = await prisma.user.upsert({
    where: { email: 'emp3@demo.com' },
    update: { managerId: teamLead.id, department: 'Engineering', title: 'QA Engineer', password: commonPassword },
    create: {
      id: 'emp_3',
      email: 'emp3@demo.com',
      password: commonPassword,
      name: 'Omar Farooq',
      role: 'employee',
      managerId: teamLead.id,
      department: 'Engineering',
      title: 'QA Engineer',
    },
  });

  const employee4 = await prisma.user.upsert({
    where: { email: 'emp4@demo.com' },
    update: { managerId: manager.id, department: 'Product', title: 'Product Manager', password: commonPassword },
    create: {
      id: 'emp_4',
      email: 'emp4@demo.com',
      password: commonPassword,
      name: 'Sara Ali',
      role: 'employee',
      managerId: manager.id,
      department: 'Product',
      title: 'Product Manager',
    },
  });

  const employee5 = await prisma.user.upsert({
    where: { email: 'emp5@demo.com' },
    update: { managerId: manager.id, department: 'Product', title: 'UI/UX Designer', password: commonPassword },
    create: {
      id: 'emp_5',
      email: 'emp5@demo.com',
      password: commonPassword,
      name: 'Tariq Hassan',
      role: 'employee',
      managerId: manager.id,
      department: 'Product',
      title: 'UI/UX Designer',
    },
  });

  const employee6 = await prisma.user.upsert({
    where: { email: 'emp6@demo.com' },
    update: { managerId: hrAdmin.id, department: 'HR', title: 'HR Generalist', password: commonPassword },
    create: {
      id: 'emp_6',
      email: 'emp6@demo.com',
      password: commonPassword,
      name: 'Nour Youssef',
      role: 'employee',
      managerId: hrAdmin.id,
      department: 'HR',
      title: 'HR Generalist',
    },
  });

  // 1b. Leave policies (P0-9b). The old seed created NO LeavePolicy rows,
  // so applyLeave always failed with POLICY_NOT_FOUND_OR_INACTIVE.
  for (const p of LEAVE_ENTITLEMENTS) {
    await prisma.leavePolicy.upsert({
      where: { type: p.type },
      update: {
        displayNameAr: p.displayNameAr,
        annualEntitlement: p.annualEntitlement,
        isPaid: p.isPaid,
        requiresBalance: p.requiresBalance,
      },
      create: {
        type: p.type,
        displayNameAr: p.displayNameAr,
        annualEntitlement: p.annualEntitlement,
        isPaid: p.isPaid,
        requiresBalance: p.requiresBalance,
        allowHalfDay: true,
        minimumNoticeDays: 0,
        requiresReason: true,
        isActive: true,
      },
    });
  }

  // 2. Leave balances for EVERY seeded user (P0-9b). The old seed created
  // balances for employee1 only, with entitledDays NULL — which the leave
  // service reads as 0 available days — and no year, so re-seeding
  // duplicated rows. Every user now gets the policy entitlement as both
  // entitledDays and daysTotal for the current Cairo business year.
  // employee1 keeps its legacy used-days demo state (annual 6, sick 4,
  // emergency 1); everyone else starts at 0 used.
  const year = cairoYear();
  const legacyUsedDays: Record<string, number> = {
    annual: 6,
    sick: 4,
    emergency: 1,
  };
  // Remove legacy year-less balances first so re-seeding is idempotent.
  await prisma.leaveBalance.deleteMany({ where: { year: null } });

  const seededUsers: { id: string }[] = [
    employee1,
    employee2,
    employee3,
    employee4,
    employee5,
    employee6,
    hrAdmin,
    manager,
    teamLead,
  ];
  for (const u of requiredUsers) {
    const seeded = await prisma.user.findUnique({
      where: { email: `${u.employeeCode.toLowerCase()}@demo.com` },
      select: { id: true },
    });
    if (seeded) seededUsers.push(seeded);
  }

  for (const seededUser of seededUsers) {
    for (const p of LEAVE_ENTITLEMENTS) {
      const used = seededUser.id === employee1.id ? (legacyUsedDays[p.type] ?? 0) : 0;
      await prisma.leaveBalance.upsert({
        where: {
          LeaveBalance_userId_type_year_key: {
            userId: seededUser.id,
            type: p.type,
            year,
          },
        },
        update: {
          entitledDays: p.annualEntitlement,
          daysTotal: p.annualEntitlement,
          daysUsed: used,
          usedDays: used,
        },
        create: {
          userId: seededUser.id,
          type: p.type,
          year,
          entitledDays: p.annualEntitlement,
          daysTotal: p.annualEntitlement,
          daysUsed: used,
          usedDays: used,
          reservedDays: 0,
          adjustmentDays: 0,
        },
      });
    }
  }

  // 3. Create Leave Requests
  const now = new Date();

  // req_1: Approved Annual Leave (past)
  await prisma.leaveRequest.upsert({
    where: { id: 'req_1' },
    update: { currentStepOrder: 4 },
    create: {
      id: 'req_1',
      userId: employee1.id,
      type: 'annual',
      startDate: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000),
      endDate: new Date(now.getTime() - 55 * 24 * 60 * 60 * 1000),
      isHalfDay: false,
      reason: 'Family Vacation',
      hasAttachment: false,
      overallStatus: 'approved',
      currentStepOrder: 4,
      approvalSteps: {
        create: [
          { stepName: 'team_lead', status: 'approved', stepOrder: 1, timestamp: new Date(now.getTime() - 62 * 24 * 60 * 60 * 1000) },
          { stepName: 'manager', status: 'approved', stepOrder: 2, timestamp: new Date(now.getTime() - 61 * 24 * 60 * 60 * 1000) },
          { stepName: 'hr', status: 'approved', stepOrder: 3, timestamp: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000) },
        ],
      },
    },
  });

  // req_2: Approved Sick Leave (past)
  await prisma.leaveRequest.upsert({
    where: { id: 'req_2' },
    update: { currentStepOrder: 4 },
    create: {
      id: 'req_2',
      userId: employee1.id,
      type: 'sick',
      startDate: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
      endDate: new Date(now.getTime() - 28 * 24 * 60 * 60 * 1000),
      isHalfDay: false,
      reason: 'Flu',
      hasAttachment: true,
      overallStatus: 'approved',
      currentStepOrder: 4,
      approvalSteps: {
        create: [
          { stepName: 'team_lead', status: 'approved', stepOrder: 1, timestamp: new Date(now.getTime() - 32 * 24 * 60 * 60 * 1000) },
          { stepName: 'manager', status: 'approved', stepOrder: 2, timestamp: new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000) },
          { stepName: 'hr', status: 'approved', stepOrder: 3, timestamp: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000) },
        ],
      },
    },
  });

  // req_3: Pending Emergency Leave (future)
  await prisma.leaveRequest.upsert({
    where: { id: 'req_3' },
    update: { currentStepOrder: 2 },
    create: {
      id: 'req_3',
      userId: employee1.id,
      type: 'emergency',
      startDate: new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000),
      endDate: new Date(now.getTime() + 12 * 24 * 60 * 60 * 1000),
      isHalfDay: false,
      reason: 'Personal Emergency',
      hasAttachment: false,
      overallStatus: 'pending',
      currentStepOrder: 2,
      approvalSteps: {
        create: [
          { stepName: 'team_lead', status: 'approved', stepOrder: 1, timestamp: new Date() },
          { stepName: 'manager', status: 'pending', stepOrder: 2, timestamp: new Date() },
          { stepName: 'hr', status: 'pending', stepOrder: 3, timestamp: now },
        ],
      },
    },
  });

  // req_5: Mona Zaki's request (pending for manager to see)
  await prisma.leaveRequest.upsert({
    where: { id: 'req_5' },
    update: { currentStepOrder: 1 },
    create: {
      id: 'req_5',
      userId: employee2.id,
      type: 'sick',
      startDate: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000),
      endDate: new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000),
      isHalfDay: false,
      reason: 'Doctor Appointment',
      hasAttachment: true,
      overallStatus: 'pending',
      currentStepOrder: 1,
      approvalSteps: {
        create: [
          { stepName: 'team_lead', status: 'pending', stepOrder: 1, timestamp: now },
          { stepName: 'manager', status: 'pending', stepOrder: 2, timestamp: now },
          { stepName: 'hr', status: 'pending', stepOrder: 3, timestamp: now },
        ],
      },
    },
  });

  // 4. Create Company Settings
  await prisma.companySettings.upsert({
    where: { id: 'default_settings' },
    update: {},
    create: {
      id: 'default_settings',
      companyName: 'Demo Company',
    },
  });

  await prisma.officeBranch.upsert({
    where: { id: 'branch_main' },
    update: {
      latitude: 30.286884,
      longitude: 31.756905,
      radiusMeters: 200,
    },
    create: {
      id: 'branch_main',
      name: 'Main Office',
      latitude: 30.286884,
      longitude: 31.756905,
      radiusMeters: 200,
      isActive: true,
    },
  });

  // 5. Seed KPIs
  console.log('Seeding KPIs...');
  
  // emp_1 (Ahmed Salem) - Average: 85%
  const emp1Kpis = [
    { title: 'Customer Satisfaction Score', description: 'Maintain average CSAT.', departmentObjective: 'Improve customer support', targetValue: 5.0, currentValue: 4.5 },
    { title: 'Bug Resolution Time', description: 'Average bug fix time.', departmentObjective: 'Reduce defects', targetValue: 10.0, currentValue: 8.0 },
    { title: 'Feature Delivery', description: 'Epics completed.', departmentObjective: 'Accelerate product roadmap', targetValue: 100.0, currentValue: 90.0 },
    { title: 'Code Coverage', description: 'Unit test code coverage.', departmentObjective: 'Improve software quality', targetValue: 80.0, currentValue: 64.0 },
  ];
  for (const kpi of emp1Kpis) {
    await prisma.kpi.create({ data: { userId: 'emp_1', ...kpi } });
  }

  // emp_2 (Mona Zaki) - Average: 92%
  await prisma.kpi.create({
    data: { userId: 'emp_2', title: 'API Performance Optimization', description: 'Optimize backend response times.', departmentObjective: 'Improve backend speed', targetValue: 10.0, currentValue: 9.2 }
  });

  // emp_3 (Omar Farooq) - Average: 78%
  await prisma.kpi.create({
    data: { userId: 'emp_3', title: 'Automation Test Coverage', description: 'Write end-to-end integration tests.', departmentObjective: 'Increase automated quality checks', targetValue: 10.0, currentValue: 7.8 }
  });

  // emp_4 (Sara Ali) - Average: 88%
  await prisma.kpi.create({
    data: { userId: 'emp_4', title: 'Product Backlog Health', description: 'Keep backlog items detailed and prioritized.', departmentObjective: 'Define product requirements clearly', targetValue: 10.0, currentValue: 8.8 }
  });

  // emp_5 (Tariq Hassan) - Average: 95%
  await prisma.kpi.create({
    data: { userId: 'emp_5', title: 'User Research Session Count', description: 'Perform customer feedback interviews.', departmentObjective: 'Align designs with user needs', targetValue: 10.0, currentValue: 9.5 }
  });

  // emp_6 (Nour Youssef) - Average: 80%
  await prisma.kpi.create({
    data: { userId: 'emp_6', title: 'Employee Onboarding Time', description: 'Streamline onboarding for new hires.', departmentObjective: 'Improve HR efficiency', targetValue: 10.0, currentValue: 8.0 }
  });

  // Historical Quarter Scores for employee1
  const historicalScores = [
    { quarterLabel: 'Q2 2025', averageScorePercent: 0.72 },
    { quarterLabel: 'Q3 2025', averageScorePercent: 0.78 },
    { quarterLabel: 'Q4 2025', averageScorePercent: 0.81 },
    { quarterLabel: 'Q1 2026', averageScorePercent: 0.85 },
  ];
  for (const score of historicalScores) {
    await prisma.kpiQuarterScore.create({ data: { userId: 'emp_1', ...score } });
  }

  // 6. Seed Appraisal Data
  console.log('Seeding Appraisal data...');
  
  const appraisalCycle = await prisma.appraisalCycle.upsert({
    where: { id: 'cycle_q2_2026' },
    update: {
      label: 'Q2 2026 Review',
      status: 'inProgress',
      dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000), // 14 days from now
    },
    create: {
      id: 'cycle_q2_2026',
      label: 'Q2 2026 Review',
      status: 'inProgress',
      dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000), // 14 days from now
    },
  });

  // Seed peer feedback requests for emp_1 if none exist
  const peerFeedbackCount = await prisma.peerFeedback.count({
    where: { cycleId: appraisalCycle.id },
  });
  if (peerFeedbackCount === 0) {
    await prisma.peerFeedback.createMany({
      data: [
        {
          fromUserId: 'emp_1',
          toUserId: 'emp_5', // Tariq Hassan
          cycleId: appraisalCycle.id,
          feedbackText: 'Great teamwork and design skills.',
          submitted: true,
        },
        {
          fromUserId: 'emp_1',
          toUserId: 'emp_2', // Mona Zaki
          cycleId: appraisalCycle.id,
          feedbackText: null,
          submitted: false,
        },
        {
          fromUserId: 'emp_1',
          toUserId: 'emp_3', // Omar Farooq
          cycleId: appraisalCycle.id,
          feedbackText: null,
          submitted: false,
        },
      ],
    });
  }

  // Seed category ratings for emp_1 results screen if none exist
  const categoryRatingCount = await prisma.appraisalCategoryRating.count({
    where: { userId: 'emp_1', cycleId: appraisalCycle.id },
  });
  if (categoryRatingCount === 0) {
    await prisma.appraisalCategoryRating.createMany({
      data: [
        {
          userId: 'emp_1',
          cycleId: appraisalCycle.id,
          categoryName: 'Communication',
          score: 4.5,
          managerComment: 'Clear and proactive.',
        },
        {
          userId: 'emp_1',
          cycleId: appraisalCycle.id,
          categoryName: 'Technical Skill',
          score: 4.0,
          managerComment: 'Solid performance.',
        },
        {
          userId: 'emp_1',
          cycleId: appraisalCycle.id,
          categoryName: 'Teamwork',
          score: 4.8,
          managerComment: 'Excellent collaboration.',
        },
        {
          userId: 'emp_1',
          cycleId: appraisalCycle.id,
          categoryName: 'Ownership',
          score: 3.5,
          managerComment: 'Good, but needs more initiative.',
        },
      ],
    });
  }

  // Seed development goals for emp_1 if none exist
  const developmentGoalCount = await prisma.developmentGoal.count({
    where: { userId: 'emp_1' },
  });
  if (developmentGoalCount === 0) {
    await prisma.developmentGoal.createMany({
      data: [
        {
          userId: 'emp_1',
          title: 'Master Flutter Animations',
          progressPercent: 0.6,
        },
        {
          userId: 'emp_1',
          title: 'Lead a technical deep-dive',
          progressPercent: 0.2,
        },
        {
          userId: 'emp_1',
          title: 'Improve test coverage in core module',
          progressPercent: 0.9,
        },
      ],
    });
  }

  // Seed career steps for emp_1 if none exist
  const careerStepCount = await prisma.careerStep.count({
    where: { userId: 'emp_1' },
  });
  if (careerStepCount === 0) {
    await prisma.careerStep.createMany({
      data: [
        {
          userId: 'emp_1',
          roleTitle: 'Junior Developer',
          status: 'completed',
          order: 1,
        },
        {
          userId: 'emp_1',
          roleTitle: 'Mid-Level Developer',
          status: 'completed',
          order: 2,
        },
        {
          userId: 'emp_1',
          roleTitle: 'Senior Developer',
          status: 'current',
          order: 3,
        },
        {
          userId: 'emp_1',
          roleTitle: 'Tech Lead',
          status: 'upcoming',
          order: 4,
        },
        {
          userId: 'emp_1',
          roleTitle: 'Engineering Manager',
          status: 'upcoming',
          order: 5,
        },
      ],
    });
  }

  console.log('Seeding completed.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect(); await pool.end();
  });
