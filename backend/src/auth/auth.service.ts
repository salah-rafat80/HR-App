import {
  Injectable,
  UnauthorizedException,
  InternalServerErrorException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { User } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { getJwtRefreshSecret } from './jwt-secret.helper';

interface FailureRecord {
  count: number;
  lastAttempt: number;
}

interface RefreshTokenClaims {
  sub: string;
  tokenType: string;
  aud: string;
  iss: string;
  // P0-3: token version carried by every issued token. Must match the
  // user's current User.tokenVersion or the token is revoked.
  tv?: number;
  iat?: number;
}

interface AccessTokenClaims {
  sub: string;
  tokenType: string;
  aud: string;
  iss: string;
  tv?: number;
  iat?: number;
}

export interface SocketPrincipal {
  userId: string;
  role: string;
}

/**
 * P0-3: refresh-token lifetime. 7 days (was 30) bounds how long a stolen
 * refresh token stays usable, while weekly re-login is acceptable for an
 * internal HR app. Refresh tokens rotate on every use, so a stolen token
 * also stops working as soon as the legitimate user refreshes. Access
 * tokens stay short-lived (8h, JwtModule config) and are revoked via
 * tokenVersion, not by lifetime.
 */
const REFRESH_TOKEN_TTL = '7d';

@Injectable()
export class AuthService {
  /**
   * SECURITY DOCUMENTATION:
   * This in-memory failure map provides single-instance temporary rate-limiting protection
   * against progressive password guessing per employeeCode. It is suitable for single-node
   * application instances. For multi-instance distributed deployments, a distributed store
   * (e.g. Redis Throttler store) must replace this temporary in-memory map.
   */
  private failureMap = new Map<string, FailureRecord>();

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
  ) {}

  private async applyProgressiveDelay(employeeCode: string): Promise<number> {
    const record = this.failureMap.get(employeeCode);
    if (!record || record.count <= 0) return 0;

    let delayMs = 0;
    if (record.count === 2) delayMs = 1000;
    else if (record.count === 3) delayMs = 2000;
    else if (record.count >= 4) delayMs = 5000;

    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    return delayMs;
  }

  private recordFailure(employeeCode: string): void {
    const record = this.failureMap.get(employeeCode) || {
      count: 0,
      lastAttempt: Date.now(),
    };
    record.count += 1;
    record.lastAttempt = Date.now();
    this.failureMap.set(employeeCode, record);
  }

  private clearFailures(employeeCode: string): void {
    this.failureMap.delete(employeeCode);
  }

  async login(employeeCode: string, pass: string) {
    if (!employeeCode || !pass) {
      throw new UnauthorizedException(
        'Employee code and password are required',
      );
    }

    const normalizedCode = employeeCode.trim().toUpperCase();

    // Apply progressive delay for repeated failed attempts
    await this.applyProgressiveDelay(normalizedCode);

    let user: User | null = null;
    try {
      user = await this.prisma.user.findUnique({
        where: { employeeCode: normalizedCode },
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error('Database connection error during login:', msg);
      throw new InternalServerErrorException(
        'Database access failure. Please try again later.',
      );
    }

    if (!user) {
      this.recordFailure(normalizedCode);
      throw new UnauthorizedException('Invalid employee code or password');
    }

    if (user.isActive === false) {
      this.recordFailure(normalizedCode);
      throw new UnauthorizedException('Employee account is inactive');
    }

    const isMatch = await bcrypt.compare(pass, user.password);
    if (!isMatch) {
      this.recordFailure(normalizedCode);
      throw new UnauthorizedException('Invalid employee code or password');
    }

    // Clear failed attempts counter on successful login
    this.clearFailures(normalizedCode);

    const accessPayload = {
      sub: user.id,
      employeeCode: user.employeeCode,
      role: user.role,
      tokenType: 'access',
      aud: 'hr-app-access',
      iss: 'hr-app-api',
      tv: user.tokenVersion,
    };

    const accessToken = this.jwtService.sign(accessPayload);

    const refreshSecret = getJwtRefreshSecret();
    let refreshToken: string | undefined = undefined;

    if (refreshSecret) {
      const refreshPayload = {
        sub: user.id,
        tokenType: 'refresh',
        aud: 'hr-app-refresh',
        iss: 'hr-app-api',
        tv: user.tokenVersion,
      };
      refreshToken = this.jwtService.sign(refreshPayload, {
        secret: refreshSecret,
        expiresIn: REFRESH_TOKEN_TTL,
      });
    } else {
      console.warn(
        '[SECURITY WARNING] JWT_REFRESH_SECRET is not configured on server. Refresh token omitted.',
      );
    }

    return {
      access_token: accessToken,
      ...(refreshToken ? { refresh_token: refreshToken } : {}),
      user: {
        id: user.id,
        employeeCode: user.employeeCode,
        email: user.email,
        name: user.name,
        role: user.role,
        isActive: user.isActive,
      },
    };
  }

  async refreshToken(refreshTokenStr: string) {
    if (!refreshTokenStr || typeof refreshTokenStr !== 'string') {
      throw new UnauthorizedException('Refresh token is required');
    }

    const refreshSecret = getJwtRefreshSecret();
    if (!refreshSecret) {
      console.warn(
        '[SECURITY WARNING] JWT_REFRESH_SECRET is not configured on server.',
      );
      throw new UnauthorizedException(
        'Refresh token functionality is not enabled on this server',
      );
    }

    let payload: RefreshTokenClaims;
    try {
      payload = this.jwtService.verify<RefreshTokenClaims>(refreshTokenStr, {
        secret: refreshSecret,
        audience: 'hr-app-refresh',
        issuer: 'hr-app-api',
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (
      !payload ||
      !payload.sub ||
      payload.tokenType !== 'refresh' ||
      payload.aud !== 'hr-app-refresh' ||
      payload.iss !== 'hr-app-api'
    ) {
      throw new UnauthorizedException('Invalid refresh token claims');
    }

    const userId = payload.sub;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || user.isActive === false) {
      throw new UnauthorizedException(
        'Employee account is inactive or user not found',
      );
    }

    // P0-3: revocation check — the refresh token is dead if the user's
    // token version has moved on (logout / password reset). Tokens issued
    // before token versions existed carry no tv claim and are rejected.
    this.assertTokenVersionMatches(payload.tv, user.tokenVersion);

    // Password-change invalidation check
    if (user.passwordChangedAt && payload.iat) {
      const pwdChangeTime = user.passwordChangedAt.getTime();
      const tokenIatTime = payload.iat * 1000;
      if (pwdChangeTime > tokenIatTime) {
        throw new UnauthorizedException(
          'Password was changed after refresh token issuance',
        );
      }
    }

    const accessPayload = {
      sub: user.id,
      employeeCode: user.employeeCode,
      role: user.role,
      tokenType: 'access',
      aud: 'hr-app-access',
      iss: 'hr-app-api',
      tv: user.tokenVersion,
    };

    const newAccessToken = this.jwtService.sign(accessPayload);
    const newRefreshToken = this.jwtService.sign(
      {
        sub: user.id,
        tokenType: 'refresh',
        aud: 'hr-app-refresh',
        iss: 'hr-app-api',
        tv: user.tokenVersion,
      },
      { secret: refreshSecret, expiresIn: REFRESH_TOKEN_TTL },
    );

    return {
      access_token: newAccessToken,
      refresh_token: newRefreshToken,
      user: {
        id: user.id,
        employeeCode: user.employeeCode,
        email: user.email,
        name: user.name,
        role: user.role,
        isActive: user.isActive,
      },
    };
  }

  /**
   * P0-3: real logout. Bumps the user's token version, which instantly
   * revokes the current access token, the current refresh token, and every
   * other token ever issued to this user (all sessions/devices). The client
   * must also discard its stored tokens; the server no longer accepts them
   * either way.
   */
  async logout(userId: string) {
    if (!userId) {
      throw new UnauthorizedException('User ID is required');
    }
    await this.revokeAllTokens(userId);
    return { success: true, message: 'Logged out successfully' };
  }

  /**
   * P0-3: single revocation mechanism shared by logout and admin password
   * reset. One integer bump invalidates all tokens for the user; no
   * revocation list to maintain or expire.
   */
  async revokeAllTokens(userId: string): Promise<void> {
    try {
      await this.prisma.user.update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } },
      });
    } catch {
      throw new UnauthorizedException('User not found');
    }
  }

  /**
   * P0-2: verifies a socket handshake token. Same checks as the HTTP path:
   * valid access-token claims, active user, matching token version.
   * Throws UnauthorizedException on any failure; the gateway disconnects.
   */
  async verifySocketToken(token: string): Promise<SocketPrincipal> {
    if (!token || typeof token !== 'string') {
      throw new UnauthorizedException('Socket access token is required');
    }

    let payload: AccessTokenClaims;
    try {
      payload = this.jwtService.verify<AccessTokenClaims>(token, {
        audience: 'hr-app-access',
        issuer: 'hr-app-api',
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }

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
      select: { id: true, role: true, isActive: true, tokenVersion: true },
    });
    if (!user || user.isActive === false) {
      throw new UnauthorizedException('User not found or inactive');
    }
    this.assertTokenVersionMatches(payload.tv, user.tokenVersion);

    return { userId: user.id, role: user.role };
  }

  private assertTokenVersionMatches(
    tokenVersion: number | undefined,
    currentVersion: number,
  ): void {
    if (tokenVersion === undefined || tokenVersion !== currentVersion) {
      throw new UnauthorizedException('Token has been revoked');
    }
  }

  async getMe(userId: string) {
    if (!userId) {
      throw new UnauthorizedException('User ID is required');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user || user.isActive === false) {
      throw new UnauthorizedException('User not found or inactive');
    }
    return {
      id: user.id,
      employeeCode: user.employeeCode,
      email: user.email,
      name: user.name,
      role: user.role,
      isActive: user.isActive,
    };
  }

  async updateFcmToken(userId: string, token: string) {
    try {
      await this.prisma.user.update({
        where: { id: userId },
        data: { fcmToken: token },
      });
      return { success: true, message: 'FCM token updated successfully' };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error('Failed to update FCM token for user:', userId, msg);
      throw new InternalServerErrorException(
        'Failed to persist FCM token to database',
      );
    }
  }
}
