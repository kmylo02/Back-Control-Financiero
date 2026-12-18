import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { isValidOverride, periodCount } from '../common/utils/periods';
import { UsersService } from '../users/users.service';
import { PeriodSalary, PeriodSalaryDocument } from './period-salary.schema';
import type { SetPeriodSalaryDto } from './dto/period-salary.dto';

export interface PeriodSalaryView {
  year: number;
  month: number;
  periodIndex: 1 | 2;
  amount: number;
}

const toView = (s: PeriodSalary): PeriodSalaryView => ({
  year: s.year,
  month: s.month,
  periodIndex: s.periodIndex,
  amount: s.amount,
});

@Injectable()
export class PeriodSalariesService {
  constructor(
    @InjectModel(PeriodSalary.name)
    private salaryModel: Model<PeriodSalaryDocument>,
    private readonly users: UsersService,
  ) {}

  /** El segundo sueldo solo existe si el usuario cobra quincenal. */
  private async assertPeriodExists(
    userId: string,
    periodIndex: 1 | 2,
  ): Promise<void> {
    const config = await this.users.getPayConfig(userId);
    if (!isValidOverride(periodIndex, config)) {
      throw new BadRequestException(
        'Tu configuración de cobro es mensual: solo hay un sueldo.',
      );
    }
  }

  async findByMonth(
    userId: string,
    year: number,
    month: number,
  ): Promise<PeriodSalaryView[]> {
    // Solo los periodos que la configuración vigente tiene: tras pasar de quincenal a mensual,
    // el sueldo del segundo periodo queda guardado pero no se devuelve (ni se puede sumar mal).
    const config = await this.users.getPayConfig(userId);
    const rows = await this.salaryModel
      .find({
        userId: new Types.ObjectId(userId),
        year,
        month,
        periodIndex: { $lte: periodCount(config) },
      })
      .sort({ periodIndex: 1 })
      .lean()
      .exec();
    return rows.map(toView);
  }

  /** Crea o reemplaza el sueldo del periodo. Idempotente. */
  async upsert(
    userId: string,
    dto: SetPeriodSalaryDto,
  ): Promise<PeriodSalaryView> {
    await this.assertPeriodExists(userId, dto.periodIndex);
    const filter = {
      userId: new Types.ObjectId(userId),
      year: dto.year,
      month: dto.month,
      periodIndex: dto.periodIndex,
    };
    const run = () =>
      this.salaryModel
        .findOneAndUpdate(
          filter,
          { $set: { amount: dto.amount } },
          { upsert: true, returnDocument: 'after', runValidators: true },
        )
        .lean()
        .exec();
    let saved: PeriodSalary | null;
    try {
      saved = await run();
    } catch (e) {
      // Dos peticiones simultáneas: el índice único rechaza la segunda inserción; se reintenta.
      if ((e as { code?: number }).code !== 11000) throw e;
      saved = await run();
    }
    if (!saved) throw new BadRequestException('No se pudo guardar el sueldo');
    return toView(saved);
  }

  /** Quita el sueldo del periodo. Idempotente: si no existía, no falla. */
  async remove(
    userId: string,
    year: number,
    month: number,
    periodIndex: 1 | 2,
  ): Promise<void> {
    await this.salaryModel
      .deleteOne({
        userId: new Types.ObjectId(userId),
        year,
        month,
        periodIndex,
      })
      .exec();
  }
}
