export function dashboardSummary(drafts: number | null, outOfStock: number | null): string {
  const parts: string[] = []
  if (drafts !== null && drafts > 0) parts.push(`${drafts.toLocaleString('en-US')} ${drafts === 1 ? 'draft' : 'drafts'} awaiting confirmation`)
  if (outOfStock !== null && outOfStock > 0) parts.push(`${outOfStock.toLocaleString('en-US')} ${outOfStock === 1 ? 'product' : 'products'} out of stock`)
  return parts.join(' · ')
}
