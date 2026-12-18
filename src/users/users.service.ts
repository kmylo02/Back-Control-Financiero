import {
  BadRequestException,
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import * as bcrypt from 'bcrypt';
import {
  DEFAULT_THEME_PREFERENCE,
  ThemePreference,
  User,
  UserDocument,
} from './user.schema';
import {
  CURRENT_PRIVACY_VERSION,
  CURRENT_TERMS_VERSION,
} from '../legal/legal-versions';
import {
  normalizePayConfig,
  periodCount,
  type PayConfig,
  type PayFrequency,
} from '../common/utils/periods';

export interface UserPreferences {
  themePreference: ThemePreference;
  payFrequency: PayFrequency;
  payDays: number[];
  defaultSalaries: number[];
}

const PREFERENCE_FIELDS =
  'themePreference payFrequency payDays defaultSalaries';

type PreferenceSource = Partial<
  Pick<User, 'themePreference' | 'payFrequency' | 'payDays' | 'defaultSalaries'>
>;

/** Sueldos por defecto saneados: solo montos válidos y a lo más uno por periodo. */
function cleanSalaries(raw: unknown, count: number): number[] {
  if (!Array.isArray(raw)) return [];
  const salaries: unknown[] = raw.slice(0, count);
  const valid = salaries.filter(
    (n): n is number => typeof n === 'number' && n > 0,
  );
  return valid.length === salaries.length ? valid : [];
}

function toPreferences(user: PreferenceSource): UserPreferences {
  const config = normalizePayConfig({
    frequency: user.payFrequency,
    payDays: user.payDays,
  });
  return {
    themePreference: user.themePreference ?? DEFAULT_THEME_PREFERENCE,
    payFrequency: config.frequency,
    payDays: config.payDays,
    defaultSalaries: cleanSalaries(user.defaultSalaries, periodCount(config)),
  };
}

/** Costo de bcrypt para contraseñas nuevas (el mismo que ya se usaba). */
export const BCRYPT_ROUNDS = 10;

const EMAIL_TAKEN = 'El email ya está registrado';

function termsAcceptance(ip?: string) {
  return {
    termsVersion: CURRENT_TERMS_VERSION,
    privacyVersion: CURRENT_PRIVACY_VERSION,
    termsAcceptedAt: new Date(),
    ...(ip ? { termsAcceptedIp: ip } : {}),
  };
}

function isDuplicateKey(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === 11000
  );
}

@Injectable()
export class UsersService {
  constructor(@InjectModel(User.name) private userModel: Model<UserDocument>) {}

  /**
   * Crea la cuenta. `terms` se guarda solo si el usuario aceptó en el formulario (las apps
   * anteriores al rediseño no lo envían; a esas cuentas se les pide al iniciar sesión).
   */
  async create(
    name: string,
    email: string,
    password: string,
    terms?: { ip?: string },
  ): Promise<UserDocument> {
    const existing = await this.userModel.exists({ email });
    if (existing) throw new ConflictException(EMAIL_TAKEN);

    const user = new this.userModel({
      name,
      email,
      password: await bcrypt.hash(password, BCRYPT_ROUNDS),
      ...(terms ? termsAcceptance(terms.ip) : {}),
    });
    try {
      return await user.save();
    } catch (err) {
      // Dos registros simultáneos con el mismo correo: el índice único gana la carrera.
      if (isDuplicateKey(err)) throw new ConflictException(EMAIL_TAKEN);
      throw err;
    }
  }

  /** Registra la aceptación de las versiones vigentes de términos y privacidad. */
  async acceptTerms(userId: string, ip?: string): Promise<UserDocument> {
    const user = await this.userModel
      .findOneAndUpdate(
        { _id: userId, isActive: true },
        { $set: termsAcceptance(ip) },
        { returnDocument: 'after' },
      )
      .select('-password')
      .exec();
    if (!user) throw new NotFoundException('Usuario no encontrado');
    return user;
  }

  /**
   * Cambia la contraseña e invalida todas las sesiones abiertas (sube tokenVersion).
   * Devuelve null si la cuenta no existe o está desactivada.
   */
  async setPassword(
    userId: string,
    password: string,
  ): Promise<UserDocument | null> {
    return this.userModel
      .findOneAndUpdate(
        { _id: userId, isActive: true },
        {
          $set: {
            password: await bcrypt.hash(password, BCRYPT_ROUNDS),
            passwordChangedAt: new Date(),
          },
          $inc: { tokenVersion: 1 },
        },
        { returnDocument: 'after' },
      )
      .select('-password')
      .exec();
  }

  async findByEmail(email: string): Promise<UserDocument | null> {
    return this.userModel.findOne({ email, isActive: true }).exec();
  }

  async getPreferences(userId: string): Promise<UserPreferences> {
    const user = await this.userModel
      .findOne({ _id: userId, isActive: true })
      .select(PREFERENCE_FIELDS)
      .exec();
    if (!user) throw new NotFoundException('Usuario no encontrado');
    return toPreferences(user);
  }

  /** Configuración de cobro vigente del usuario (mensual con cobro el día 1 si no hay nada). */
  async getPayConfig(userId: string): Promise<PayConfig> {
    const { payFrequency, payDays } = await this.getPreferences(userId);
    return { frequency: payFrequency, payDays };
  }

  /**
   * Actualiza solo los campos enviados; el resto de preferencias no cambia.
   * `payFrequency` y `payDays` van juntos y se validan en conjunto (cantidad y orden de días).
   */
  async updatePreferences(
    userId: string,
    changes: Partial<UserPreferences>,
  ): Promise<UserPreferences> {
    const $set: Partial<UserPreferences> = {};
    if (changes.themePreference !== undefined) {
      $set.themePreference = changes.themePreference;
    }

    const touchesPay =
      changes.payFrequency !== undefined || changes.payDays !== undefined;
    if (touchesPay || changes.defaultSalaries !== undefined) {
      const current = await this.getPreferences(userId);
      let config: PayConfig = {
        frequency: current.payFrequency,
        payDays: current.payDays,
      };
      if (touchesPay) {
        if (
          changes.payFrequency === undefined ||
          changes.payDays === undefined
        ) {
          throw new BadRequestException(
            'Envía la frecuencia de cobro y los días de cobro juntos.',
          );
        }
        const requested = {
          frequency: changes.payFrequency,
          payDays: changes.payDays,
        };
        const valid = normalizePayConfig(requested);
        const same =
          valid.frequency === requested.frequency &&
          valid.payDays.length === requested.payDays.length &&
          valid.payDays.every((d, i) => d === requested.payDays[i]);
        if (!same) {
          throw new BadRequestException(
            requested.frequency === 'biweekly'
              ? 'En quincenal elige dos días de cobro distintos, de menor a mayor.'
              : 'En mensual elige un solo día de cobro.',
          );
        }
        config = valid;
        $set.payFrequency = valid.frequency;
        $set.payDays = valid.payDays;
      }
      const salaries = changes.defaultSalaries ?? current.defaultSalaries;
      const count = periodCount(config);
      if (changes.defaultSalaries !== undefined) {
        if (salaries.length !== 0 && salaries.length !== count) {
          throw new BadRequestException(
            count === 2
              ? 'Escribe el sueldo de los dos periodos, o ninguno.'
              : 'Escribe un solo sueldo, o ninguno.',
          );
        }
        $set.defaultSalaries = salaries;
      } else if (current.defaultSalaries.length > count) {
        // Pasó de quincenal a mensual: se descarta el sueldo del segundo periodo.
        $set.defaultSalaries = current.defaultSalaries.slice(0, count);
      }
    }

    const user = await this.userModel
      .findOneAndUpdate(
        { _id: userId, isActive: true },
        { $set },
        { returnDocument: 'after', runValidators: true },
      )
      .select(PREFERENCE_FIELDS)
      .exec();
    if (!user) throw new NotFoundException('Usuario no encontrado');
    return toPreferences(user);
  }

  /** Siguiente tanda de usuarios activos (por _id), para recorrerlos sin cargarlos todos. */
  async listActiveBatch(
    afterId: string | null,
    limit: number,
  ): Promise<{ _id: Types.ObjectId; name: string; email: string }[]> {
    return this.userModel
      .find({
        isActive: true,
        ...(afterId ? { _id: { $gt: new Types.ObjectId(afterId) } } : {}),
      })
      .sort({ _id: 1 })
      .limit(limit)
      .select('name email')
      .lean()
      .exec();
  }

  /** Usuario activo sin el hash de contraseña, o null si no existe o está desactivado. */
  async findActiveById(id: string): Promise<UserDocument | null> {
    return this.userModel
      .findOne({ _id: id, isActive: true })
      .select('-password')
      .exec();
  }
}
