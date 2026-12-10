const assert = require("node:assert/strict");
const test = require("node:test");
const { validateManualBill } = require("./manual-billing");
const { createInvoiceBuffer } = require("./billing");

const validInput = {
  customerName: "Rizwan Khan",
  companyName: "New Delhi Television Ltd.",
  customerGstin: "23aaacn0865d2zx",
  invoiceDate: "2026-12-10",
  origin: "Jabalpur",
  destination: "Dhar",
  departureDate: "2026-12-10",
  lineItems: [
    { description: "Rent a cab service", quantity: 1771, unit: "KM", rate: 18 },
    { description: "Night charges", quantity: 4, unit: "Night", rate: 400 },
    { description: "Driver allowance", quantity: 4, unit: "Day", rate: 300 },
  ],
};

test("calculates separate 5% RCM and regular 18% bill totals", () => {
  const { bill, errors } = validateManualBill(validInput);

  assert.deepEqual(errors, []);
  assert.equal(bill.customerGstin, "23AAACN0865D2ZX");
  assert.equal(bill.subtotal, 34678);
  assert.equal(bill.rcmGstAmount, 1733.9);
  assert.equal(bill.rcmGrossTotal, 36411.9);
  assert.equal(bill.regularGstAmount, 6242.04);
  assert.equal(bill.regularGrandTotal, 40920.04);
});

test("accepts either manual bill type and rejects unsupported types", () => {
  const regular = validateManualBill({ ...validInput, billType: "gst18" });
  assert.deepEqual(regular.errors, []);
  assert.equal(regular.bill.billType, "gst18");

  const invalid = validateManualBill({ ...validInput, billType: "gst12" });
  assert.ok(invalid.errors.includes("Choose either the RCM 5% or regular GST 18% bill type."));
});

test("ignores an unused blank item row and rejects advance above the service subtotal", () => {
  const { errors } = validateManualBill({
    ...validInput,
    advanceAmount: 34678.01,
    lineItems: [...validInput.lineItems, { description: "", quantity: "1", rate: "" }],
  });

  assert.deepEqual(errors, ["Advance must not exceed the service subtotal."]);
});

test("rejects manual bills with missing customer or invalid service items", () => {
  const { errors } = validateManualBill({
    ...validInput,
    customerName: "",
    lineItems: [{ description: "Cab service", quantity: 0, rate: -1 }],
  });

  assert.ok(errors.includes("Enter the customer or bill-to name."));
  assert.ok(errors.includes("Quantity for service item 1 must be between 0 and 20,000."));
  assert.ok(errors.includes("Rate for service item 1 must be between ₹0 and ₹10,00,000."));
});

test("renders the RCM bill with 5% add-and-deduct treatment and the second bill at 18%", async () => {
  const { bill } = validateManualBill({
    ...validInput,
    advanceAmount: 1000,
  });
  const booking = {
    bookingCode: "MB-20261210-ABC123-RCM",
    fullName: bill.customerName,
    companyName: bill.companyName,
    customerGstin: bill.customerGstin,
    customerAddress: "Bhopal, Madhya Pradesh",
    phone: "9876543210",
    email: "",
    origin: bill.origin,
    destination: bill.destination,
    departureDate: bill.departureDate,
    returnDate: "",
    travelers: 1,
    packageType: bill.packageType,
    isManualBill: true,
  };
  const commonInvoice = {
    invoiceDate: bill.invoiceDate,
    generatedAt: "2026-12-10T07:00:00.000Z",
    totalAmount: bill.subtotal,
    advanceAmount: bill.advanceAmount,
    lineItems: bill.lineItems,
  };
  const rcmPdf = await createInvoiceBuffer(booking, {
    ...commonInvoice,
    invoiceNo: `${booking.bookingCode}`,
    gstAmount: bill.rcmGstAmount,
    grandTotal: bill.rcmGrossTotal,
  });
  const regularPdf = await createInvoiceBuffer(booking, {
    ...commonInvoice,
    invoiceNo: "MB-20261210-ABC123-GST18",
    gstRate: 18,
    gstAmount: bill.regularGstAmount,
    grandTotal: bill.regularGrandTotal,
  });
  const rcmText = rcmPdf.toString("latin1");
  const regularText = regularPdf.toString("latin1");

  assert.ok(rcmText.includes("/Count 1"));
  assert.ok(rcmText.includes(Buffer.from("REVERSE CHARGE MECHANISM").toString("hex")));
  assert.ok(rcmText.includes(Buffer.from("INR 1,733.90").toString("hex")));
  assert.ok(rcmText.includes(Buffer.from("INR 33,678.00").toString("hex")));
  assert.ok(regularText.includes("/Count 1"));
  assert.ok(regularText.includes(Buffer.from("GST @ 18%").toString("hex")));
  assert.ok(regularText.includes(Buffer.from("INR 40,920.04").toString("hex")));
});
