function invalid(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function calculateLeaseBreakdown(input) {
  const defaults = {
    deposit: 0,
    residualValue: Number(input.vehiclePrice) * 0.4,
    annualInterestRatePercent: 4.9,
    monthlyServiceFee: 35,
    marginPercent: 8,
    taxRatePercent: 20,
  };
  const values = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    values[key] = Number(input[key] ?? fallback);
  }
  values.vehiclePrice = Number(input.vehiclePrice);
  values.termMonths = Number(input.termMonths);

  if (!Number.isFinite(values.vehiclePrice) || values.vehiclePrice <= 0) throw invalid("Vehicle price must be greater than zero.");
  if (!Number.isInteger(values.termMonths) || ![24, 36, 48, 60].includes(values.termMonths)) {
    throw invalid("Lease term must be 24, 36, 48, or 60 months.");
  }
  for (const key of ["deposit", "residualValue", "annualInterestRatePercent", "monthlyServiceFee", "marginPercent", "taxRatePercent"]) {
    if (!Number.isFinite(values[key]) || values[key] < 0) throw invalid(`${key} must be a non-negative number.`);
  }
  if (values.deposit >= values.vehiclePrice) throw invalid("Deposit must be less than the vehicle price.");
  if (values.deposit + values.residualValue > values.vehiclePrice) {
    throw invalid("Deposit plus residual value cannot exceed the vehicle price.");
  }
  if (values.annualInterestRatePercent > 50) throw invalid("Annual interest rate cannot exceed 50%.");
  if (values.marginPercent > 100 || values.taxRatePercent > 100) throw invalid("Margin and tax rates cannot exceed 100%.");

  const round = (amount) => Number(amount.toFixed(2));
  const depreciation = round((values.vehiclePrice - values.deposit - values.residualValue) / values.termMonths);
  const financeCharge = round(
    ((values.vehiclePrice - values.deposit + values.residualValue) * values.annualInterestRatePercent) / 2400,
  );
  const serviceFee = round(values.monthlyServiceFee);
  const margin = round((depreciation + financeCharge + serviceFee) * values.marginPercent / 100);
  const subtotal = round(depreciation + financeCharge + serviceFee + margin);
  const vat = round(subtotal * values.taxRatePercent / 100);

  return {
    currency: "EUR",
    termMonths: values.termMonths,
    components: { depreciation, financeCharge, serviceFee, margin, vat },
    subtotal,
    monthlyTotal: round(subtotal + vat),
  };
}

module.exports = { calculateLeaseBreakdown };
