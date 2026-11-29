function roundCurrency(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function calculateInvoicePricing({
  distanceKm,
  ratePerKm,
  tollCharges = 0,
  advanceAmount = 0,
  gstRate = 0,
  additionalItems = [],
}) {
  const rawDistance = Number(distanceKm);
  const rawRate = Number(ratePerKm);
  const rawTolls = Number(tollCharges);
  const rawAdvance = Number(advanceAmount);
  const rawGstRate = Number(gstRate);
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
  if (!Number.isFinite(rawGstRate) || rawGstRate < 0 || rawGstRate > 100) {
    errors.push("GST rate must be between 0% and 100%.");
  }
  if (!Array.isArray(additionalItems) || additionalItems.length > 3) {
    errors.push("Add no more than 3 additional bill items.");
  }

  const normalizedItems = [];
  if (Array.isArray(additionalItems)) {
    additionalItems.forEach((item, index) => {
      const description = typeof item?.description === "string" ? item.description.trim().slice(0, 100) : "";
      const quantity = Number(item?.quantity);
      const rate = Number(item?.rate);
      if (!description) errors.push(`Enter a description for bill item ${index + 1}.`);
      if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 20000) {
        errors.push(`Quantity for bill item ${index + 1} must be between 0 and 20,000.`);
      }
      if (!Number.isFinite(rate) || rate < 0 || rate > 1000000) {
        errors.push(`Rate for bill item ${index + 1} must be between ₹0 and ₹10,00,000.`);
      }
      if (description && Number.isFinite(quantity) && quantity > 0 && Number.isFinite(rate) && rate >= 0) {
        normalizedItems.push({
          description,
          quantity,
          unit: typeof item?.unit === "string" ? item.unit.trim().slice(0, 20) : "",
          rate: roundCurrency(rate),
          amount: roundCurrency(quantity * rate),
        });
      }
    });
  }

  const distance = Number.isFinite(rawDistance) ? rawDistance : NaN;
  const rate = Number.isFinite(rawRate) ? roundCurrency(rawRate) : NaN;
  const tolls = Number.isFinite(rawTolls) ? roundCurrency(rawTolls) : NaN;
  const advance = Number.isFinite(rawAdvance) ? roundCurrency(rawAdvance) : NaN;
  const taxRate = Number.isFinite(rawGstRate) ? roundCurrency(rawGstRate) : NaN;
  const distanceFare = Number.isFinite(distance) && Number.isFinite(rate)
    ? roundCurrency(distance * rate)
    : NaN;
  const lineItems = [];
  if (Number.isFinite(distanceFare)) {
    lineItems.push({
      description: "Rent a cab service (SAC 9966)",
      quantity: distance,
      unit: "KM",
      rate,
      amount: distanceFare,
    });
  }
  if (Number.isFinite(tolls) && tolls > 0) {
    lineItems.push({ description: "Toll charges", quantity: 1, unit: "Trip", rate: tolls, amount: tolls });
  }
  lineItems.push(...normalizedItems);
  const totalAmount = lineItems.length && lineItems.every((item) => Number.isFinite(item.amount))
    ? roundCurrency(lineItems.reduce((sum, item) => sum + item.amount, 0))
    : NaN;
  const gstAmount = Number.isFinite(totalAmount) && Number.isFinite(taxRate)
    ? roundCurrency(totalAmount * taxRate / 100)
    : NaN;
  const grandTotal = Number.isFinite(totalAmount) && Number.isFinite(gstAmount)
    ? roundCurrency(totalAmount + gstAmount)
    : NaN;
  if (
    !Number.isFinite(totalAmount) ||
    totalAmount < 1 ||
    totalAmount > 100000000 ||
    !Number.isFinite(grandTotal) ||
    grandTotal < 1 ||
    grandTotal > 100000000
  ) {
    errors.push("Calculated invoice total must be between ₹1 and ₹10,00,00,000.");
  }
  if (Number.isFinite(advance) && Number.isFinite(grandTotal) && advance > grandTotal) {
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
      gstRate: taxRate,
      gstAmount,
      grandTotal,
      lineItems,
    },
    errors,
  };
}

module.exports = { calculateInvoicePricing, roundCurrency };
