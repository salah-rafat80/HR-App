import {
  IsString,
  MaxLength,
  IsOptional,
  IsIn,
  IsInt,
  Min,
  Max,
  IsBoolean,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { TRAINING_CATEGORIES } from './create-training-course.dto';

export class UpdateTrainingCourseDto {
  @IsString()
  @IsOptional()
  @Transform(({ value }: { value: string }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @MaxLength(200)
  title?: string;

  @IsString()
  @IsOptional()
  @Transform(({ value }: { value: string }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @MaxLength(2000)
  description?: string;

  @IsString()
  @IsOptional()
  @IsIn(TRAINING_CATEGORIES)
  category?: string;

  @IsInt()
  @IsOptional()
  @Type(() => Number)
  @Min(1)
  @Max(365)
  durationDays?: number;

  @IsBoolean()
  @IsOptional()
  isMandatory?: boolean;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
