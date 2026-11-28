const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ExcelJS = require("exceljs");
const { archiveInvoice } = require("./billing");

const booking = {
  bookingCode: "TJ-2026-ABC123",
  fullName: "Asha Traveler",
  phone: "+91 98765 43210",
  email: "asha@example.com",
  origin: "Jabalpur",
  destination: "Jaipur",
  departureDate: "2026-12-10",
  returnDate: "2026-12-15",
  travelers: 2,
  packageType: "Royal & heritage",
  notes: "Anniversary trip",
};
const invoice = {
  invoiceNo: booking.bookingCode,
  invoiceDate: "2026-11-24",
  totalAmount: 42500,
  advanceAmount: 10000,
};

test("archives an invoice workbook and one repeat-safe backup row", async (t) => {
  const backupDir = await fs.mkdtemp(path.join(os.tmpdir(), "taj-travel-test-"));
  t.after(() => fs.rm(backupDir, { recursive: true, force: true }));

  const [invoiceBuffer] = await Promise.all([
    archiveInvoice(booking, invoice, backupDir),
    archiveInvoice(booking, invoice, backupDir),
  ]);
  const invoiceWorkbook = new ExcelJS.Workbook();
  await invoiceWorkbook.xlsx.load(invoiceBuffer);
  const invoiceSheet = invoiceWorkbook.getWorksheet("Travel Invoice");
  assert.ok(invoiceSheet);
  const invoiceValues = invoiceSheet.getSheetValues().flat();
  assert.ok(invoiceValues.includes(booking.bookingCode));
  assert.ok(invoiceValues.includes(`Name: ${booking.fullName}`));
  assert.ok(invoiceValues.includes("2.5%"));
  assert.ok(invoiceValues.includes("₹32,500.00"));

  const backupWorkbook = new ExcelJS.Workbook();
  await backupWorkbook.xlsx.readFile(path.join(backupDir, "tour-bookings-backup.xlsx"));
  const backupSheet = backupWorkbook.getWorksheet("Invoices");
  assert.equal(backupSheet.rowCount, 2);
  assert.equal(backupSheet.getCell("A2").value, booking.bookingCode);
  assert.equal(backupSheet.getCell("L2").value, invoice.totalAmount);
  assert.equal(backupSheet.getCell("N2").value, invoice.totalAmount - invoice.advanceAmount);
  await fs.access(path.join(backupDir, `${invoice.invoiceNo}.xlsx`));
});
