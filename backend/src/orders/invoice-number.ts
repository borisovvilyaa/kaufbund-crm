const offset = 100000;

export function invoiceNumberFromOrder(orderNumber: string) {
  const digits = orderNumber.replace(/\D/g, '');
  return digits ? String(offset + Number(digits)) : orderNumber;
}

export function resolveOrderNumber(reference: string) {
  const value = reference.trim();
  const number = Number(value);
  return /^\d+$/.test(value) && Number.isSafeInteger(number) && number > offset
    ? 'ORD-' + String(number - offset).padStart(6, '0')
    : value;
}
