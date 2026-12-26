import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma, PrismaClient } from '@prisma/client';

type BusinessTransaction = {
  client: Prisma.TransactionClient;
  afterCommit: Array<() => Promise<void>>;
};

const businessTransaction = new AsyncLocalStorage<BusinessTransaction>();

export function deferBusinessCommit(work: () => Promise<void>) {
  const active = businessTransaction.getStore();
  if (active) {
    active.afterCommit.push(work);
    return true;
  }
  return false;
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    super({ omit: { product: { purchasePrice: true }, order: { adminRequestFingerprint: true, assistantIdempotencyKey: true } } });
    return new Proxy(this, {
      get(target, key, receiver) {
        const active = businessTransaction.getStore();
        if (active && key === '$transaction') {
          return (work: Array<Promise<unknown>> | ((client: Prisma.TransactionClient) => Promise<unknown>)) =>
            typeof work === 'function' ? work(active.client) : Promise.all(work);
        }
        if (active && key in active.client) {
          const value = Reflect.get(active.client, key);
          return typeof value === 'function' ? value.bind(active.client) : value;
        }
        return Reflect.get(target, key, receiver);
      },
    });
  }

  async runBusinessTransaction<T>(work: (client: Prisma.TransactionClient) => Promise<T>) {
    const afterCommit: BusinessTransaction['afterCommit'] = [];
    const result = await this.$transaction(
      (client) => businessTransaction.run({ client, afterCommit }, () => work(client)),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 },
    );
    for (const effect of afterCommit) {
      try {
        await effect();
      } catch {
        new Logger(PrismaService.name).warn('Post-commit business cleanup failed');
      }
    }
    return result;
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
