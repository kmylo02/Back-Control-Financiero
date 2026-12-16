import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type UserDocument = User & Document;

/** Tema de la interfaz elegido por el usuario; `system` sigue prefers-color-scheme. */
export const THEME_PREFERENCES = ['light', 'dark', 'system'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'system';

@Schema({ timestamps: true })
export class User {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email: string;

  @Prop({ required: true })
  password: string;

  @Prop({ default: 'COP' })
  currency: string;

  @Prop({ default: true })
  isActive: boolean;

  // Documentos anteriores al rediseño no tienen el campo: Mongoose aplica el default al leerlos.
  @Prop({
    type: String,
    enum: THEME_PREFERENCES,
    default: DEFAULT_THEME_PREFERENCE,
  })
  themePreference: ThemePreference;

  /**
   * Versión de las sesiones. Va en el JWT (`tv`) y se compara en cada petición: subirla
   * invalida todos los tokens emitidos (cambio de contraseña). Sin el campo cuenta como 0,
   * igual que los tokens viejos sin `tv`, así que nadie pierde la sesión por el despliegue.
   */
  @Prop({ type: Number, default: 0 })
  tokenVersion: number;

  @Prop({ type: Date })
  passwordChangedAt?: Date;

  // Aceptación de términos y privacidad (§5.2). Vacíos en cuentas anteriores al rediseño.
  @Prop({ type: String })
  termsVersion?: string;

  @Prop({ type: String })
  privacyVersion?: string;

  @Prop({ type: Date })
  termsAcceptedAt?: Date;

  @Prop({ type: String })
  termsAcceptedIp?: string;
}

export const UserSchema = SchemaFactory.createForClass(User);
