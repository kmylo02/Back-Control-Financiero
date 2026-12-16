import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MinLength,
  MaxLength,
} from 'class-validator';

export const DEVICE_PLATFORMS = ['android', 'ios', 'web'] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

/** Alta de un dispositivo de confianza (acceso con huella). */
export class RegisterDeviceDto {
  /** Contraseña actual: activar la huella exige reautenticar, un JWT robado no basta. */
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  password: string;

  /** Nombre para reconocerlo (p. ej. el modelo del teléfono). */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;

  @IsIn(DEVICE_PLATFORMS)
  platform: DevicePlatform;
}

/** Inicio de sesión con el token del dispositivo, leído tras pasar la huella. */
export class DeviceLoginDto {
  @Matches(/^[a-f0-9]{24}$/i, { message: 'Dispositivo inválido' })
  deviceId: string;

  @IsString()
  @MaxLength(128)
  deviceToken: string;
}
