import { invoiceNumberFromOrder, resolveOrderNumber } from './invoice-number.js';
it('resolves an invoice back to the original order without changing order references', () => {
  expect(resolveOrderNumber('100021')).toBe('ORD-000021');
  for (const id of ['ORD-000001','ORD-000021','ORD-1000001']) {
    expect(resolveOrderNumber(invoiceNumberFromOrder(id))).toBe(id);
    expect(resolveOrderNumber(id)).toBe(id);
  }
  expect(resolveOrderNumber('SYN-ORD-001')).toBe('SYN-ORD-001');
});
