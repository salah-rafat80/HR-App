import {
  IsNumber,
  Min,
  Max,
  IsPositive,
  IsOptional,
  IsDateString,
} from 'class-validator';

/**
 * P0-6: clock-out now carries the same location payload as clock-in, so
 * the SAME geofence check applies to clock-out. Previously clock-out took
 * no location at all and could be done from anywhere.
 */
export class ClockOutDto {
  @IsNumber(
    { allowNaN: false, allowInfinity: false },
    { message: 'lat must be a finite number' },
  )
  @Min(-90, { message: 'lat must be between -90 and 90' })
  @Max(90, { message: 'lat must be between -90 and 90' })
  lat: number;

  @IsNumber(
    { allowNaN: false, allowInfinity: false },
    { message: 'lng must be a finite number' },
  )
  @Min(-180, { message: 'lng must be between -180 and 180' })
  @Max(180, { message: 'lng must be between -180 and 180' })
  lng: number;

  /** Maximum allowed GPS accuracy: 50 metres. */
  @IsNumber(
    { allowNaN: false, allowInfinity: false },
    { message: 'accuracy must be a finite number' },
  )
  @IsPositive({ message: 'accuracy must be a positive number' })
  @Max(50, { message: 'GPS accuracy too low — must be ≤ 50 m' })
  accuracy: number;

  /**
   * ISO-8601 timestamp of when the GPS fix was taken on the device.
   * Optional during the mobile migration; when present the server rejects
   * it if stale (see AttendanceService.MAX_LOCATION_AGE_SECONDS). Never
   * used as the clock-out time — the server clock is authoritative.
   */
  @IsOptional()
  @IsDateString(
    {},
    { message: 'locatedAt must be a valid ISO-8601 date-time string' },
  )
  locatedAt?: string;
}
