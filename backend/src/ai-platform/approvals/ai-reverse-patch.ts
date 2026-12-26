import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { canonicalJson } from '../tools/ai-canonical-json.js';

type Row = Record<string, unknown>;
export type ReversePatch = { items: Row[]; fingerprint: string };
// Only fields that round-trip through the same confirmed handler are eligible.
// Do not snapshot customer contacts, credentials, stock balances or order state.
export async function readBatch(
  tx: Prisma.TransactionClient,
  name: string,
  input: Row,
) {
  const targets: Record<string, string> = {
    crm_update_products: 'productId',
    crm_set_product_status: 'productId',
    crm_update_brands: 'brandId',
    crm_set_brand_status: 'brandId',
    crm_update_categories: 'categoryId',
    crm_set_category_status: 'categoryId',
    crm_set_client_status: 'clientId',
  };
  const key = targets[name];
  if (!key) return;
  const rows = input.items as Row[];
  if (
    rows.some((r) => 'inventoryQuantity' in r) ||
    new Set(rows.map((r) => r[key])).size !== rows.length
  )
    return;
  const items: Row[] = [];
  const snapshots: Row[] = [];
  for (const row of rows) {
    const where = { id: String(row[key]) };
    const stored: Row | null =
      key === 'productId'
        ? await tx.product.findUnique({ where, omit: { purchasePrice: !('purchasePrice' in row || (row.clearFields as string[] | undefined)?.includes('purchasePrice')) } })
        : key === 'categoryId'
          ? await tx.category.findUnique({ where })
          : key === 'brandId'
            ? await tx.brand.findUnique({ where })
            : await tx.client.findUnique({
                where,
                select: { id: true, isActive: true, updatedAt: true },
              });
    if (!stored) return;
    const value = JSON.parse(JSON.stringify(stored)) as Row;
    snapshots.push(value);
    const inverse: Row = { [key]: where.id };
    const clear: string[] = [];
    const fields = new Set([
      ...Object.keys(row),
      ...((row.clearFields as string[] | undefined) ?? []),
    ]);
    if (fields.has('name')) fields.add('slug');
    for (const field of fields) {
      if (field === key || field === 'clearFields') continue;
      if (!Object.hasOwn(value, field)) return;
      if (value[field] === null) clear.push(field);
      else inverse[field] = value[field];
    }
    if (clear.length) inverse.clearFields = clear;
    items.push(inverse);
  }
  return {
    items,
    fingerprint: createHash('sha256')
      .update(canonicalJson(snapshots))
      .digest('hex'),
  };
}
