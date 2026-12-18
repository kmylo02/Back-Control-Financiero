import { ApiTags } from '@nestjs/swagger';
import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { monthPipe, yearPipe } from '../common/pipes/parse-period.pipe';
import { ReportsService } from './reports.service';

@UseGuards(JwtAuthGuard)
@ApiTags('reports')
@Controller('reports')
export class ReportsController {
  constructor(private reportsService: ReportsService) {}

  @Get('monthly/:year/:month')
  monthlySummary(
    @CurrentUser() user: AuthUser,
    @Param('year', yearPipe()) year: number,
    @Param('month', monthPipe()) month: number,
  ) {
    return this.reportsService.getMonthlySummary(user.id, year, month);
  }

  @Get('yearly/:year')
  yearlySummary(
    @CurrentUser() user: AuthUser,
    @Param('year', yearPipe()) year: number,
  ) {
    return this.reportsService.getYearlySummary(user.id, year);
  }

  @Get('compare/:year/:month')
  compareMonths(
    @CurrentUser() user: AuthUser,
    @Param('year', yearPipe()) year: number,
    @Param('month', monthPipe()) month: number,
  ) {
    return this.reportsService.compareMonths(user.id, year, month);
  }

  @Get('year-comparison/:year')
  yearComparison(
    @CurrentUser() user: AuthUser,
    @Param('year', yearPipe()) year: number,
  ) {
    return this.reportsService.getYearComparison(user.id, year);
  }
}
