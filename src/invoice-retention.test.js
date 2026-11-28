const assert = require("node:assert/strict");
const test = require("node:test");
const { INVOICE_RETENTION_MS, invoiceExpiresAt, isInvoiceExpired } = require("./invoice-retention");

test("expires approved invoices one hour after generation", () => {
  const generatedAt = new Date("2026-11-28T04:47:00.000Z");
  const expiresAt = invoiceExpiresAt(generatedAt);

  assert.equal(expiresAt.valueOf(), generatedAt.valueOf() + INVOICE_RETENTION_MS);
  assert.equal(isInvoiceExpired(expiresAt, new Date(expiresAt.valueOf() - 1)), false);
  assert.equal(isInvoiceExpired(expiresAt, expiresAt), true);
});

test("rejects invalid invoice generation timestamps", () => {
  assert.throws(() => invoiceExpiresAt("not-a-date"), /valid invoice generation timestamp/);
});
