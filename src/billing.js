const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const ExcelJS = require("exceljs");

const BACKUP_FILENAME = "tour-bookings-backup.xlsx";
let backupWriteQueue = Promise.resolve();

function money(value) {
  return `₹${Number(value).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function styleHeader(row) {
  row.height = 26;
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF153C35" } };
    cell.alignment = { vertical: "middle" };
  });
}

async function createInvoiceBuffer(booking, invoice) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Taj Tour Travels";
  workbook.created = new Date();
  const sheet = workbook.addWorksheet("Travel Invoice", {
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true },
  });

  sheet.columns = [
    { width: 23 },
    { width: 27 },
    { width: 20 },
    { width: 22 },
  ];
  sheet.mergeCells("A1:D1");
  sheet.getCell("A1").value = "TAJ TOUR & TRAVELS";
  sheet.getCell("A1").font = { bold: true, size: 20, color: { argb: "FF153C35" } };
  sheet.getCell("A1").alignment = { horizontal: "center" };
  sheet.mergeCells("A2:D2");
  sheet.getCell("A2").value = "TRAVEL BOOKING INVOICE";
  sheet.getCell("A2").font = { bold: true, size: 12, color: { argb: "FFB07D36" } };
  sheet.getCell("A2").alignment = { horizontal: "center" };
  sheet.addRow([]);
  sheet.addRow(["Invoice number", invoice.invoiceNo, "Invoice date", invoice.invoiceDate]);
  sheet.addRow(["Customer", booking.fullName, "Phone", booking.phone]);
  sheet.addRow(["Email", booking.email || "—", "Travelers", booking.travelers]);
  sheet.addRow(["From", booking.origin, "Destination", booking.destination]);
  sheet.addRow(["Departure", booking.departureDate, "Return", booking.returnDate || "—"]);
  sheet.addRow(["Package", booking.packageType, "Booking reference", booking.bookingCode]);
  sheet.addRow([]);
  const header = sheet.addRow(["Description", "Travel dates", "Travelers", "Amount"]);
  styleHeader(header);
  sheet.addRow([
    `${booking.packageType} tour: ${booking.origin} to ${booking.destination}`,
    booking.returnDate
      ? `${booking.departureDate} to ${booking.returnDate}`
      : booking.departureDate,
    booking.travelers,
    money(invoice.totalAmount),
  ]);
  sheet.addRow(["", "", "Total", money(invoice.totalAmount)]);
  sheet.addRow(["", "", "Advance paid", money(invoice.advanceAmount)]);
  sheet.addRow(["", "", "Balance due", money(invoice.totalAmount - invoice.advanceAmount)]);
  sheet.addRow([]);
  sheet.mergeCells(`A${sheet.rowCount + 1}:D${sheet.rowCount + 1}`);
  const note = sheet.getCell(`A${sheet.rowCount}`);
  note.value = "Thank you for choosing Taj Tour & Travels.";
  note.font = { italic: true, color: { argb: "FF53645F" } };
  note.alignment = { horizontal: "center" };
  sheet.eachRow((row) => {
    row.eachCell((cell) => {
      cell.border = {
        bottom: { style: "hair", color: { argb: "FFE1E7E4" } },
      };
      cell.alignment = { ...cell.alignment, vertical: "middle", wrapText: true };
    });
  });

  return workbook.xlsx.writeBuffer();
}

async function writeAtomically(filePath, contents) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(tempPath, contents, { flag: "wx" });
    await fs.rename(tempPath, filePath);
  } catch (error) {
    try {
      await fs.unlink(tempPath);
    } catch (cleanupError) {
      if (cleanupError.code !== "ENOENT") {
        error.cleanupError = cleanupError;
      }
    }
    throw error;
  }
}

async function appendBackupRowUnlocked(booking, invoice, backupDir) {
  const backupPath = path.join(backupDir, BACKUP_FILENAME);
  const workbook = new ExcelJS.Workbook();

  let backupExists = true;
  try {
    await fs.access(backupPath);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    backupExists = false;
  }
  if (backupExists) {
    await workbook.xlsx.readFile(backupPath);
  } else {
    const sheet = workbook.addWorksheet("Invoices");
    sheet.columns = [
      { header: "Booking reference", key: "bookingCode", width: 22 },
      { header: "Invoice date", key: "invoiceDate", width: 16 },
      { header: "Customer", key: "fullName", width: 26 },
      { header: "Phone", key: "phone", width: 18 },
      { header: "Email", key: "email", width: 30 },
      { header: "From", key: "origin", width: 20 },
      { header: "Destination", key: "destination", width: 24 },
      { header: "Departure", key: "departureDate", width: 16 },
      { header: "Return", key: "returnDate", width: 16 },
      { header: "Travelers", key: "travelers", width: 12 },
      { header: "Package", key: "packageType", width: 22 },
      { header: "Total (INR)", key: "totalAmount", width: 16 },
      { header: "Advance (INR)", key: "advanceAmount", width: 16 },
      { header: "Balance (INR)", key: "balanceDue", width: 16 },
      { header: "Request notes", key: "notes", width: 40 },
    ];
    styleHeader(sheet.getRow(1));
  }

  const sheet = workbook.getWorksheet("Invoices");
  if (!sheet) {
    throw new Error(`The backup workbook is missing its Invoices sheet: ${backupPath}`);
  }
  const alreadyArchived = sheet.getColumn(1).values
    .slice(2)
    .some((value) => value === booking.bookingCode);
  if (!alreadyArchived) {
    sheet.addRow({
      bookingCode: booking.bookingCode,
      invoiceDate: invoice.invoiceDate,
      fullName: booking.fullName,
      phone: booking.phone,
      email: booking.email || "",
      origin: booking.origin,
      destination: booking.destination,
      departureDate: booking.departureDate,
      returnDate: booking.returnDate || "",
      travelers: booking.travelers,
      packageType: booking.packageType,
      totalAmount: invoice.totalAmount,
      advanceAmount: invoice.advanceAmount,
      balanceDue: invoice.totalAmount - invoice.advanceAmount,
      notes: booking.notes || "",
    });
  }
  await writeAtomically(backupPath, await workbook.xlsx.writeBuffer());
}

function appendBackupRow(booking, invoice, backupDir) {
  const write = backupWriteQueue.then(
    () => appendBackupRowUnlocked(booking, invoice, backupDir),
    () => appendBackupRowUnlocked(booking, invoice, backupDir),
  );
  backupWriteQueue = write.then(() => undefined, () => undefined);
  return write;
}

async function archiveInvoice(booking, invoice, backupDir) {
  const invoiceBuffer = await createInvoiceBuffer(booking, invoice);
  const invoicePath = path.join(backupDir, `${invoice.invoiceNo}.xlsx`);
  await writeAtomically(invoicePath, invoiceBuffer);
  await appendBackupRow(booking, invoice, backupDir);
  return invoiceBuffer;
}

module.exports = { archiveInvoice };
