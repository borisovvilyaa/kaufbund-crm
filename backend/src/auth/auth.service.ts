import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import {
  ALL_PERMISSION_CODES,
  hasFullAdminAccess,
  type PermissionCode,
} from '../common/constants/permissions.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { buildPaginatedResponse } from '../common/dto/pagination.dto.js';
import type { LoginDto, StaffLoginDto } from './dto/login.dto.js';
import type { AuthUser } from './types/auth-user.type.js';
import type { BusinessCartDto } from './dto/business-cart.dto.js';
import { Prisma } from '@prisma/client';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  async login(dto: StaffLoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
      include: {
        role: {
          include: {
            rolePermissions: { include: { permission: true } },
          },
        },
        userPermissions: { include: { permission: true } },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const valid = await argon2.verify(user.passwordHash, dto.password);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const authUser = this.toAuthUser(user);
    const accessToken = await this.jwtService.signAsync({
      sub: authUser.id,
      email: authUser.email,
    });

    return {
      accessToken,
      user: this.sanitize(authUser),
    };
  }

  async businessLogin(dto: LoginDto) {
    const client = await this.prisma.client.findFirst({
      where: { type: 'BUSINESS', email: dto.email.toLowerCase() },
    });
    if (!client?.isActive || !client.passwordHash || !(await argon2.verify(client.passwordHash, dto.password))) {
      throw new UnauthorizedException('Invalid credentials');
    }
    const accessToken = await this.jwtService.signAsync({
      sub: client.id,
      email: client.email,
      accountType: 'business',
    });
    return {
      accessToken,
      client: { id: client.id, type: client.type, name: client.name, companyName: client.companyName, email: client.email },
    };
  }

  async validateBusinessById(clientId: string): Promise<AuthUser | null> {
    const client = await this.prisma.client.findUnique({ where: { id: clientId } });
    if (!client || client.type !== 'BUSINESS' || !client.isActive) return null;
    return {
      id: client.id,
      email: client.email ?? '',
      firstName: client.name,
      lastName: '',
      role: 'BUSINESS_CLIENT',
      permissions: [],
      isActive: client.isActive,
      accountType: 'BUSINESS',
      clientType: 'BUSINESS',
      companyName: client.companyName,
    };
  }

  async businessMe(clientId: string) {
    const client = await this.prisma.client.findUnique({ where: { id: clientId } });
    if (!client || client.type !== 'BUSINESS' || !client.isActive) throw new UnauthorizedException('Business account is inactive or not found');
    return { id: client.id, type: client.type, name: client.name, companyName: client.companyName, email: client.email };
  }

  async businessCart(clientId: string) {
    const client = await this.prisma.client.findUnique({ where: { id: clientId }, select: { type: true, isActive: true, savedCart: true } });
    if (!client || client.type !== 'BUSINESS' || !client.isActive) throw new UnauthorizedException('Business account is inactive or not found');
    const savedItems = Array.isArray(client.savedCart)
      ? client.savedCart.filter((item): item is { productId: string; quantity: number } =>
          typeof item === 'object' && item !== null && 'productId' in item && 'quantity' in item &&
          typeof item.productId === 'string' && typeof item.quantity === 'number')
      : [];
    if (!savedItems.length) return { items: [] };

    const products = await this.prisma.product.findMany({
      where: { id: { in: savedItems.map((item) => item.productId) }, isActive: true },
      select: {
        id: true, name: true, slug: true, description: true, sku: true,
        businessPrice: true, currency: true, unit: true,
        brand: { select: { id: true, name: true, slug: true } },
        category: { select: { id: true, name: true, slug: true } },
        inventory: { select: { quantity: true } },
        images: { orderBy: [{ isMain: 'desc' }, { sortOrder: 'asc' }], take: 1, select: { storageKey: true, alt: true, width: true, height: true } },
      },
    });
    const base = this.config.get<string>('cdnBaseUrl', '').replace(/\/$/, '');
    const byId = new Map(products.map((product) => {
      const { businessPrice, images, ...rest } = product;
      const image = images[0];
      return [product.id, {
        ...rest,
        price: businessPrice.toString(),
        priceType: 'business',
        stockStatus: (product.inventory?.quantity ?? 0) > 0 ? 'in_stock' : 'out_of_stock',
        image: image ? { src: `${base}/${image.storageKey}_medium.webp`, alt: image.alt ?? product.name, width: image.width, height: image.height } : null,
      }];
    }));
    const items = savedItems.flatMap((item) => {
      const product = byId.get(item.productId);
      return product ? [{ productId: item.productId, quantity: item.quantity, product }] : [];
    });
    return { items };
  }

  async saveBusinessCart(clientId: string, dto: BusinessCartDto) {
    const client = await this.prisma.client.findUnique({ where: { id: clientId }, select: { type: true, isActive: true } });
    if (!client || client.type !== 'BUSINESS' || !client.isActive) throw new UnauthorizedException('Business account is inactive or not found');
    const items = dto.items.map(({ productId, quantity }) => ({ productId, quantity }));
    const productIds = [...new Set(items.map((item) => item.productId))];
    if (productIds.length !== items.length) throw new BadRequestException('Cart contains duplicate products');
    if (productIds.length) {
      const activeProducts = await this.prisma.product.count({ where: { id: { in: productIds }, isActive: true } });
      if (activeProducts !== productIds.length) throw new BadRequestException('Cart contains unavailable products');
    }
    await this.prisma.client.update({ where: { id: clientId }, data: { savedCart: items as Prisma.InputJsonValue } });
    return { items };
  }

  async businessOrders(clientId: string, page = 1, limit = 20) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(50, Math.max(1, limit));
    const where = { clientId };
    const [total, orders] = await this.prisma.$transaction([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
        select: {
          id: true, orderNumber: true, status: true, subtotal: true,
          discountAmount: true, totalAmount: true, currency: true, createdAt: true,
          paymentMethod: true,
          items: { select: { id: true, productName: true, sku: true, quantity: true, unitPrice: true, lineTotal: true } },
        },
      }),
    ]);
    const data = orders.map((order) => ({
      ...order,
      subtotal: order.subtotal.toString(),
      discountAmount: order.discountAmount.toString(),
      totalAmount: order.totalAmount.toString(),
      items: order.items.map((item) => ({
        ...item,
        unitPrice: item.unitPrice.toString(),
        lineTotal: item.lineTotal.toString(),
      })),
    }));
    return buildPaginatedResponse(data, total, safePage, safeLimit);
  }

  async businessOrder(clientId: string, orderNumber: string) {
    const order = await this.prisma.order.findFirst({
      where: { clientId, orderNumber },
      select: {
        id: true, orderNumber: true, status: true, subtotal: true,
        discountAmount: true, totalAmount: true, currency: true, createdAt: true,
        paymentMethod: true,
        customerPoNumber: true, paymentTerms: true, requestedDeliveryDate: true,
        items: { select: { id: true, productName: true, sku: true, quantity: true, unitPrice: true, discountAmount: true, lineTotal: true } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    return {
      ...order,
      subtotal: order.subtotal.toString(),
      discountAmount: order.discountAmount.toString(),
      totalAmount: order.totalAmount.toString(),
      items: order.items.map((item) => ({
        ...item,
        unitPrice: item.unitPrice.toString(),
        discountAmount: item.discountAmount.toString(),
        lineTotal: item.lineTotal.toString(),
      })),
    };
  }

  async me(userId: string) {
    const user = await this.validateUserById(userId);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    return this.sanitize(user);
  }

  async validateUserById(userId: string): Promise<AuthUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        role: {
          include: {
            rolePermissions: { include: { permission: true } },
          },
        },
        userPermissions: { include: { permission: true } },
      },
    });

    if (!user) {
      return null;
    }

    return this.toAuthUser(user);
  }

  /**
   * Resolve the stored RBAC grants without the legacy OWNER/CTO full-access
   * shortcut. AI routes use this so their explicit ai.use grant is mandatory.
   */
  async getExplicitEffectivePermissionsById(
    userId: string,
  ): Promise<PermissionCode[]> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        isActive: true,
        role: {
          select: {
            rolePermissions: {
              select: { permission: { select: { code: true } } },
            },
          },
        },
        userPermissions: {
          select: { granted: true, permission: { select: { code: true } } },
        },
      },
    });

    if (!user?.isActive) return [];

    const grants = new Set(
      user.role.rolePermissions.map(({ permission }) => permission.code),
    );
    for (const override of user.userPermissions) {
      if (override.granted) grants.add(override.permission.code);
      else grants.delete(override.permission.code);
    }

    return [...grants] as PermissionCode[];
  }

  resolvePermissions(user: {
    role: {
      name: string;
      rolePermissions: { permission: { code: string } }[];
    };
    userPermissions: { granted: boolean; permission: { code: string } }[];
  }): PermissionCode[] {
    // OWNER and CTO retain full admin access regardless of role/permission edits.
    if (hasFullAdminAccess(user.role.name)) {
      return [...ALL_PERMISSION_CODES];
    }

    const set = new Set<string>(
      user.role.rolePermissions.map((rp) => rp.permission.code),
    );

    for (const up of user.userPermissions) {
      if (up.granted) {
        set.add(up.permission.code);
      } else {
        set.delete(up.permission.code);
      }
    }

    return [...set] as PermissionCode[];
  }

  private toAuthUser(user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    isActive: boolean;
    role: {
      name: string;
      rolePermissions: { permission: { code: string } }[];
    };
    userPermissions: { granted: boolean; permission: { code: string } }[];
  }): AuthUser {
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role.name,
      isActive: user.isActive,
      permissions: this.resolvePermissions(user),
    };
  }

  private sanitize(user: AuthUser) {
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      permissions: user.permissions,
      isActive: user.isActive,
    };
  }
}
