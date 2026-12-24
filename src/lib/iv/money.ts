// "$1,200", or "$1,200.50" with `cents`. IV accepts codes of up to ten letters
// (USDC, a community currency), and Intl throws on any that isn't three, so
// those read "USDC 1,200".
export function formatMoney(value: number, currency?: string | null, { cents = false } = {}): string {
  const code = currency?.trim().toUpperCase() || "USD";
  const digits = cents ? 2 : 0;
  const options = { minimumFractionDigits: digits, maximumFractionDigits: digits };
  try {
    return value.toLocaleString("en-US", { style: "currency", currency: code, ...options });
  } catch {
    return `${code} ${value.toLocaleString("en-US", options)}`;
  }
}

// An amount as the ledger stores it: digits, with up to two decimal places.
export const isAmount = (value: string): boolean => /^\d+(\.\d{1,2})?$/.test(value.trim());
