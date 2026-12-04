import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { PrismaModule } from './prisma/prisma.module';
import { EventsModule } from './events/events.module';
import { LeaveModule } from './leave/leave.module';
import { AttendanceModule } from './attendance/attendance.module';
import { CompanySettingsModule } from './company-settings/company-settings.module';
import { KpiModule } from './kpi/kpi.module';
import { AppraisalModule } from './appraisal/appraisal.module';
import { PayrollModule } from './payroll/payroll.module';
import { OvertimeModule } from './overtime/overtime.module';
import { HrReportsModule } from './hr-reports/hr-reports.module';
import { CompanyTimeModule } from './common/time/company-time.module';
import { CommunicationModule } from './communication/communication.module';
import { NotificationModule } from './notifications/notification.module';
import { OrgChartModule } from './org-chart/org-chart.module';
import { ConfigModule } from '@nestjs/config';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    CompanyTimeModule,
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 10,
      },
    ]),
    AuthModule,
    PrismaModule,
    EventsModule,
    LeaveModule,
    AttendanceModule,
    CompanySettingsModule,
    KpiModule,
    AppraisalModule,
    PayrollModule,
    OvertimeModule,
    HrReportsModule,
    CommunicationModule,
    NotificationModule,
    OrgChartModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
