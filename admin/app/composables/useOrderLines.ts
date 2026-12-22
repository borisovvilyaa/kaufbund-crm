import type { Product } from '~/utils/api/types'

type Line = { productId: string; quantity: number }

export function useOrderLines() {
  const auth = useAuthStore()
  const http = useApiClient()
  const clipboard = useState<Line[]>('order-lines:' + auth.user?.id, () => [])
  const pending = ref(false)
  const { setError, setSuccess } = useFlash()
  async function lookup(lines: Line[]) {
    const ids = [...new Set(lines.map((l) => l.productId))]
    const products: Record<string, Product> = {}
    while (ids.length) {
      const result = await http.post<Product[]>('/products/lookup', { ids: ids.splice(0, 100) })
      for (const p of result) products[p.id] = p
    }
    return products
  }
  async function paste(lines: Line[], products: Record<string, Product>) {
    if (pending.value || !clipboard.value.length || !auth.hasPermission('products.read')) return
    pending.value = true
    const copy = clipboard.value
    try {
      const current = await lookup(copy)
      const merged = lines.map((l) => ({ ...l }))
      for (const line of copy) {
        const product = current[line.productId]
        if (!product?.isActive) throw new Error('Some products are unavailable. No items were pasted.')
        const existing = merged.find((l) => l.productId === line.productId)
        if (existing) existing.quantity += line.quantity
        else merged.push({ ...line })
        if ((existing || line).quantity > 9999)
          throw new Error('Quantity exceeds the limit. No items were pasted.')
      }
      Object.assign(products, current)
      lines.splice(0, lines.length, ...merged)
      setSuccess('Items pasted. Review stock and prices before saving.')
      clipboard.value = []
    } catch (error) {
      setError(error)
    } finally {
      pending.value = false
    }
  }
  return { clipboard, lookup, paste, pending }
}
