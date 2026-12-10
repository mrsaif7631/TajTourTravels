const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ExcelJS = require("exceljs");
const { archiveInvoice, invoiceFilename } = require("./billing");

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
  generatedAt: "2026-11-28T04:47:00.000Z",
  totalAmount: 42500,
  advanceAmount: 10000,
  distanceKm: 850,
  distanceFare: 34000,
  ratePerKm: 40,
  tollCharges: 8500,
};

test("archives a PDF invoice and one repeat-safe backup row", async (t) => {
  const backupDir = await fs.mkdtemp(path.join(os.tmpdir(), "taj-travel-test-"));
  t.after(() => fs.rm(backupDir, { recursive: true, force: true }));

  const [invoiceBuffer] = await Promise.all([
    archiveInvoice(booking, invoice, backupDir),
    archiveInvoice(booking, invoice, backupDir),
  ]);
  const invoiceText = invoiceBuffer.toString("latin1");
  assert.equal(invoiceText.slice(0, 5), "%PDF-");
  assert.ok(invoiceBuffer.length > 1000);
  assert.ok(invoiceText.includes("/Count 1"));
  assert.ok(invoiceText.includes(booking.bookingCode));
  assert.ok(invoiceText.includes(booking.fullName));
  assert.ok(invoiceText.includes(Buffer.from("850 km").toString("hex")));
  assert.ok(invoiceText.includes(Buffer.from("INR 40.00 / km").toString("hex")));
  assert.ok(invoiceText.includes(Buffer.from("INR 8,500.00").toString("hex")));
  assert.ok(!invoiceText.includes(Buffer.from("157302000000575").toString("hex")));
  const filename = "TJ-2026-ABC123_2026-11-28 10;17.pdf";
  assert.equal(invoiceFilename(invoice), filename);

  const backupWorkbook = new ExcelJS.Workbook();
  await backupWorkbook.xlsx.readFile(path.join(backupDir, "tour-bookings-backup.xlsx"));
  const backupSheet = backupWorkbook.getWorksheet("Invoices");
  assert.equal(backupSheet.rowCount, 2);
  assert.equal(backupSheet.getCell("A2").value, booking.bookingCode);
  assert.equal(backupSheet.getCell("L2").value, invoice.totalAmount);
  assert.equal(backupSheet.getCell("N2").value, invoice.totalAmount - invoice.advanceAmount);
  const distanceColumn = backupSheet.getRow(1).values.indexOf("Distance (KM)");
  assert.equal(backupSheet.getCell(2, distanceColumn).value, invoice.distanceKm);
  const rateColumn = backupSheet.getRow(1).values.indexOf("Rate per KM (INR)");
  assert.equal(backupSheet.getCell(2, rateColumn).value, invoice.ratePerKm);
  const tollColumn = backupSheet.getRow(1).values.indexOf("Toll charges (INR)");
  assert.equal(backupSheet.getCell(2, tollColumn).value, invoice.tollCharges);
  const fareColumn = backupSheet.getRow(1).values.indexOf("Distance fare (INR)");
  assert.equal(backupSheet.getCell(2, fareColumn).value, invoice.distanceFare);
  await fs.access(path.join(backupDir, filename));
});

test("adds road distance to an existing invoice ledger without that column", async (t) => {
  const backupDir = await fs.mkdtemp(path.join(os.tmpdir(), "taj-travel-legacy-test-"));
  t.after(() => fs.rm(backupDir, { recursive: true, force: true }));

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Invoices");
  sheet.addRow([
    "Booking reference",
    "Invoice date",
    "Customer",
    "Phone",
    "Email",
    "From",
    "Destination",
    "Departure",
    "Return",
    "Travelers",
    "Package",
    "Total (INR)",
    "Advance (INR)",
    "Balance (INR)",
    "Request notes",
  ]);
  sheet.addRow([
    booking.bookingCode,
    invoice.invoiceDate,
    booking.fullName,
    booking.phone,
    booking.email,
    booking.origin,
    booking.destination,
    booking.departureDate,
    booking.returnDate,
    booking.travelers,
    booking.packageType,
    invoice.totalAmount,
    invoice.advanceAmount,
    invoice.totalAmount - invoice.advanceAmount,
    booking.notes,
  ]);
  await workbook.xlsx.writeFile(path.join(backupDir, "tour-bookings-backup.xlsx"));

  await archiveInvoice(booking, invoice, backupDir);

  const updatedWorkbook = new ExcelJS.Workbook();
  await updatedWorkbook.xlsx.readFile(path.join(backupDir, "tour-bookings-backup.xlsx"));
  const updatedSheet = updatedWorkbook.getWorksheet("Invoices");
  const distanceColumn = updatedSheet.getRow(1).values.indexOf("Distance (KM)");
  assert.ok(distanceColumn > 0);
  assert.equal(updatedSheet.getCell(2, distanceColumn).value, invoice.distanceKm);
  const rateColumn = updatedSheet.getRow(1).values.indexOf("Rate per KM (INR)");
  assert.equal(updatedSheet.getCell(2, rateColumn).value, invoice.ratePerKm);
  const tollColumn = updatedSheet.getRow(1).values.indexOf("Toll charges (INR)");
  assert.equal(updatedSheet.getCell(2, tollColumn).value, invoice.tollCharges);
  assert.equal(updatedSheet.rowCount, 2);
});

test("archives an itemized GST invoice and updates its existing ledger row", async (t) => {
  const backupDir = await fs.mkdtemp(path.join(os.tmpdir(), "taj-travel-gst-test-"));
  t.after(() => fs.rm(backupDir, { recursive: true, force: true }));

  const businessBooking = {
    ...booking,
    customerType: "business",
    companyName: "Test Media Ltd.",
    customerGstin: "23AAACN0865D2ZX",
    customerAddress: "Bhopal, Madhya Pradesh",
    placeOfService: "Madhya Pradesh",
  };
  const editedInvoice = {
    ...invoice,
    generatedAt: "2026-11-28T05:47:00.000Z",
    distanceKm: 8,
    roundTrip: true,
    totalAmount: 26323.5,
    gstRate: 18,
    gstAmount: 4738.23,
    grandTotal: 31061.73,
    advanceAmount: 5000,
    carNumber: "KL 11 BB 8371",
    placeOfSupply: "Kerala",
    bankName: "Test Bank",
    bankAccountName: "Test Account",
    bankAccountNumber: "1234567890",
    bankBranch: "Test Branch",
    bankIfsc: "TEST0001234",
    upiId: "taj@example",
    transactionId: "TESTUTR123",
    lineItems: [
      { description: "Rent a cab service (SAC 9966)", quantity: 4, unit: "Day", rate: 4950, amount: 19800 },
      { description: "Extra KM running", quantity: 273, unit: "KM", rate: 19.5, amount: 5323.5 },
      { description: "Night charges", quantity: 4, unit: "Night", rate: 300, amount: 1200 },
    ],
  };
  await archiveInvoice(businessBooking, invoice, backupDir);
  const pdf = await archiveInvoice(businessBooking, editedInvoice, backupDir);
  const pdfText = pdf.toString("latin1");
  assert.ok(pdfText.includes("/Count 1"));
  assert.ok(pdfText.includes(Buffer.from("GST @ 18%").toString("hex")));
  assert.ok(pdfText.includes(Buffer.from("KL 11 BB 8371").toString("hex")));
  assert.ok(pdfText.includes(Buffer.from("Rent a cab").toString("hex")));
  assert.ok(pdfText.includes(Buffer.from("9966").toString("hex")));
  assert.ok(pdfText.includes(Buffer.from("taj@e").toString("hex")));
  assert.ok(pdfText.includes(Buffer.from("xample").toString("hex")));
  assert.ok(pdfText.includes(Buffer.from("TESTUTR123").toString("hex")));

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path.join(backupDir, "tour-bookings-backup.xlsx"));
  const sheet = workbook.getWorksheet("Invoices");
  assert.equal(sheet.rowCount, 2);
  assert.equal(sheet.getCell("L2").value, editedInvoice.grandTotal);
  assert.equal(sheet.getCell("N2").value, editedInvoice.grandTotal - editedInvoice.advanceAmount);
  const upiColumn = sheet.getRow(1).values.indexOf("UPI ID");
  assert.equal(sheet.getCell(2, upiColumn).value, editedInvoice.upiId);
  const transactionColumn = sheet.getRow(1).values.indexOf("Payment / UPI transaction ID");
  assert.equal(sheet.getCell(2, transactionColumn).value, editedInvoice.transactionId);
  const gstinColumn = sheet.getRow(1).values.indexOf("Customer GSTIN");
  assert.equal(sheet.getCell(2, gstinColumn).value, businessBooking.customerGstin);
  const companyColumn = sheet.getRow(1).values.indexOf("Company name");
  assert.equal(sheet.getCell(2, companyColumn).value, businessBooking.companyName);
});
