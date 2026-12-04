import { Module } from '@nestjs/common';
import { TrainingController } from './training.controller';
import { TrainingService } from './training.service';
import { PrismaModule } from '../prisma/prisma.module';
import { EventsModule } from '../events/events.module';
import { KpiModule } from '../kpi/kpi.module';

@Module({
  imports: [PrismaModule, EventsModule, KpiModule],
  controllers: [TrainingController],
  providers: [TrainingService],
})
export class TrainingModule {}
