import {
  Controller,
  Post,
  Body,
  Param,
  UseGuards,
  Request,
} from '@nestjs/common';
import { AdminService } from './admin.service';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { Role } from '../auth/roles.enum';

interface AuthenticatedRequest {
  user: {
    userId: string;
    role: string;
  };
}

/**
 * P0-9c: minimal AdminModule. Only hrAdmin and superAdmin may call these
 * endpoints (RolesGuard; superAdmin inherits all roles). Creating
 * employees and resetting passwords previously had no backend surface at
 * all — the DTOs existed under src/admin/dto with nothing behind them.
 */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.hrAdmin, Role.superAdmin)
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Post('employees')
  createEmployee(
    @Request() req: AuthenticatedRequest,
    @Body() data: CreateEmployeeDto,
  ) {
    return this.adminService.createEmployee(req.user.userId, data);
  }

  @Post('users/:id/reset-password')
  resetPassword(
    @Request() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() data: ResetPasswordDto,
  ) {
    return this.adminService.resetPassword(req.user.userId, id, data);
  }
}
