const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const ExcelJS = require("exceljs");
const PDFDocument = require("pdfkit");

const BACKUP_FILENAME = "tour-bookings-backup.xlsx";
let backupWriteQueue = Promise.resolve();
let invoiceWriteQueue = Promise.resolve();

function money(value) {
  return `INR ${Number(value).toLocaleString("en-IN", {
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

function displayDate(value) {
  const parts = value.split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : value;
}

function amountInWords(amount) {
  const ones = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  function underThousand(value) {
    const words = [];
    if (value >= 100) {
      words.push(`${ones[Math.floor(value / 100)]} Hundred`);
      value %= 100;
    }
    if (value >= 20) {
      words.push(tens[Math.floor(value / 10)]);
      value %= 10;
    }
    if (value > 0) words.push(ones[value]);
    return words.join(" ");
  }

  let rupees = Math.floor(amount);
  const paise = Math.round((amount - rupees) * 100);
  const sections = [
    [10000000, "Crore"],
    [100000, "Lakh"],
    [1000, "Thousand"],
    [1, ""],
  ];
  const words = [];
  for (const [divisor, label] of sections) {
    const count = Math.floor(rupees / divisor);
    if (count) {
      words.push(`${underThousand(count)}${label ? ` ${label}` : ""}`);
      rupees %= divisor;
    }
  }
  return `Indian Rupees ${words.join(" ") || "Zero"}${paise ? ` and ${underThousand(paise)} Paise` : ""} Only`;
}

function createInvoiceBuffer(booking, invoice) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: 24, bottom: 24, left: 34, right: 34 },
      compress: false,
      info: {
        Title: `Tax Invoice ${invoice.invoiceNo}`,
        Author: "Taj Tours and Travels",
        Subject: `Approved travel invoice for ${booking.fullName}`,
      },
    });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    try {
      const pageWidth = doc.page.width;
      const pageHeight = doc.page.height;
      const margin = 34;
      const width = pageWidth - margin * 2;
      const green = "#153C35";
      const ink = "#1D2925";
      const muted = "#555B58";
      const border = "#343434";
      const rose = "#F1E3E8";
      const headFill = "#E8E9EF";
      const rcmTax = Number((invoice.totalAmount * 0.025).toFixed(2));
      const totalTax = Number((invoice.totalAmount * 0.05).toFixed(2));
      const totalWithGst = invoice.totalAmount + totalTax;
      const balanceDue = invoice.totalAmount - invoice.advanceAmount;
      const tripDates = `${displayDate(booking.departureDate)}${booking.returnDate ? ` to ${displayDate(booking.returnDate)}` : ""}`;

      function cell(text, x, y, w, h, options = {}) {
        doc.rect(x, y, w, h).fillAndStroke(options.fill || "#FFFFFF", options.stroke || border);
        if (text === "") return;
        const paddingX = options.paddingX === undefined ? 3 : options.paddingX;
        doc.font(options.bold ? "Helvetica-Bold" : "Helvetica")
          .fontSize(options.size || 7.2)
          .fillColor(options.color || ink)
          .text(String(text), x + paddingX, y + 1, {
            width: w - paddingX * 2,
            height: h - 2,
            align: options.align || "left",
            valign: options.valign || "center",
            lineGap: 0,
          });
      }

      function band(text, x, y, w, h, options = {}) {
        cell(text, x, y, w, h, {
          fill: options.fill || rose,
          bold: true,
          align: options.align || "center",
          size: options.size || 7.2,
        });
      }

      const leftWidth = width * 0.59;
      const rightWidth = width - leftWidth;

      function detailGridRow(labelText, value, x, y, totalWidth, rowHeight, fill) {
        const labelWidth = 53;
        cell(labelText, x, y, labelWidth, rowHeight, { fill, bold: true, size: 6.4 });
        cell(value, x + labelWidth, y, totalWidth - labelWidth, rowHeight, { fill, size: 6.4 });
      }

      const distanceKm = Number.isFinite(Number(invoice.distanceKm))
        ? Number(invoice.distanceKm).toLocaleString("en-IN", { maximumFractionDigits: 2 })
        : "—";

      doc.rect(0, 0, pageWidth, 6).fill(green);
      doc.rect(margin, 8, width, pageHeight - 16).lineWidth(1.2).strokeColor(green).stroke();
      doc.font("Helvetica-Bold").fontSize(7.5).fillColor(ink)
        .text(`BUDGET ID: ${booking.bookingCode}`, margin + 3, 16, { width: leftWidth });
      doc.font("Helvetica").fontSize(6.6).fillColor(muted)
        .text("TAX INVOICE  |  REGULAR: NO  |  RCM INVOICE: YES", margin + leftWidth, 16, { width: rightWidth - 3, align: "right" });
      band("TAJ TOURS AND TRAVELS", margin, 30, width, 25, { size: 12 });

      band("DETAILS OF SERVICE PROVIDER", margin, 55, leftWidth, 16, { size: 6.8 });
      band("DOCUMENT DETAILS", margin + leftWidth, 55, rightWidth, 16, { size: 6.8 });
      const providerRows = [
        ["Name", "TAJ TOURS AND TRAVELS"],
        ["Address", "Shop No. 1, Plot No. 84, Lala Lajpat Rai Colony, Bhopal"],
        ["GSTIN", "23ARKPM2258H1ZS"],
        ["State", "Madhya Pradesh  |  Code: 23"],
      ];
      providerRows.forEach(([key, value], index) => {
        detailGridRow(key, value, margin, 71 + index * 18, leftWidth, 18, index % 2 ? "#F7F7F7" : "#FFFFFF");
      });

      const docX = margin + leftWidth;
      const docRows = [
        ["Invoice Date", displayDate(invoice.invoiceDate)],
        ["Document No.", invoice.invoiceNo],
        ["Vehicle No.", "—"],
        ["Trip Dates", tripDates],
      ];
      docRows.forEach(([key, value], index) => {
        detailGridRow(key, value, docX, 71 + index * 18, rightWidth, 18, index % 2 ? "#F7F7F7" : "#FFFFFF");
      });

      band("DETAILS OF SERVICE RECEIVER", margin, 143, width, 16, { size: 6.8 });
      const receiverLeftWidth = width * 0.53;
      const receiverRightX = margin + receiverLeftWidth;
      const receiverRightWidth = width - receiverLeftWidth;
      const receiverRows = [
        ["Name", booking.fullName, "Place of Supply", booking.destination],
        ["Phone", booking.phone, "Journey From", booking.origin],
        ["Email", booking.email || "—", "Journey To", booking.destination],
        ["Package", booking.packageType, "Travelers", String(booking.travelers)],
      ];
      receiverRows.forEach(([leftLabel, leftValue, rightLabel, rightValue], index) => {
        const y = 159 + index * 18;
        const fill = index % 2 ? "#F7F7F7" : "#FFFFFF";
        detailGridRow(leftLabel, leftValue, margin, y, receiverLeftWidth, 18, fill);
        detailGridRow(rightLabel, rightValue, receiverRightX, y, receiverRightWidth, 18, fill);
      });

      const tableY = 231;
      const tableColumns = [25, 196, 62, 53, 47, 72, width - 455];
      const tableHeadings = ["Sr.", "Description of Services - SAC", "Road KM", "Rate", "Per", "Amount", "Amount"];
      let columnX = margin;
      tableHeadings.forEach((heading, index) => {
        cell(heading, columnX, tableY, tableColumns[index], 20, { fill: headFill, bold: true, align: "center", size: 6.1 });
        columnX += tableColumns[index];
      });

      const itemY = tableY + 20;
      const itemHeight = 39;
      const itemValues = [
        "1",
        `Rental Cab Service - SAC 9966 (${booking.packageType})\n${booking.origin} to ${booking.destination}  |  ${tripDates}`,
        distanceKm,
        "—",
        "Trip",
        money(invoice.totalAmount),
        money(invoice.totalAmount),
      ];
      columnX = margin;
      itemValues.forEach((value, index) => {
        cell(value, columnX, itemY, tableColumns[index], itemHeight, {
          fill: "#FFFFFF",
          bold: index === 5 || index === 6,
          align: index === 1 ? "left" : "center",
          size: index === 1 ? 6.5 : 6.2,
          paddingX: index === 1 ? 5 : 3,
        });
        columnX += tableColumns[index];
      });

      const subtotalY = itemY + itemHeight;
      const amountColumnsWidth = tableColumns[5] + tableColumns[6];
      cell("Sub Total", margin, subtotalY, width - amountColumnsWidth, 17, { fill: "#F7F7F7", bold: true, align: "right", size: 6.8 });
      cell(money(invoice.totalAmount), margin + width - amountColumnsWidth, subtotalY, tableColumns[5], 17, { fill: "#F7F7F7", bold: true, align: "right", size: 6.2 });
      cell(money(invoice.totalAmount), margin + width - tableColumns[6], subtotalY, tableColumns[6], 17, { fill: "#F7F7F7", bold: true, align: "right", size: 6.2 });

      const taxY = subtotalY + 17;
      const taxLeftWidth = width * 0.4;
      band("GST PAYABLE BY THE SERVICE RECEIVER UNDER RCM", margin, taxY, taxLeftWidth, 16, { size: 6.3 });
      cell("Reverse Charge Mechanism\n\nGST is shown separately and is payable by the service receiver.", margin, taxY + 16, taxLeftWidth, 112.5, { size: 7, valign: "top", paddingX: 7 });

      const taxX = margin + taxLeftWidth;
      const taxWidth = width - taxLeftWidth;
      const taxColumns = [taxWidth * 0.43, taxWidth * 0.16, taxWidth * 0.41];
      const taxHeadings = ["GST", "Rate", "GST Amount"];
      let taxColumnX = taxX;
      taxHeadings.forEach((heading, index) => {
        cell(heading, taxColumnX, taxY, taxColumns[index], 16, { fill: headFill, bold: true, align: "center", size: 6.5 });
        taxColumnX += taxColumns[index];
      });
      const taxRows = [
        ["CGST Tax", "2.5%", money(rcmTax)],
        ["SGST Tax", "2.5%", money(rcmTax)],
        ["IGST Tax", "0%", money(0)],
        ["Total Tax", "5%", money(totalTax)],
        ["Total with GST Amount", "", money(totalWithGst)],
        ["Less: GST Payable under RCM", "", money(totalTax)],
        ["Net receivable (without GST)", "", money(invoice.totalAmount)],
        ["Total", "", money(invoice.totalAmount)],
        ["Advance Paid", "", money(invoice.advanceAmount)],
        ["Balance Due", "", money(balanceDue)],
      ];
      const taxRowHeight = 11.25;
      taxRows.forEach((row, rowIndex) => {
        let x = taxX;
        row.forEach((value, index) => {
          cell(value, x, taxY + 16 + rowIndex * taxRowHeight, taxColumns[index], taxRowHeight, {
            fill: rowIndex === taxRows.length - 1 ? "#E5EFEA" : "#FFFFFF",
            bold: rowIndex === 3 || rowIndex === 6 || rowIndex === 7 || rowIndex === taxRows.length - 1,
            align: index === 0 ? "left" : "right",
            size: 6.2,
          });
          x += taxColumns[index];
        });
      });

      const expensesY = taxY + 128.5;
      band("DETAILS OF SUPPLIES / EXPENSES CLAIMED FOR REIMBURSEMENT", margin, expensesY, width, 15, { size: 6.5 });
      const expenseColumns = [32, 69, 342, width - 443];
      const expenseHeadings = ["No.", "Date", "Details", "Amount"];
      columnX = margin;
      expenseHeadings.forEach((heading, index) => {
        cell(heading, columnX, expensesY + 15, expenseColumns[index], 15, { fill: headFill, bold: true, align: "center", size: 6.2 });
        columnX += expenseColumns[index];
      });
      ["Parking", "Toll Charges", "Other Expenses"].forEach((item, index) => {
        const y = expensesY + 30 + index * 13;
        const values = [String(index + 1), "—", item, money(0)];
        let x = margin;
        values.forEach((value, colIndex) => {
          cell(value, x, y, expenseColumns[colIndex], 13, { size: 6.2, align: colIndex === 2 ? "left" : "center" });
          x += expenseColumns[colIndex];
        });
      });
      const expensesTotalY = expensesY + 69;
      cell("Out of Pocket Expenses not charged above", margin, expensesTotalY, width - expenseColumns[3], 15, { fill: "#F7F7F7", bold: true, align: "right", size: 6.2 });
      cell(money(0), margin + width - expenseColumns[3], expensesTotalY, expenseColumns[3], 15, { fill: "#F7F7F7", align: "right", size: 6.2 });

      const wordsY = expensesTotalY + 15;
      cell(`Amount Chargeable (in words): ${amountInWords(invoice.totalAmount)}`, margin, wordsY, width, 21, { fill: "#F7F7F7", bold: true, size: 6.3, paddingX: 6 });

      cell("Road distance calculated using OpenStreetMap data. © OpenStreetMap contributors.", margin, wordsY + 21, width, 10, { size: 5.5, color: muted });
      const footerY = wordsY + 31;
      const footerLeftWidth = width * 0.58;
      band("DECLARATION", margin, footerY, footerLeftWidth, 16, { size: 6.5 });
      band("BANK DETAILS", margin + footerLeftWidth, footerY, width - footerLeftWidth, 16, { size: 6.5 });
      cell("PAN: ARKPM2258H\n\nWe declare that the details above describe the services provided for this booking and that the invoice particulars are correct.", margin, footerY + 16, footerLeftWidth, 70, { size: 6.6, valign: "top", paddingX: 7 });
      const bankX = margin + footerLeftWidth;
      const bankWidth = width - footerLeftWidth;
      [
        ["Bank Name", "Contact travel team"],
        ["Account No.", "Available on request"],
        ["Branch / IFSC", "Available on request"],
      ].forEach(([key, value], index) => {
        const y = footerY + 16 + index * 18;
        cell(key, bankX, y, 74, 18, { fill: index % 2 ? "#F7F7F7" : "#FFFFFF", bold: true, size: 6.2 });
        cell(value, bankX + 74, y, bankWidth - 74, 18, { fill: index % 2 ? "#F7F7F7" : "#FFFFFF", size: 6.2 });
      });
      const signatureY = footerY + 86;
      band("SUBJECT TO BHOPAL JURISDICTION", margin, signatureY, footerLeftWidth, 18, { size: 6.2 });
      cell("For TAJ TOURS AND TRAVELS", bankX, signatureY, bankWidth, 34, { bold: true, align: "center", size: 7 });
      cell("Authorized Signatory", bankX, signatureY + 34, bankWidth, 18, { align: "center", size: 6.3 });
      doc.end();
    } catch (error) {
      reject(error);
    }
  });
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
      { header: "Distance (KM)", key: "distanceKm", width: 16 },
    ];
    styleHeader(sheet.getRow(1));
  }

  const sheet = workbook.getWorksheet("Invoices");
  if (!sheet) {
    throw new Error(`The backup workbook is missing its Invoices sheet: ${backupPath}`);
  }
  let distanceColumnIndex = sheet.getRow(1).values.indexOf("Distance (KM)");
  if (distanceColumnIndex < 1) {
    distanceColumnIndex = sheet.columnCount + 1;
    sheet.getCell(1, distanceColumnIndex).value = "Distance (KM)";
    sheet.getColumn(distanceColumnIndex).width = 16;
    styleHeader(sheet.getRow(1));
  }
  const archivedRowIndex = sheet.getColumn(1).values.findIndex(
    (value, index) => index > 1 && value === booking.bookingCode,
  );
  let row;
  if (archivedRowIndex < 0) {
    row = sheet.addRow({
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
  } else {
    row = sheet.getRow(archivedRowIndex);
  }
  row.getCell(distanceColumnIndex).value = invoice.distanceKm;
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
  const invoicePath = path.join(backupDir, `${invoice.invoiceNo}.pdf`);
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
