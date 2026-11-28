const INVOICE_RETENTION_MS = 60 * 60 * 1000;

function invoiceExpiresAt(generatedAt) {
  const generatedAtTime = new Date(generatedAt).valueOf();
  if (!Number.isFinite(generatedAtTime)) {
    throw new TypeError("A valid invoice generation timestamp is required.");
  }
  return new Date(generatedAtTime + INVOICE_RETENTION_MS);
}

function isInvoiceExpired(expiresAt, now = new Date()) {
  const expiresAtTime = new Date(expiresAt).valueOf();
  const nowTime = new Date(now).valueOf();
  return Number.isFinite(expiresAtTime) && Number.isFinite(nowTime) && expiresAtTime <= nowTime;
}

module.exports = { INVOICE_RETENTION_MS, invoiceExpiresAt, isInvoiceExpired };
