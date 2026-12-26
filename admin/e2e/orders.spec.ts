import { expect, test } from '@playwright/test'

test('tracks stock through draft, confirmation and cancellation', async ({ page }) => {
  const email = process.env.E2E_OWNER_EMAIL
  const password = process.env.E2E_OWNER_PASSWORD
  if (!email || !password) throw new Error('Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD')

  const loginResponse = await page.goto('/login')
  const pageHeaders = loginResponse?.headers() ?? {}
  expect(pageHeaders['content-security-policy']).toContain("default-src 'self'")
  expect(pageHeaders['x-frame-options']).toBe('DENY')
  expect(pageHeaders['x-content-type-options']).toBe('nosniff')
  expect(pageHeaders['referrer-policy']).toBe('strict-origin-when-cross-origin')

  const apiHeaders = await page.evaluate(async () => {
    const response = await fetch('/api/health')
    return {
      csp: response.headers.get('content-security-policy'),
      frame: response.headers.get('x-frame-options'),
      contentType: response.headers.get('x-content-type-options'),
      referrer: response.headers.get('referrer-policy'),
    }
  })
  expect(apiHeaders.csp).toContain("default-src 'self'")
  expect(apiHeaders.frame).toBe('DENY')
  expect(apiHeaders.contentType).toBe('nosniff')
  expect(apiHeaders.referrer).toBe('strict-origin-when-cross-origin')

  await page.getByLabel('Email').fill(email)
  await page.locator('#password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/$/)

  const productId = await page.evaluate(async () => {
    const response = await fetch('/api/products?search=KB-DEMO-ESP-001&limit=20')
    if (!response.ok) throw new Error(`Product lookup failed with HTTP ${response.status}`)
    const body = await response.json() as { data: Array<{ id: string; sku: string }> }
    const product = body.data.find((item) => item.sku === 'KB-DEMO-ESP-001')
    if (!product) throw new Error('Demo product KB-DEMO-ESP-001 was not found')
    return product.id
  })

  const readStock = () => page.evaluate(async (id) => {
    const response = await fetch(`/api/inventory/${id}`)
    if (!response.ok) throw new Error(`Inventory lookup failed with HTTP ${response.status}`)
    const body = await response.json() as { quantity: number }
    return body.quantity
  }, productId)
  const stockBefore = await readStock()

  await page.goto('/orders/new')
  await page.locator('#order-client-search').fill('Studio Alba')
  await page.getByRole('option', { name: /Studio Alba/ }).click()
  await page.getByRole('button', { name: 'Add products' }).click()
  await page.getByLabel('Search products').fill('KB-DEMO-ESP-001')

  const productRow = page.getByRole('row').filter({ hasText: 'KB-DEMO-ESP-001' })
  await expect(productRow).toBeVisible()
  const addProduct = productRow.getByRole('button', { name: 'Add Espresso Roma to order' })
  await addProduct.click()
  await addProduct.click()
  await expect(page.getByText('USD 36.00', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Close drawer' }).click()

  const createdOrderResponse = page.waitForResponse((response) =>
    response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/orders',
  )
  await page.getByRole('button', { name: 'Create draft order' }).click()
  const createdOrder = await (await createdOrderResponse).json() as { id: string; totalAmount: string }
  expect(Number(createdOrder.totalAmount)).toBe(36)
  expect(await readStock()).toBe(stockBefore)

  await page.goto(`/orders/${createdOrder.id}`)
  await expect(page.getByRole('button', { name: 'Confirm order' })).toBeVisible()
  await page.getByRole('button', { name: 'Confirm order' }).click()
  await expect(page.locator('[data-status="CONFIRMED"]')).toBeVisible()

  const confirmedOrder = await page.evaluate(async (id) => {
    const response = await fetch(`/api/orders/${id}`)
    if (!response.ok) throw new Error(`Order lookup failed with HTTP ${response.status}`)
    return await response.json() as { status: string; totalAmount: string }
  }, createdOrder.id)
  expect(confirmedOrder.status).toBe('CONFIRMED')
  expect(Number(confirmedOrder.totalAmount)).toBe(36)
  await expect.poll(readStock).toBe(stockBefore - 2)

  await page.getByRole('button', { name: 'Cancel order', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(page.locator('[data-status="CANCELLED"]')).toBeVisible()
  await expect.poll(readStock).toBe(stockBefore)
})
