import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from '../../auth/auth.service';

/**
 * P0-2: authenticated, room-scoped socket gateway.
 *
 * - Handshake: every client must present a valid access JWT (socket.io
 *   `auth.token` or an `Authorization: Bearer` header). The token is
 *   verified exactly like the HTTP path (claims + active user + token
 *   version, see AuthService.verifySocketToken). Unauthenticated clients
 *   are disconnected immediately and join no room.
 * - Rooms: each client joins ONLY `user:<own user id>` and
 *   `role:<own role>`. There is no global broadcast anywhere in this
 *   gateway: the old `server.emit(...)` calls leaked every
 *   attendance/payroll/personal event to every connected client, including
 *   the "targeted" helpers, which emitted globally under a guessable event
 *   name. Emits below go to a room, so only its members receive them.
 * - Authorization on emit: server-side callers pass the intended audience
 *   explicitly (a user id or a role list). A caller must never pass another
 *   user's id here unless the event is that user's own data — the room
 *   boundary is the enforcement point, and every call site was audited
 *   when the global broadcast was removed (payroll runs go to HR roles
 *   only, payslips go to their owner only, KPIs go to their owner only).
 * - Client-invoked events: this gateway defines NO @SubscribeMessage
 *   handlers, so there are no client-invoked sensitive events to re-check
 *   today. Any future handler MUST re-check authorization from
 *   client.data (populated here from the verified token) and from the
 *   database for the specific resource — never trust a room name, event
 *   name, or client-supplied user id.
 * - CORS: same posture as main.ts — explicit CORS_ALLOWED_ORIGINS list in
 *   production ('*' is refused there); no browser origins are allowed by
 *   default. Mobile clients send no Origin header and are unaffected.
 */
function socketCorsOrigin():
  | string[]
  | boolean {
  const isProduction = process.env.NODE_ENV === 'production';
  const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (isProduction && allowedOrigins.includes('*')) {
    throw new Error(
      'FATAL: CORS_ALLOWED_ORIGINS cannot contain "*" in production',
    );
  }
  if (isProduction) return allowedOrigins;
  return allowedOrigins.length > 0 ? allowedOrigins : true;
}

@WebSocketGateway({
  cors: {
    origin: socketCorsOrigin(),
    credentials: true,
  },
})
export class EventsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  constructor(private readonly authService: AuthService) {}

  async handleConnection(client: Socket) {
    const token = this.extractToken(client);
    try {
      const principal = await this.authService.verifySocketToken(token);
      client.data.userId = principal.userId;
      client.data.role = principal.role;
      // Each client sees ONLY its own user room and its own role room.
      await client.join([
        `user:${principal.userId}`,
        `role:${principal.role}`,
      ]);
      console.log(
        `Client connected: ${client.id} user=${principal.userId} role=${principal.role}`,
      );
    } catch (err) {
      const reason =
        err instanceof UnauthorizedException
          ? err.message
          : 'Socket authentication failed';
      console.warn(`Client rejected: ${client.id} (${reason})`);
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    console.log(`Client disconnected: ${client.id}`);
  }

  private extractToken(client: Socket): string {
    const authToken = (client.handshake.auth as Record<string, unknown> | undefined)
      ?.token;
    if (typeof authToken === 'string' && authToken.length > 0) {
      return authToken;
    }
    const header = client.handshake.headers.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      return header.slice('Bearer '.length);
    }
    return '';
  }

  /**
   * Entity update scoped to HR roles only (e.g. PayrollRun created /
   * updated — contains totals and is HR-only data). Never use for
   * per-employee data; use emitToUser for that.
   */
  emitEntityUpdatedToRoles(
    entityType: string,
    action: string,
    roles: string[],
    data?: any,
  ) {
    for (const role of roles) {
      this.server.to(`role:${role}`).emit('entity.updated', {
        entity: entityType,
        action,
        data,
        timestamp: new Date().toISOString(),
      });
    }
  }

  /** Delivered ONLY to the named user's own room — nobody else receives it. */
  emitToUser(userId: string, action: string, data?: any) {
    this.server.to(`user:${userId}`).emit(`entity.updated.${userId}`, {
      entity: 'LeaveRequest',
      action,
      data,
      timestamp: new Date().toISOString(),
    });
  }

  /** Delivered ONLY to members of the named role's room. */
  emitToRole(role: string, action: string, data?: any) {
    this.server.to(`role:${role}`).emit(`entity.updated.${role}`, {
      entity: 'LeaveRequest',
      action,
      data,
      timestamp: new Date().toISOString(),
    });
  }
}
