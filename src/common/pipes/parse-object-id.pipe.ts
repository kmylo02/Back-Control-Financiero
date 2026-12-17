import { Injectable, NotFoundException, PipeTransform } from '@nestjs/common';
import { Types } from 'mongoose';

/**
 * Valida que un parámetro `:id` sea un ObjectId. Un id mal formado responde 404 (igual que
 * uno que no existe) en lugar de un 500 por la excepción de `new Types.ObjectId()`.
 */
@Injectable()
export class ParseObjectIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!Types.ObjectId.isValid(value)) {
      throw new NotFoundException('Registro no encontrado');
    }
    return value;
  }
}
