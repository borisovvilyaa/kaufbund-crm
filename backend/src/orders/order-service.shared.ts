import { OrderStatus, Prisma } from '@prisma/client';

export const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.DRAFT]: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
  [OrderStatus.CONFIRMED]: [OrderStatus.COMPLETED, OrderStatus.CANCELLED],
  [OrderStatus.COMPLETED]: [],
  [OrderStatus.CANCELLED]: [],
};

export const ORDER_CLIENT = {
  select: {
    id: true, type: true, name: true, email: true, phone: true, companyName: true,
    address: true, streetAddress: true, unit: true, city: true, state: true, zipCode: true,
    notes: true, isActive: true, createdById: true, createdAt: true, updatedAt: true,
  },
} satisfies Prisma.ClientDefaultArgs;
export const ORDER_CREATOR = { select: { id: true, email: true, firstName: true, lastName: true } } satisfies Prisma.UserDefaultArgs;
