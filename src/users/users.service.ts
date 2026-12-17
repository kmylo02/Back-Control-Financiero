import {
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

export interface UserPreferences {
  themePreference: ThemePreference;
}

function toPreferences(user: Pick<User, 'themePreference'>): UserPreferences {
  return {
    themePreference: user.themePreference ?? DEFAULT_THEME_PREFERENCE,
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
      .select('themePreference')
      .exec();
    if (!user) throw new NotFoundException('Usuario no encontrado');
    return toPreferences(user);
  }

  /** Actualiza solo los campos enviados; el resto de preferencias no cambia. */
  async updatePreferences(
    userId: string,
    changes: Partial<UserPreferences>,
  ): Promise<UserPreferences> {
    const $set: Partial<UserPreferences> = {};
    if (changes.themePreference !== undefined) {
      $set.themePreference = changes.themePreference;
    }
    const user = await this.userModel
      .findOneAndUpdate(
        { _id: userId, isActive: true },
        { $set },
        { returnDocument: 'after', runValidators: true },
      )
      .select('themePreference')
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
