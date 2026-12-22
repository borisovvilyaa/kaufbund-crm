import type { Category } from '~/utils/api/types'

export function useCategoryLabel(categories: Ref<Category[]>) {
  return (category: Category) => {
    const path = [category.name]
    const visited = new Set([category.id])
    let parentId = category.parentId
    while (parentId && !visited.has(parentId)) {
      visited.add(parentId)
      const parent = categories.value.find((item) => item.id === parentId)
      if (!parent) break
      path.unshift(parent.name)
      parentId = parent.parentId
    }
    return path.join(' / ')
  }
}
