import { Module } from '@nestjs/common';
import { EventsGateway } from './events/events.gateway';
import { AuthModule } from '../auth/auth.module';

@Module({
  // P0-2: the gateway verifies handshake JWTs through AuthService, so it
  // needs AuthModule (which exports AuthService). No cycle: AuthModule does
  // not import EventsModule.
  imports: [AuthModule],
  providers: [EventsGateway],
  exports: [EventsGateway],
})
export class EventsModule {}
