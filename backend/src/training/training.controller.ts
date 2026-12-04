import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { TrainingService } from './training.service';
import { CreateTrainingCourseDto } from './dto/create-training-course.dto';
import { UpdateTrainingCourseDto } from './dto/update-training-course.dto';
import { UpdateProgressDto } from './dto/update-progress.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { Role } from '../auth/roles.enum';

type AuthedRequest = {
  user: { userId: string; role: string };
};

@Controller('training')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TrainingController {
  constructor(private readonly trainingService: TrainingService) {}

  /**
   * Course catalogue, annotated with the caller's own enrollment
   * (`isEnrolled`, `status`, `progress`, `enrollmentId`).
   * `?mandatory=true` filters to mandatory courses. `?includeInactive=true`
   * is honoured only for hrAdmin/superAdmin; everyone else always sees
   * active courses only.
   */
  @Get('courses')
  listCourses(
    @Request() req: AuthedRequest,
    @Query('mandatory') mandatory?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.trainingService.listCourses(req.user.userId, req.user.role, {
      mandatoryOnly: mandatory === 'true',
      includeInactive: includeInactive === 'true',
    });
  }

  @Get('courses/:id')
  getCourse(@Request() req: AuthedRequest, @Param('id') id: string) {
    return this.trainingService.getCourse(req.user.userId, id);
  }

  @Post('courses')
  @Roles(Role.hrAdmin, Role.superAdmin)
  createCourse(
    @Body() dto: CreateTrainingCourseDto,
    @Request() req: AuthedRequest,
  ) {
    return this.trainingService.createCourse(dto, req.user.userId);
  }

  @Patch('courses/:id')
  @Roles(Role.hrAdmin, Role.superAdmin)
  updateCourse(
    @Param('id') id: string,
    @Body() dto: UpdateTrainingCourseDto,
    @Request() req: AuthedRequest,
  ) {
    return this.trainingService.updateCourse(id, dto, req.user.userId);
  }

  /** Enroll the caller in a course. 409 when already enrolled. */
  @Post('courses/:id/enroll')
  enroll(@Param('id') id: string, @Request() req: AuthedRequest) {
    return this.trainingService.enroll(id, req.user.userId);
  }

  @Get('my-enrollments')
  getMyEnrollments(@Request() req: AuthedRequest) {
    return this.trainingService.getMyEnrollments(req.user.userId);
  }

  /** Certificates are derived from completed enrollments — never stored. */
  @Get('my-certifications')
  getMyCertifications(@Request() req: AuthedRequest) {
    return this.trainingService.getMyCertifications(req.user.userId);
  }

  /**
   * HR overview of enrollments. HR roles see everyone; a manager / team lead
   * sees only their reporting subtree. Employees are rejected by the guard
   * and must use `GET /training/my-enrollments`.
   */
  @Get('enrollments')
  @Roles(
    Role.hr,
    Role.hrAdmin,
    Role.superAdmin,
    Role.manager,
    Role.team_lead,
  )
  listEnrollments(@Request() req: AuthedRequest) {
    return this.trainingService.listEnrollments(
      req.user.userId,
      req.user.role,
    );
  }

  /** Update the caller's own progress (0–100). Status is derived server-side. */
  @Patch('enrollments/:id/progress')
  updateProgress(
    @Param('id') id: string,
    @Body() dto: UpdateProgressDto,
    @Request() req: AuthedRequest,
  ) {
    return this.trainingService.updateProgress(id, req.user.userId, dto.progress);
  }
}
