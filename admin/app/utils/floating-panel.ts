/** Place a measured panel next to its trigger without crossing viewport edges. */
export function floatingPanelPosition(anchor: { left: number; right: number; top: number; bottom: number }, width: number, height: number, viewportWidth: number, viewportHeight: number, align: 'start' | 'end' = 'end') {
  const gap = 8
  const left = Math.max(gap, Math.min(align === 'start' ? anchor.left : anchor.right - width, viewportWidth - width - gap))
  const below = anchor.bottom + 4
  const top = below + height <= viewportHeight - gap ? below : Math.max(gap, anchor.top - height - 4)
  return { left: `${left}px`, top: `${top}px` }
}
