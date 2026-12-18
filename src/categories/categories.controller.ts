import { ApiTags } from '@nestjs/swagger';
import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  HttpCode,
  MethodNotAllowedException,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CategoriesService } from './categories.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import {
  ListCategoriesQuery,
  SetCategoryStatusDto,
} from './dto/category-status.dto';

@UseGuards(JwtAuthGuard)
@ApiTags('categories')
@Controller('categories')
export class CategoriesController {
  constructor(private categoriesService: CategoriesService) {}

  /**
   * `?active=true` es para los formularios (solo categorías activas); sin `active` devuelve
   * todas, con `usageCount` (movimientos que la usan).
   */
  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query() query: ListCategoriesQuery) {
    return this.categoriesService.findAll(user.id, {
      type: query.type,
      active: query.active === undefined ? undefined : query.active === 'true',
    });
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCategoryDto) {
    return this.categoriesService.create(user.id, dto);
  }

  @Put(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.categoriesService.update(user.id, id, dto);
  }

  @Patch(':id/status')
  @HttpCode(200)
  setStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SetCategoryStatusDto,
  ) {
    return this.categoriesService.setActive(user.id, id, dto.isActive);
  }

  /** Las categorías no se borran (rediseño §5.3): se inactivan con PATCH :id/status. */
  @Delete(':id')
  remove(): never {
    throw new MethodNotAllowedException(
      'Las categorías no se eliminan. Inactívala para que deje de aparecer.',
    );
  }
}
