import {
  IsString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  Min,
  Max,
} from 'class-validator';

export class SubmitSelfAssessmentDto {
  @IsString()
  @IsNotEmpty()
  text: string;
}

// P0-10: manager rating for a KPI, percent 0-100. The final KPI result is
// computed only from this rating.
export class RateKpiDto {
  @IsNumber()
  @Min(0)
  @Max(100)
  ratingPercent: number;
}

export class AssignKpiDto {
  @IsString()
  @IsNotEmpty()
  memberId: string;

  @IsString()
  @IsNotEmpty()
  title: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  departmentObjective?: string;

  @IsNumber()
  @IsOptional()
  @IsPositive()
  targetValue?: number;
}
