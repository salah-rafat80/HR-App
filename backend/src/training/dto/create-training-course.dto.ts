import {
  IsString,
  IsNotEmpty,
  MaxLength,
  IsOptional,
  IsIn,
  IsInt,
  Min,
  Max,
  IsBoolean,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

/** The four course categories the Flutter clients render. Keep in sync with
 *  `TrainingCategory` in `packages/hr_core/.../training_entities.dart`. */
export const TRAINING_CATEGORIES = [
  'technical',
  'softSkills',
  'compliance',
  'leadership',
] as const;

export class CreateTrainingCourseDto {
  @IsString()
  @Transform(({ value }: { value: string }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @IsString()
  @IsOptional()
  @Transform(({ value }: { value: string }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @MaxLength(2000)
  description?: string;

  @IsString()
  @IsIn(TRAINING_CATEGORIES)
  category: string;

  @IsInt()
  @Type(() => Number)
  @Min(1)
  @Max(365)
  durationDays: number;

  @IsBoolean()
  @IsOptional()
  isMandatory?: boolean;
}
