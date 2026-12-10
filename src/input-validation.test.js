const assert = require("node:assert/strict");
const test = require("node:test");
const { validateBooking } = require("./input-validation");

const validBooking = {
  fullName: "Rizwan Khan",
  phone: "+91 98765 43210",
  email: "rizwan@example.com",
  origin: "Jabalpur",
  destination: "Dhar",
  departureDate: "2026-12-20",
  returnDate: "2026-12-22",
  travelers: 2,
  packageType: "Family holiday",
};

test("accepts individual trip requests without company billing fields", () => {
  const { booking, errors } = validateBooking(validBooking);

  assert.deepEqual(errors, []);
  assert.equal(booking.customerType, "individual");
  assert.equal(booking.companyName, "");
});

test("normalizes and validates company billing details", () => {
  const { booking, errors } = validateBooking({
    ...validBooking,
    customerType: "business",
    companyName: "New Delhi Television Ltd.",
    customerGstin: "23aaacn0865d2zx",
    customerAddress: "Bhopal, Madhya Pradesh 462016",
  });

  assert.deepEqual(errors, []);
  assert.equal(booking.customerGstin, "23AAACN0865D2ZX");
});

test("requires valid company name, GSTIN and billing address for company requests", () => {
  const { errors } = validateBooking({
    ...validBooking,
    customerType: "business",
    customerGstin: "invalid",
  });

  assert.ok(errors.includes("Enter the legal company or organization name."));
  assert.ok(errors.includes("Enter a valid 15-character company GSTIN."));
  assert.ok(errors.includes("Enter the company billing address."));
});
