export function formatPriceOre(amount: number): string {
  return (amount / 100).toLocaleString('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
