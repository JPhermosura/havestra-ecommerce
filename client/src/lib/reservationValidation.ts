export function isValidFutureHarvestDate(value: string, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value
  ) {
    return false;
  }
  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  )
    .toISOString()
    .slice(0, 10);
  return value >= today;
}

export function getAvailableHarvestQuantity(
  stock: number,
  reservedQuantity = 0
) {
  if (!Number.isSafeInteger(stock) || stock < 0) return 0;
  if (!Number.isSafeInteger(reservedQuantity) || reservedQuantity < 0) return 0;
  return Math.max(0, stock - reservedQuantity);
}
