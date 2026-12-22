import { Body, Controller, Get, Param, Post, Put, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { ConfigService } from '@nestjs/config';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import { AuthService } from './auth.service.js';
import { LoginDto, StaffLoginDto } from './dto/login.dto.js';
import type { AuthUser } from './types/auth-user.type.js';
import { BusinessCartDto } from './dto/business-cart.dto.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  private cookieOptions(request: Request) {
    const forwardedProto = request.headers['x-forwarded-proto'];
    return {
      httpOnly: true,
      secure:
        this.config.get<string>('nodeEnv') === 'production' &&
        (request.secure || forwardedProto === 'https'),
      sameSite: 'lax' as const,
      path: '/',
    };
  }

  private clearAdminCookie(response: Response, request: Request) {
    const options = this.cookieOptions(request);
    response.clearCookie('mks_admin_session', {
      ...options,
      path: `/${this.config.get<string>('apiPrefix', 'api')}`,
    });
    response.clearCookie('mks_admin_session', options);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('login')
  @ApiOperation({ summary: 'Login with email and password' })
  async login(
    @Body() dto: StaffLoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.login(dto);
    response.cookie('mks_admin_session', result.accessToken, {
      ...this.cookieOptions(request),
      maxAge: 8 * 60 * 60 * 1000,
    });
    response.clearCookie('mks_admin_session', {
      ...this.cookieOptions(request),
      path: `/${this.config.get<string>('apiPrefix', 'api')}`,
    });
    return { user: result.user };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('business-login')
  @ApiOperation({ summary: 'Login to the business storefront account' })
  businessLogin(@Body() dto: LoginDto) {
    return this.authService.businessLogin(dto);
  }

  @Get('business-me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get the current business storefront account' })
  businessMe(@CurrentUser() user: AuthUser) {
    if (user.accountType !== 'BUSINESS') throw new UnauthorizedException('Business account required');
    return this.authService.businessMe(user.id);
  }

  @Get('business-orders')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List orders belonging to the signed-in business account' })
  businessOrders(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    if (user.accountType !== 'BUSINESS') throw new UnauthorizedException('Business account required');
    return this.authService.businessOrders(user.id, Number(page) || 1, Number(limit) || 20);
  }

  @Get('business-cart')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get the saved cart for the signed-in business account' })
  businessCart(@CurrentUser() user: AuthUser) {
    if (user.accountType !== 'BUSINESS') throw new UnauthorizedException('Business account required');
    return this.authService.businessCart(user.id);
  }

  @Put('business-cart')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Save the cart for the signed-in business account' })
  saveBusinessCart(@CurrentUser() user: AuthUser, @Body() dto: BusinessCartDto) {
    if (user.accountType !== 'BUSINESS') throw new UnauthorizedException('Business account required');
    return this.authService.saveBusinessCart(user.id, dto);
  }

  @Get('business-orders/:orderNumber')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get order details owned by the signed-in business account' })
  businessOrder(
    @CurrentUser() user: AuthUser,
    @Param('orderNumber') orderNumber: string,
  ) {
    if (user.accountType !== 'BUSINESS') throw new UnauthorizedException('Business account required');
    return this.authService.businessOrder(user.id, orderNumber);
  }

  @Public()
  @Post('logout')
  @ApiOperation({ summary: 'End current browser session' })
  logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.clearAdminCookie(response, request);
    return { success: true };
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current authenticated user' })
  me(@CurrentUser() user: AuthUser) {
    return this.authService.me(user.id);
  }
}
