import { BadRequestException, PipeTransform } from '@nestjs/common';

/** Valida un parámetro de ruta entero dentro de un rango (año o mes). Fuera de rango o texto → 400. */
export class ParseIntRangePipe implements PipeTransform<string, number> {
  constructor(
    private readonly min: number,
    private readonly max: number,
    private readonly label: string,
  ) {}

  transform(value: string): number {
    const n = Number(value);
    if (!/^\d+$/.test(value) || n < this.min || n > this.max) {
      throw new BadRequestException(
        `${this.label} debe ser un número entre ${this.min} y ${this.max}.`,
      );
    }
    return n;
  }
}

export const yearPipe = () => new ParseIntRangePipe(2000, 2100, 'El año');
export const monthPipe = () => new ParseIntRangePipe(1, 12, 'El mes');
