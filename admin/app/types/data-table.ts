export type DataTableDensity = 'comfortable' | 'compact'

export type DataTableColumn<T> = {
  key: keyof T & string
  label: string
  align?: 'left' | 'center' | 'right'
  sortable?: boolean
  width?: string
  minWidth?: string
  maxWidth?: string
  className?: string
  headerClassName?: string
  hideable?: boolean
  required?: boolean
  /** Optional accessor used by default cell renderer */
  accessor?: (row: T) => unknown
}
