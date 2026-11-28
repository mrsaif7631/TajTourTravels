function roundCurrency(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function calculateInvoicePricing({ distanceKm, ratePerKm, tollCharges = 0, advanceAmount = 0 }) {
  const rawDistance = Number(distanceKm);
  const rawRate = Number(ratePerKm);
  const rawTolls = Number(tollCharges);
  const rawAdvance = Number(advanceAmount);
  const errors = [];

  if (!Number.isFinite(rawDistance) || rawDistance < 0 || rawDistance > 20000) {
    errors.push("Journey distance must be between 0 and 20,000 km.");
  }
  if (!Number.isFinite(rawRate) || rawRate <= 0 || rawRate > 1000000) {
    errors.push("Rate must be between ₹0.01 and ₹10,00,000 per km.");
  }
  if (!Number.isFinite(rawTolls) || rawTolls < 0 || rawTolls > 100000000) {
    errors.push("Toll charges must be between ₹0 and ₹10,00,00,000.");
  }
  if (!Number.isFinite(rawAdvance) || rawAdvance < 0) {
    errors.push("Advance must be zero or more.");
  }

  const distance = Number.isFinite(rawDistance) ? rawDistance : NaN;
  const rate = Number.isFinite(rawRate) ? roundCurrency(rawRate) : NaN;
  const tolls = Number.isFinite(rawTolls) ? roundCurrency(rawTolls) : NaN;
  const advance = Number.isFinite(rawAdvance) ? roundCurrency(rawAdvance) : NaN;
  const distanceFare = Number.isFinite(distance) && Number.isFinite(rate)
    ? roundCurrency(distance * rate)
    : NaN;
  const totalAmount = Number.isFinite(distanceFare) && Number.isFinite(tolls)
    ? roundCurrency(distanceFare + tolls)
    : NaN;
  if (!Number.isFinite(totalAmount) || totalAmount < 1 || totalAmount > 100000000) {
    errors.push("Calculated invoice total must be between ₹1 and ₹10,00,00,000.");
  }
  if (Number.isFinite(advance) && Number.isFinite(totalAmount) && advance > totalAmount) {
    errors.push("Advance must not exceed the calculated invoice total.");
  }

  return {
    invoice: {
      distanceKm: distance,
      distanceFare,
      ratePerKm: rate,
      tollCharges: tolls,
      totalAmount,
      advanceAmount: roundCurrency(advance),
    },
    errors,
  };
}

module.exports = { calculateInvoicePricing, roundCurrency };
