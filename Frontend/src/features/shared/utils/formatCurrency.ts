export const formatInr = (amount: number): string =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);

export const formatPaiseToInr = (paise: number): string => {
  const rupees = paise / 100;
  const hasFraction = Math.abs(paise % 100) !== 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format(rupees);
};

export const formatQuantityWithUnit = (
  quantity: number,
  unitShort: "m" | "pc"
): string => {
  const formatted = Number.isInteger(quantity)
    ? quantity.toFixed(unitShort === "m" ? 1 : 0)
    : quantity.toFixed(1);
  return unitShort === "m" ? `${formatted} m` : `${formatted} pc`;
};
