export type SalesRow = {
  section: string
  label: string
  sku: string | null
  orders: number
  units: number
  revenue: string
  turnover: number | null
}
export type SalesReport = {
  from: string
  to: string
  previous: string
  groups: string[]
  stock: boolean
  reports: {
    currency: string
    retention: { previous: number; returning: number } | null
    rows: SalesRow[]
  }[]
}

export function offsetDate(date: string, days: number) {
  return new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10)
}

export function summarize(rows: SalesRow[]) {
  const orders = rows.reduce((sum, row) => sum + row.orders, 0)
  const units = rows.reduce((sum, row) => sum + row.units, 0)
  const cents = rows.reduce(
    (sum, row) => sum + Math.round(Number(row.revenue) * 100),
    0,
  )
  return {
    orders,
    units,
    revenue: cents / 100,
    average: orders ? cents / 100 / orders : 0,
  }
}

export function downloadSales(
  data: SalesReport,
  report: SalesReport['reports'][number],
) {
  const escape = (text: string) =>
    text
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
  const sheets = ['Daily', ...data.groups].map((group) => {
    const stock = group === 'Products' && data.stock
    const rows = [
      [
        'Completed orders by creation date (UTC)',
        data.from,
        data.to,
        report.currency,
      ],
      ...(group === 'Daily'
        ? [['Previous period', data.previous, offsetDate(data.from, -1)]]
        : []),
      [
        group,
        'SKU',
        'Orders',
        'Units',
        'Revenue',
        ...(stock ? ['Turnover'] : []),
      ],
      ...report.rows
        .filter((row) => row.section === group)
        .map((row) => [
          row.label,
          row.sku,
          row.orders,
          row.units,
          Number(row.revenue),
          ...(stock ? [row.turnover] : []),
        ]),
    ]
    return (
      '<Worksheet ss:Name="' +
      escape(group) +
      '"><Table>' +
      rows
        .map(
          (row) =>
            '<Row>' +
            row
              .map(
                (value) =>
                  '<Cell><Data ss:Type="' +
                  (typeof value === 'number' ? 'Number' : 'String') +
                  '">' +
                  escape(String(value ?? '')) +
                  '</Data></Cell>',
              )
              .join('') +
            '</Row>',
        )
        .join('') +
      '</Table></Worksheet>'
    )
  })
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
    sheets.join('') +
    '</Workbook>'
  const link = document.createElement('a')
  link.download =
    ['Sales', report.currency, data.from, data.to].join('-') + '.xml'
  link.href = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}
