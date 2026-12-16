import { ApiTags } from '@nestjs/swagger';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Logger,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import {
  ResetPasswordDto,
  ValidateResetTokenQuery,
} from './dto/reset-password.dto';
import { DeviceLoginDto, RegisterDeviceDto } from './dto/device.dto';
import {
  FORGOT_PASSWORD_MESSAGE,
  PasswordResetService,
} from './password-reset/password-reset.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthRateLimit, HOUR, MINUTE } from '../common/rate-limit/rate-limit';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private authService: AuthService,
    private passwordReset: PasswordResetService,
  ) {}

  @AuthRateLimit({
    ip: { limit: 10, ttl: HOUR },
  })
  @Post('register')
  register(@Body() dto: RegisterDto, @Req() req: Request) {
    return this.authService.register(
      dto.name,
      dto.email,
      dto.password,
      dto.acceptTerms ? { ip: req.ip } : undefined,
    );
  }

  @AuthRateLimit({
    ip: { limit: 20, ttl: 5 * MINUTE },
    email: { limit: 10, ttl: 15 * MINUTE },
  })
  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto.email, dto.password);
  }

  /** Datos públicos del usuario autenticado (mismos campos que `user` en login/register). */
  @UseGuards(JwtAuthGuard)
  @Get('profile')
  profile(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }

  /** Acepta la versión vigente de términos y privacidad (§5.2). */
  @UseGuards(JwtAuthGuard)
  @Post('accept-terms')
  @HttpCode(200)
  acceptTerms(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.authService.acceptTerms(user.id, req.ip);
  }

  // --- Recuperación de contraseña (§5.1) ---

  @AuthRateLimit({
    ip: { limit: 10, ttl: HOUR },
    email: { limit: 5, ttl: HOUR },
  })
  @Post('forgot-password')
  @HttpCode(200)
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    // Se responde ya: buscar la cuenta, crear el enlace y enviar el correo no deben notarse
    // en el tiempo de respuesta (no delatan si el correo existe).
    void this.passwordReset.requestReset(dto.email).catch(() => {
      this.logger.error('No se pudo procesar una solicitud de recuperación');
    });
    return { message: FORGOT_PASSWORD_MESSAGE };
  }

  @AuthRateLimit({ ip: { limit: 60, ttl: HOUR } })
  @Get('reset-password/validate')
  async validateResetToken(@Query() query: ValidateResetTokenQuery) {
    return { valid: await this.passwordReset.isValid(query.token) };
  }

  @AuthRateLimit({ ip: { limit: 20, ttl: HOUR } })
  @Post('reset-password')
  @HttpCode(200)
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.passwordReset.resetPassword(dto.token, dto.password);
    return { message: 'Tu contraseña se cambió. Ya puedes iniciar sesión.' };
  }

  // --- Acceso con huella: dispositivos de confianza ---

  @AuthRateLimit({ ip: { limit: 10, ttl: HOUR } })
  @UseGuards(JwtAuthGuard)
  @Post('devices')
  registerDevice(
    @CurrentUser() user: AuthUser,
    @Body() dto: RegisterDeviceDto,
  ) {
    return this.authService.registerDevice(user.id, user.email, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Delete('devices/:deviceId')
  @HttpCode(204)
  async revokeDevice(
    @CurrentUser() user: AuthUser,
    @Param('deviceId') deviceId: string,
  ): Promise<void> {
    await this.authService.revokeDevice(user.id, deviceId);
  }

  @AuthRateLimit({ ip: { limit: 30, ttl: 5 * MINUTE } })
  @Post('device-login')
  deviceLogin(@Body() dto: DeviceLoginDto) {
    return this.authService.deviceLogin(dto.deviceId, dto.deviceToken);
  }
}
