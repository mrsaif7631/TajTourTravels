function roundCurrency(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function cleanText(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validateManualBill(input = {}) {
  const billType = cleanText(input.billType, 10).toLowerCase() || "rcm";
  const invoiceDate = cleanText(input.invoiceDate, 10);
  const departureDate = cleanText(input.departureDate, 10) || invoiceDate;
  const returnDate = cleanText(input.returnDate, 10);
  const bill = {
    billType,
    customerName: cleanText(input.customerName, 100),
    companyName: cleanText(input.companyName, 150),
    customerGstin: cleanText(input.customerGstin, 20).toUpperCase(),
    customerAddress: cleanText(input.customerAddress, 500),
    phone: cleanText(input.phone, 30),
    email: cleanText(input.email, 150),
    invoiceDate,
    origin: cleanText(input.origin, 100),
    destination: cleanText(input.destination, 100),
    departureDate,
    returnDate,
    carNumber: cleanText(input.carNumber, 30),
    placeOfSupply: cleanText(input.placeOfSupply, 100),
    packageType: cleanText(input.packageType, 60) || "Travel service",
    advanceAmount: Number(input.advanceAmount || 0),
    bankName: cleanText(input.bankName, 100),
    bankAccountName: cleanText(input.bankAccountName, 100),
    bankAccountNumber: cleanText(input.bankAccountNumber, 40),
    bankBranch: cleanText(input.bankBranch, 100),
    bankIfsc: cleanText(input.bankIfsc, 20),
    upiId: cleanText(input.upiId, 100),
    transactionId: cleanText(input.transactionId, 100),
  };
  const errors = [];
  if (!["rcm", "gst18"].includes(bill.billType)) errors.push("Choose either the RCM 5% or regular GST 18% bill type.");
  if (!bill.customerName) errors.push("Enter the customer or bill-to name.");
  if (bill.phone && !/^[+()\d\s-]{7,30}$/.test(bill.phone)) errors.push("Enter a valid phone number.");
  if (bill.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bill.email)) errors.push("Enter a valid email address.");
  if (!isValidDate(bill.invoiceDate)) errors.push("Choose a valid bill date.");
  if (!bill.origin) errors.push("Enter the journey start.");
  if (!bill.destination) errors.push("Enter the journey destination.");
  if (!isValidDate(bill.departureDate)) errors.push("Choose a valid journey start date.");
  if (bill.returnDate && (!isValidDate(bill.returnDate) || bill.returnDate < bill.departureDate)) {
    errors.push("The journey end date must be on or after the start date.");
  }
  if (!Number.isFinite(bill.advanceAmount) || bill.advanceAmount < 0 || bill.advanceAmount > 100000000) {
    errors.push("Advance must be between ₹0 and ₹10,00,00,000.");
  }
  if (!Array.isArray(input.lineItems) || input.lineItems.length > 5) {
    errors.push("Enter between 1 and 5 service items.");
  }

  const lineItems = [];
  if (Array.isArray(input.lineItems)) {
    input.lineItems.forEach((item, index) => {
      const description = cleanText(item?.description, 100);
      const rawQuantity = item?.quantity;
      const rawRate = item?.rate;
      if (!description && (rawRate === "" || rawRate === undefined)) return;
      const quantity = Number(rawQuantity);
      const rate = Number(rawRate);
      if (!description) errors.push(`Enter a description for service item ${index + 1}.`);
      if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 20000) {
        errors.push(`Quantity for service item ${index + 1} must be between 0 and 20,000.`);
      }
      if (!Number.isFinite(rate) || rate < 0 || rate > 1000000) {
        errors.push(`Rate for service item ${index + 1} must be between ₹0 and ₹10,00,000.`);
      }
      if (description && Number.isFinite(quantity) && quantity > 0 && quantity <= 20000 &&
        Number.isFinite(rate) && rate >= 0 && rate <= 1000000) {
        lineItems.push({
          description,
          quantity,
          unit: cleanText(item?.unit, 20),
          rate: roundCurrency(rate),
          amount: roundCurrency(quantity * rate),
        });
      }
    });
  }
  if (!lineItems.length) errors.push("Add at least one complete service item.");
  const subtotal = roundCurrency(lineItems.reduce((sum, item) => sum + item.amount, 0));
  if (!Number.isFinite(subtotal) || subtotal < 1 || subtotal > 100000000) {
    errors.push("Service subtotal must be between ₹1 and ₹10,00,00,000.");
  }
  if (Number.isFinite(bill.advanceAmount) && bill.advanceAmount > subtotal) {
    errors.push("Advance must not exceed the service subtotal.");
  }

  const rcmGstAmount = roundCurrency(subtotal * 0.05);
  const regularGstAmount = roundCurrency(subtotal * 0.18);
  return {
    bill: {
      ...bill,
      lineItems,
      subtotal,
      rcmGstAmount,
      rcmGrossTotal: roundCurrency(subtotal + rcmGstAmount),
      regularGstAmount,
      regularGrandTotal: roundCurrency(subtotal + regularGstAmount),
    },
    errors,
  };
}

module.exports = { validateManualBill };
