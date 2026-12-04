import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { EventsGateway } from './events.gateway';
import { AuthService } from '../../auth/auth.service';

function makeClient(overrides: Record<string, unknown> = {}) {
  const joined: string[][] = [];
  return {
    client: {
      id: 'socket-1',
      data: {},
      handshake: {
        auth: { token: 'valid-token' },
        headers: {},
      },
      join: jest.fn((rooms: string[]) => {
        joined.push(rooms);
        return Promise.resolve();
      }),
      disconnect: jest.fn(),
      ...overrides,
    } as any,
    joined,
  };
}

describe('EventsGateway (P0-2)', () => {
  let gateway: EventsGateway;
  let authService: { verifySocketToken: jest.Mock };

  beforeEach(async () => {
    authService = {
      verifySocketToken: jest
        .fn()
        .mockResolvedValue({ userId: 'user-1', role: 'employee' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EventsGateway,
        { provide: AuthService, useValue: authService },
      ],
    }).compile();

    gateway = module.get<EventsGateway>(EventsGateway);
  });

  it('should be defined', () => {
    expect(gateway).toBeDefined();
  });

  it('authenticates the handshake and joins ONLY the own user + role rooms', async () => {
    const { client, joined } = makeClient();

    await gateway.handleConnection(client);

    expect(authService.verifySocketToken).toHaveBeenCalledWith('valid-token');
    expect(client.disconnect).not.toHaveBeenCalled();
    expect(joined).toEqual([['user:user-1', 'role:employee']]);
    expect(client.data.userId).toBe('user-1');
    expect(client.data.role).toBe('employee');
  });

  it('disconnects unauthenticated clients immediately', async () => {
    authService.verifySocketToken.mockRejectedValue(
      new UnauthorizedException('Invalid access token'),
    );
    const { client } = makeClient();

    await gateway.handleConnection(client);

    expect(client.disconnect).toHaveBeenCalledWith(true);
    expect(client.join).not.toHaveBeenCalled();
  });

  it('accepts a Bearer Authorization header when auth.token is absent', async () => {
    const { client } = makeClient({
      handshake: {
        auth: {},
        headers: { authorization: 'Bearer header-token' },
      },
    });

    await gateway.handleConnection(client);

    expect(authService.verifySocketToken).toHaveBeenCalledWith(
      'header-token',
    );
  });

  it('emits to a user room only, never globally', () => {
    const toMock = jest.fn().mockReturnValue({ emit: jest.fn() });
    (gateway as any).server = { to: toMock, emit: jest.fn() };

    gateway.emitToUser('user-1', 'updated', { type: 'X' });

    expect(toMock).toHaveBeenCalledWith('user:user-1');
    expect((gateway as any).server.emit).not.toHaveBeenCalled();
  });

  it('emits role-scoped entity updates to the role rooms only', () => {
    const emitMock = jest.fn();
    const toMock = jest.fn().mockReturnValue({ emit: emitMock });
    (gateway as any).server = { to: toMock, emit: jest.fn() };

    gateway.emitEntityUpdatedToRoles('PayrollRun', 'updated', ['hr', 'hrAdmin'], {});

    expect(toMock).toHaveBeenCalledWith('role:hr');
    expect(toMock).toHaveBeenCalledWith('role:hrAdmin');
    expect((gateway as any).server.emit).not.toHaveBeenCalled();
  });
});
