import { ApiTags } from '@nestjs/swagger';
import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { MonthQuery } from '../common/dto/month-query.dto';
import { ParseObjectIdPipe } from '../common/pipes/parse-object-id.pipe';
import { BillItemsService } from './bill-items.service';
import {
  CreateBillItemDto,
  MonthBody,
  SetPaidDto,
} from './dto/create-bill-item.dto';

@UseGuards(JwtAuthGuard)
@ApiTags('bill-items')
@Controller('bill-items')
export class BillItemsController {
  constructor(private billItemsService: BillItemsService) {}

  @Get()
  findByMonth(@CurrentUser() user: AuthUser, @Query() query: MonthQuery) {
    const now = new Date();
    return this.billItemsService.findByMonth(
      user.id,
      query.year ?? now.getUTCFullYear(),
      query.month ?? now.getUTCMonth() + 1,
    );
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBillItemDto) {
    return this.billItemsService.create(user.id, dto);
  }

  @Put(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: CreateBillItemDto,
  ) {
    return this.billItemsService.update(user.id, id, dto);
  }

  /** Marcar pagado / deshacer. Idempotente. */
  @Patch(':id/paid')
  setPaid(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: SetPaidDto,
  ) {
    return this.billItemsService.setPaid(user.id, id, dto.paid);
  }

  /** @deprecated Usar `PATCH :id/paid`. Se mantiene para clientes anteriores. */
  @Patch(':id/toggle')
  toggle(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.billItemsService.toggleStatus(user.id, id);
  }

  /** "Traer recurrentes": trae a este mes los pagos recurrentes del mes anterior. */
  @Post('bring-recurring')
  async bringRecurring(@CurrentUser() user: AuthUser, @Body() dto: MonthBody) {
    const copied = await this.billItemsService.bringRecurring(
      user.id,
      dto.year,
      dto.month,
    );
    return { copied };
  }

  /** Copia los recurrentes de este mes al siguiente. */
  @Post('copy-next-month')
  async copyToNextMonth(@CurrentUser() user: AuthUser, @Body() dto: MonthBody) {
    const copied = await this.billItemsService.copyToNextMonth(
      user.id,
      dto.year,
      dto.month,
    );
    return { copied };
  }

  @Delete(':id')
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.billItemsService.remove(user.id, id);
  }
}
