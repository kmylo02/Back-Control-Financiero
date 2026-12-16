import {
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as bcrypt from 'bcrypt';
import {
  DEFAULT_THEME_PREFERENCE,
  ThemePreference,
  User,
  UserDocument,
} from './user.schema';

export interface UserPreferences {
  themePreference: ThemePreference;
}

function toPreferences(user: Pick<User, 'themePreference'>): UserPreferences {
  return {
    themePreference: user.themePreference ?? DEFAULT_THEME_PREFERENCE,
  };
}

@Injectable()
export class UsersService {
  constructor(@InjectModel(User.name) private userModel: Model<UserDocument>) {}

  async create(
    name: string,
    email: string,
    password: string,
  ): Promise<UserDocument> {
    const existing = await this.userModel.findOne({ email });
    if (existing) throw new ConflictException('El email ya está registrado');

    const hash = await bcrypt.hash(password, 10);
    const user = new this.userModel({ name, email, password: hash });
    return user.save();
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

  /** Usuario activo sin el hash de contraseña, o null si no existe o está desactivado. */
  async findActiveById(id: string): Promise<UserDocument | null> {
    return this.userModel
      .findOne({ _id: id, isActive: true })
      .select('-password')
      .exec();
  }
}
