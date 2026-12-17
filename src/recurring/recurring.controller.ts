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
  UseGuards,
  MethodNotAllowedException,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ParseObjectIdPipe } from '../common/pipes/parse-object-id.pipe';
import { RecurringService } from './recurring.service';
import {
  ActivateRecurringDto,
  CreateRecurringDto,
  SetRecurringStatusDto,
} from './dto/create-recurring.dto';

@UseGuards(JwtAuthGuard)
@ApiTags('recurring')
@Controller('recurring')
export class RecurringController {
  constructor(private recurringService: RecurringService) {}

  @Get()
  findAll(@CurrentUser() user: AuthUser) {
    return this.recurringService.findAll(user.id);
  }

  @Get('pending')
  pending(@CurrentUser() user: AuthUser) {
    return this.recurringService.getPendingForCurrentMonth(user.id);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.recurringService.findOne(user.id, id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateRecurringDto) {
    return this.recurringService.create(user.id, dto);
  }

  @Post(':id/activate')
  activate(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: ActivateRecurringDto,
  ) {
    return this.recurringService.activate(user.id, id, dto.amount);
  }

  @Put(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: CreateRecurringDto,
  ) {
    return this.recurringService.update(user.id, id, dto);
  }

  /** Pausar o activar la regla (el interruptor de la pantalla). */
  @Patch(':id/status')
  setStatus(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: SetRecurringStatusDto,
  ) {
    return this.recurringService.setStatus(user.id, id, dto.isActive);
  }

  /** Las reglas no se borran (rediseño §5.4): se pausan con PATCH :id/status. */
  @Delete(':id')
  remove(): never {
    throw new MethodNotAllowedException(
      'Los recurrentes no se eliminan. Pausa la regla para que deje de generarse.',
    );
  }
}
