import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgChartService } from './org-chart.service';
import type { Request } from 'express';

@UseGuards(JwtAuthGuard)
@Controller('org-chart')
export class OrgChartController {
  constructor(private readonly orgChartService: OrgChartService) {}

  /**
   * GET /org-chart
   *
   * Returns the organisation tree built from the live `User.managerId`
   * data — no fake data, no new table.
   *
   * Response:
   * {
   *   "scope": "full" | "scoped",   // 'full' for hr/hrAdmin/superAdmin
   *   "totalUsers": 15,              // active users in the DB
   *   "roots": [                     // top-level nodes (usually one)
   *     {
   *       "id": "...",
   *       "employeeCode": "TEST-SA-001",
   *       "name": "...",
   *       "role": "superAdmin",
   *       "department": "IT",
   *       "title": "System Administrator",
   *       "managerId": null,
   *       "directReports": [ ...same shape, nested... ]
   *     }
   *   ]
   * }
   *
   * Any authenticated user may call it; the service scopes the tree
   * for non-HR roles (self + ancestors + descendants only).
   */
  @Get()
  getOrgChart(@Req() req: Request) {
    const user = req.user as { userId: string; role: string };
    return this.orgChartService.getOrgChart(user);
  }
}
