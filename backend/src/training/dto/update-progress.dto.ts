import { IsInt, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';

/**
 * Self-reported learning progress, 0–100. The server — never the client —
 * derives the enrollment status from this number (0 → enrolled,
 * 1–99 → in_progress, 100 → completed) and stamps `completedAt`.
 */
export class UpdateProgressDto {
  @IsInt()
  @Type(() => Number)
  @Min(0)
  @Max(100)
  progress: number;
}
