import { ApiTags } from '@nestjs/swagger';
import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { UsersService, type UserPreferences } from './users.service';
import { UpdatePreferencesDto } from './dto/update-preferences.dto';

/** Recursos del usuario autenticado. El id sale siempre del token, nunca de la ruta. */
@UseGuards(JwtAuthGuard)
@ApiTags('me')
@Controller('me')
export class MeController {
  constructor(private usersService: UsersService) {}

  @Get('preferences')
  getPreferences(@CurrentUser() user: AuthUser): Promise<UserPreferences> {
    return this.usersService.getPreferences(user.id);
  }

  @Patch('preferences')
  updatePreferences(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdatePreferencesDto,
  ): Promise<UserPreferences> {
    return this.usersService.updatePreferences(user.id, dto);
  }
}
