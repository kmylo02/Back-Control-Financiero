import { ApiTags } from '@nestjs/swagger';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { MonthQuery } from '../common/dto/month-query.dto';
import { PeriodKeyQuery, SetPeriodSalaryDto } from './dto/period-salary.dto';
import { PeriodSalariesService } from './period-salaries.service';

@UseGuards(JwtAuthGuard)
@ApiTags('period-salaries')
@Controller('period-salaries')
export class PeriodSalariesController {
  constructor(private salaries: PeriodSalariesService) {}

  @Get()
  findByMonth(@CurrentUser() user: AuthUser, @Query() query: MonthQuery) {
    const now = new Date();
    return this.salaries.findByMonth(
      user.id,
      query.year ?? now.getUTCFullYear(),
      query.month ?? now.getUTCMonth() + 1,
    );
  }

  @Put()
  upsert(@CurrentUser() user: AuthUser, @Body() dto: SetPeriodSalaryDto) {
    return this.salaries.upsert(user.id, dto);
  }

  @Delete()
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Query() q: PeriodKeyQuery) {
    await this.salaries.remove(user.id, q.year, q.month, q.periodIndex);
  }
}
