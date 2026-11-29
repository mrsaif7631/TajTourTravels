const assert = require("node:assert/strict");
const test = require("node:test");
const { calculateInvoicePricing } = require("./invoice-pricing");

test("calculates distance fare, tolls, invoice total, and balance", () => {
  const { invoice, errors } = calculateInvoicePricing({
    distanceKm: 850,
    ratePerKm: 40,
    tollCharges: 8500,
    advanceAmount: 10000,
  });

  assert.deepEqual(errors, []);
  assert.equal(invoice.distanceFare, 34000);
  assert.equal(invoice.totalAmount, 42500);
  assert.equal(invoice.advanceAmount, 10000);
});

test("rejects an advance greater than the calculated invoice total", () => {
  const { errors } = calculateInvoicePricing({
    distanceKm: 100,
    ratePerKm: 10,
    tollCharges: 0,
    advanceAmount: 1001,
  });

  assert.ok(errors.includes("Advance must not exceed the calculated invoice total."));
});

test("rounds the distance fare and tolls to currency precision", () => {
  const { invoice, errors } = calculateInvoicePricing({
    distanceKm: 10.01,
    ratePerKm: 1.25,
    tollCharges: 0.555,
    advanceAmount: 0,
  });

  assert.deepEqual(errors, []);
  assert.equal(invoice.distanceFare, 12.51);
  assert.equal(invoice.tollCharges, 0.56);
  assert.equal(invoice.totalAmount, 13.07);
});

test("calculates GST and the final amount using itemized service and trip charges", () => {
  const { invoice, errors } = calculateInvoicePricing({
    distanceKm: 4,
    ratePerKm: 4950,
    tollCharges: 0,
    advanceAmount: 0,
    gstRate: 18,
    additionalItems: [
      { description: "Extra KM running", quantity: 273, unit: "KM", rate: 19.5 },
      { description: "Night charges", quantity: 4, unit: "Night", rate: 300 },
    ],
  });

  assert.deepEqual(errors, []);
  assert.equal(invoice.totalAmount, 26323.5);
  assert.equal(invoice.gstAmount, 4738.23);
  assert.equal(invoice.grandTotal, 31061.73);
  assert.equal(invoice.lineItems.length, 3);
});

test("rejects more additional bill items than the invoice can display", () => {
  const { errors } = calculateInvoicePricing({
    distanceKm: 1,
    ratePerKm: 10,
    additionalItems: [
      { description: "Night", quantity: 1, rate: 1 },
      { description: "Hours", quantity: 1, rate: 1 },
      { description: "Extra km", quantity: 1, rate: 1 },
      { description: "Package", quantity: 1, rate: 1 },
    ],
  });

  assert.ok(errors.includes("Add no more than 3 additional bill items."));
});
