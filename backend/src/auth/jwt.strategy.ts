import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { getJwtSecret } from './jwt-secret.helper';
import { PrismaService } from '../prisma/prisma.service';

export interface JwtPayload {
  sub: string;
  employeeCode?: string;
  role: string;
  tokenType?: string;
  aud?: string;
  iss?: string;
  // P0-3: token version carried by every issued token. Must match the
  // user's current User.tokenVersion or the token is revoked (logout /
  // password reset). Tokens issued before token versions existed carry no
  // tv claim and are rejected.
  tv?: number;
  iat?: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: getJwtSecret(),
      audience: 'hr-app-access',
      issuer: 'hr-app-api',
    });
  }

  // P0-3: revocation is checked on EVERY authenticated HTTP request, not
  // just at refresh time. One extra indexed user lookup per request is the
  // cost of real logout; it reuses the same tokenVersion mechanism as the
  // refresh flow and the socket handshake.
  async validate(payload: JwtPayload) {
    if (
      !payload ||
      !payload.sub ||
      payload.tokenType !== 'access' ||
      payload.aud !== 'hr-app-access' ||
      payload.iss !== 'hr-app-api'
    ) {
      throw new UnauthorizedException('Invalid access token claims');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, isActive: true, tokenVersion: true },
    });
    if (!user || user.isActive === false) {
      throw new UnauthorizedException('User not found or inactive');
    }
    if (payload.tv === undefined || payload.tv !== user.tokenVersion) {
      throw new UnauthorizedException('Token has been revoked');
    }

    return {
      userId: payload.sub,
      employeeCode: payload.employeeCode,
      role: payload.role,
    };
  }
}
