import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service';
import { CategoriesService } from '../categories/categories.service';
import { UserDocument } from '../users/user.schema';
import {
  AuthUser,
  toAuthUser,
} from '../common/decorators/current-user.decorator';

export interface AuthResponse {
  user: AuthUser;
  access_token: string;
}

@Injectable()
export class AuthService {
  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    private categoriesService: CategoriesService,
  ) {}

  async register(
    name: string,
    email: string,
    password: string,
  ): Promise<AuthResponse> {
    const user = await this.usersService.create(name, email, password);
    return this.startSession(user);
  }

  async login(email: string, password: string): Promise<AuthResponse> {
    const user = await this.usersService.findByEmail(email);
    if (!user) throw new UnauthorizedException('Credenciales inválidas');

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) throw new UnauthorizedException('Credenciales inválidas');

    return this.startSession(user);
  }

  private async startSession(user: UserDocument): Promise<AuthResponse> {
    const authUser = toAuthUser(user);
    await this.categoriesService.seedDefaults(authUser.id);
    const payload = { sub: authUser.id, email: authUser.email };
    return { user: authUser, access_token: this.jwtService.sign(payload) };
  }
}
