import { PartialType } from '@nestjs/swagger';
import { CreateCategoryDto } from './create-category.dto';

/** Edición parcial: solo se cambia lo que llega. */
export class UpdateCategoryDto extends PartialType(CreateCategoryDto) {}
