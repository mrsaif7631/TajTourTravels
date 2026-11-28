const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const ExcelJS = require("exceljs");

const BACKUP_FILENAME = "tour-bookings-backup.xlsx";
let backupWriteQueue = Promise.resolve();
let invoiceWriteQueue = Promise.resolve();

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
    { width: 8 }, { width: 42 }, { width: 12 }, { width: 12 },
    { width: 12 }, { width: 18 }, { width: 18 },
  ];
  sheet.mergeCells("A1:G1");
  sheet.getCell("A1").value = `BUDGET ID ${invoice.invoiceNo}`;
  sheet.getCell("A1").font = { bold: true, size: 9 };
  sheet.getCell("A1").border = { bottom: { style: "thin", color: { argb: "FF111111" } } };

  sheet.mergeCells("A2:G2");
  sheet.getCell("A2").value = "TAJ TOURS AND TRAVELS";
  sheet.getCell("A2").font = { bold: true, size: 18 };
  sheet.getCell("A2").alignment = { horizontal: "center" };
  sheet.getCell("A2").border = { bottom: { style: "thin", color: { argb: "FF111111" } } };

  sheet.mergeCells("A3:D3");
  sheet.getCell("A3").value = "Details of Service Provider";
  sheet.mergeCells("E3:G3");
  sheet.getCell("E3").value = "Document Type";
  sheet.getCell("E3").alignment = { horizontal: "center" };
  sheet.getCell("E3").font = { bold: true };

  sheet.mergeCells("A4:D4");
  sheet.getCell("A4").value = "Name: TAJ TOURS AND TRAVELS";
  sheet.mergeCells("E4:G4");
  sheet.getCell("E4").value = "TAX INVOICE";
  sheet.getCell("E4").alignment = { horizontal: "center" };
  sheet.getCell("E4").font = { bold: true, color: { argb: "FF19854F" } };

  sheet.mergeCells("A5:D5");
  sheet.getCell("A5").value = "Address: Lala Lajpat Rai Colony, Bhopal";
  sheet.mergeCells("E5:G5");
  sheet.getCell("E5").value = invoice.invoiceNo;

  sheet.mergeCells("A6:D6");
  sheet.getCell("A6").value = "State: Madhya Pradesh (23)";
  sheet.mergeCells("E6:G6");
  sheet.getCell("E6").value = `Invoice Date: ${invoice.invoiceDate}`;

  sheet.mergeCells("A7:D7");
  sheet.getCell("A7").value = "Details of Service Receiver";
  sheet.mergeCells("E7:G7");
  sheet.getCell("E7").value = "Place of Supply: Madhya Pradesh";

  sheet.mergeCells("A8:D8");
  sheet.getCell("A8").value = `Name: ${booking.fullName}`;
  sheet.mergeCells("E8:G8");
  sheet.getCell("E8").value = `Phone: ${booking.phone}`;
  sheet.mergeCells("A9:D9");
  sheet.getCell("A9").value = `Journey: ${booking.origin} to ${booking.destination}`;
  sheet.mergeCells("E9:G9");
  sheet.getCell("E9").value = `Dates: ${booking.departureDate}${booking.returnDate ? ` to ${booking.returnDate}` : ""}`;
  sheet.mergeCells("A10:D10");
  sheet.getCell("A10").value = `Package: ${booking.packageType}`;
  sheet.mergeCells("E10:G10");
  sheet.getCell("E10").value = `Travelers: ${booking.travelers}`;

  const header = sheet.addRow(["S.No.", "Description of Services - SAC", "KM/Hight-JHJ", "Rate", "Per", "Amount", "Amount"]);
  styleHeader(header);
  header.height = 30;
  sheet.addRow(["1.", `${booking.packageType} tour service: ${booking.origin} to ${booking.destination}`, "", "", "", money(invoice.totalAmount), money(invoice.totalAmount)]);
  sheet.addRow(["", "", "", "", "Sub Total", money(invoice.totalAmount), money(invoice.totalAmount)]);

  sheet.addRow([]);
  sheet.mergeCells(`A${sheet.rowCount}:D${sheet.rowCount}`);
  sheet.getCell(`A${sheet.rowCount}`).value = "GST payable by the Service Receiver under RCM";
  sheet.getCell(`E${sheet.rowCount}`).value = "Tax";
  sheet.getCell(`F${sheet.rowCount}`).value = "Rate";
  sheet.getCell(`G${sheet.rowCount}`).value = "Amount";
  const rcmTax = Number((invoice.totalAmount * 0.025).toFixed(2));
  sheet.addRow(["", "", "", "", "CGST", "2.5%", money(rcmTax)]);
  sheet.addRow(["", "", "", "", "SGST", "2.5%", money(rcmTax)]);
  sheet.addRow(["", "", "", "", "Balance Due", "", money(invoice.totalAmount - invoice.advanceAmount)]);
  sheet.addRow(["", "", "", "", "Advance Paid", "", money(invoice.advanceAmount)]);
  sheet.addRow(["", "", "", "", "Grand Total", "", money(invoice.totalAmount)]);

  sheet.mergeCells(`A${sheet.rowCount + 2}:G${sheet.rowCount + 2}`);
  const note = sheet.getCell(`A${sheet.rowCount + 2}`);
  note.value = "TAJ TOURS AND TRAVELS";
  note.font = { bold: true, size: 11, color: { argb: "FF19854F" } };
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
  const write = invoiceWriteQueue.then(
    () => writeAtomically(invoicePath, invoiceBuffer),
    () => writeAtomically(invoicePath, invoiceBuffer),
  );
  invoiceWriteQueue = write.then(() => undefined, () => undefined);
  await write;
  await appendBackupRow(booking, invoice, backupDir);
  return invoiceBuffer;
}

module.exports = { archiveInvoice, createInvoiceBuffer };
