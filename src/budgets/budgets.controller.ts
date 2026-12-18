import { ApiTags } from '@nestjs/swagger';
import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { monthPipe, yearPipe } from '../common/pipes/parse-period.pipe';
import { BudgetsService } from './budgets.service';
import { CreateBudgetDto } from './dto/create-budget.dto';

@UseGuards(JwtAuthGuard)
@ApiTags('budgets')
@Controller('budgets')
export class BudgetsController {
  constructor(private budgetsService: BudgetsService) {}

  @Post()
  upsert(@CurrentUser() user: AuthUser, @Body() dto: CreateBudgetDto) {
    return this.budgetsService.upsert(user.id, dto);
  }

  @Get(':year/:month')
  findByMonth(
    @CurrentUser() user: AuthUser,
    @Param('year', yearPipe()) year: number,
    @Param('month', monthPipe()) month: number,
  ) {
    return this.budgetsService.findByMonth(user.id, year, month);
  }

  @Get(':year')
  findByYear(
    @CurrentUser() user: AuthUser,
    @Param('year', yearPipe()) year: number,
  ) {
    return this.budgetsService.findByYear(user.id, year);
  }

  @Delete(':year/:month')
  remove(
    @CurrentUser() user: AuthUser,
    @Param('year', yearPipe()) year: number,
    @Param('month', monthPipe()) month: number,
  ) {
    return this.budgetsService.remove(user.id, year, month);
  }
}
