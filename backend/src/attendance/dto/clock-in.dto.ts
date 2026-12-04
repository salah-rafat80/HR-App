import {
  IsNumber,
  Min,
  Max,
  IsPositive,
  IsOptional,
  IsDateString,
} from 'class-validator';

export class ClockInDto {
  /** locationLabel is derived server-side only — never accepted from the client. */

  /**
   * P0-6: the attendance status is computed SERVER-side from the shift
   * (present / late) — the client no longer sends a `mode`. The old `mode`
   * field let any client mark itself present, late, workFromHome or onLeave
   * at will. Work-from-home / on-leave are derived server-side (approved
   * leave blocks clock-in; WFH needs an approved WFH flow, which does not
   * exist yet — see MANIFEST).
   */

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
   * P0-6: ISO-8601 timestamp of when the GPS fix was taken on the device.
   * Optional during the mobile migration (older clients do not send it);
   * when present the server rejects it if it is stale (see
   * AttendanceService.MAX_LOCATION_AGE_SECONDS). It is NEVER used as the
   * clock-in time — the server clock is authoritative.
   */
  @IsOptional()
  @IsDateString(
    {},
    { message: 'locatedAt must be a valid ISO-8601 date-time string' },
  )
  locatedAt?: string;
}
