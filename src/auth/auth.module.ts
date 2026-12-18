import { Module } from '@nestjs/common';
import { JwtModule, JwtSignOptions } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './strategies/jwt.strategy';
import { UsersModule } from '../users/users.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CategoriesModule } from '../categories/categories.module';
import { DevicesService } from './devices/devices.service';
import {
  TrustedDevice,
  TrustedDeviceSchema,
} from './devices/trusted-device.schema';
import { PasswordResetService } from './password-reset/password-reset.service';
import {
  PasswordResetToken,
  PasswordResetTokenSchema,
} from './password-reset/password-reset-token.schema';

@Module({
  imports: [
    UsersModule,
    NotificationsModule,
    CategoriesModule,
    PassportModule,
    MongooseModule.forFeature([
      { name: PasswordResetToken.name, schema: PasswordResetTokenSchema },
      { name: TrustedDevice.name, schema: TrustedDeviceSchema },
    ]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        // getOrThrow: si falta JWT_SECRET la app no arranca (antes firmaba con `undefined`).
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          // Explícito para que nunca se acepte otro algoritmo (es el que ya se usaba por defecto).
          algorithm: 'HS256',
          expiresIn: config.get<string>(
            'JWT_EXPIRATION',
            '8h',
          ) as JwtSignOptions['expiresIn'],
        },
      }),
      inject: [ConfigService],
    }),
  ],
  providers: [AuthService, JwtStrategy, DevicesService, PasswordResetService],
  controllers: [AuthController],
  exports: [JwtModule],
})
export class AuthModule {}
