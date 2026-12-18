import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UsersModule } from '../users/users.module';
import { PeriodSalariesController } from './period-salaries.controller';
import { PeriodSalariesService } from './period-salaries.service';
import { PeriodSalary, PeriodSalarySchema } from './period-salary.schema';

@Module({
  imports: [
    UsersModule,
    MongooseModule.forFeature([
      { name: PeriodSalary.name, schema: PeriodSalarySchema },
    ]),
  ],
  providers: [PeriodSalariesService],
  controllers: [PeriodSalariesController],
  exports: [PeriodSalariesService],
})
export class PeriodSalariesModule {}
