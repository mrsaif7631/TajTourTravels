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

function invoiceFilename(invoice) {
  const generatedAt = new Date(invoice.generatedAt);
  if (!invoice.generatedAt || !Number.isFinite(generatedAt.valueOf())) {
    throw new Error("A valid invoice generation timestamp is required to name the PDF.");
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(generatedAt);
  const timestamp = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${invoice.invoiceNo}_${timestamp.year}-${timestamp.month}-${timestamp.day} ${timestamp.hour};${timestamp.minute}.pdf`;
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
      margins: { top: 28, bottom: 28, left: 34, right: 34 },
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
      const margin = 34;
      const width = pageWidth - margin * 2;
      const colors = {
        green: "#153C35",
        gold: "#C99A58",
        ink: "#23332D",
        muted: "#6F7D75",
        border: "#DCE5DF",
        pale: "#F4F7F4",
        greenPale: "#EAF2ED",
        white: "#FFFFFF",
      };
      const hasGst = invoice.gstRate !== undefined &&
        invoice.gstRate !== null &&
        Number.isFinite(Number(invoice.gstRate));
      const gstRate = hasGst ? Number(invoice.gstRate) : 5;
      const totalTax = hasGst
        ? Number(invoice.gstAmount ?? (invoice.totalAmount * gstRate / 100).toFixed(2))
        : Number((invoice.totalAmount * 0.05).toFixed(2));
      const eachTax = Number((totalTax / 2).toFixed(2));
      const totalWithGst = hasGst
        ? Number(invoice.grandTotal ?? (invoice.totalAmount + totalTax).toFixed(2))
        : invoice.totalAmount + totalTax;
      const balanceDue = (hasGst ? totalWithGst : invoice.totalAmount) - invoice.advanceAmount;
      const tripDates = `${displayDate(booking.departureDate)}${booking.returnDate ? ` to ${displayDate(booking.returnDate)}` : ""}`;
      const distanceKm = Number.isFinite(Number(invoice.distanceKm)) ? Number(invoice.distanceKm) : null;
      const ratePerKm = Number.isFinite(Number(invoice.ratePerKm)) ? Number(invoice.ratePerKm) : null;
      const tollCharges = Number.isFinite(Number(invoice.tollCharges)) ? Number(invoice.tollCharges) : 0;
      const distanceFare = Number.isFinite(Number(invoice.distanceFare))
        ? Number(invoice.distanceFare)
        : ratePerKm === null || distanceKm === null
          ? invoice.totalAmount - tollCharges
          : Number((distanceKm * ratePerKm).toFixed(2));
      const lineItems = Array.isArray(invoice.lineItems) && invoice.lineItems.length
        ? invoice.lineItems
        : [
          {
            description: ratePerKm === null ? "Travel service" : "Road travel service",
            detail: `${booking.origin} to ${booking.destination}  |  ${tripDates}`,
            quantity: distanceKm === null ? "—" : `${distanceKm.toLocaleString("en-IN", { maximumFractionDigits: 2 })} km`,
            rate: ratePerKm === null ? "As billed" : `${money(ratePerKm)} / km`,
            amount: distanceFare,
          },
          {
            description: "Toll charges",
            detail: "Road tolls for this journey",
            quantity: "—",
            rate: "—",
            amount: tollCharges,
          },
        ];

      function write(text, x, y, textWidth, options = {}) {
        const textOptions = {
          width: textWidth,
          align: options.align || "left",
          lineGap: 0,
          ellipsis: options.ellipsis === false ? false : "…",
        };
        if (options.height) textOptions.height = options.height;
        if (options.lineBreak !== undefined) textOptions.lineBreak = options.lineBreak;
        doc.font(options.bold ? "Helvetica-Bold" : "Helvetica")
          .fontSize(options.size || 8)
          .fillColor(options.color || colors.ink)
          .text(String(text), x, y, textOptions);
      }

      function panel(x, y, panelWidth, panelHeight, title) {
        doc.roundedRect(x, y, panelWidth, panelHeight, 4)
          .fillAndStroke(colors.white, colors.border);
        doc.roundedRect(x, y, panelWidth, 20, 4).fill(colors.green);
        doc.rect(x, y + 16, panelWidth, 4).fill(colors.green);
        write(title.toUpperCase(), x + 10, y + 6, panelWidth - 20, {
          bold: true,
          color: colors.white,
          size: 7,
          height: 9,
        });
      }

      function row(x, y, rowWidth, label, value, options = {}) {
        write(label, x + 10, y, rowWidth * 0.4, {
          color: colors.muted,
          size: options.size || 7.4,
          height: options.height || 11,
        });
        write(value, x + rowWidth * 0.41, y, rowWidth * 0.55 - 10, {
          bold: Boolean(options.bold),
          align: "right",
          size: options.size || 7.4,
          height: options.height || 11,
        });
        if (!options.noRule) {
          doc.moveTo(x + 10, y + (options.rowHeight || 17) - 3)
            .lineTo(x + rowWidth - 10, y + (options.rowHeight || 17) - 3)
            .lineWidth(0.35)
            .strokeColor(colors.border)
            .stroke();
        }
      }

      function drawLine(y) {
        doc.moveTo(margin, y).lineTo(pageWidth - margin, y)
          .lineWidth(0.7).strokeColor(colors.border).stroke();
      }

      function drawDataRows(x, y, panelWidth, rows, labelWidth, rowHeight = 17) {
        rows.forEach(([label, value], index) => {
          const rowY = y + index * rowHeight;
          write(label, x + 10, rowY, labelWidth, { color: colors.muted, size: 7.3, height: 10 });
          write(value, x + 12 + labelWidth, rowY, panelWidth - labelWidth - 24, {
            bold: label === "Name",
            size: 7.5,
            height: 10,
          });
          if (index < rows.length - 1) {
            doc.moveTo(x + 10, rowY + rowHeight - 3).lineTo(x + panelWidth - 10, rowY + rowHeight - 3)
              .lineWidth(0.35).strokeColor(colors.border).stroke();
          }
        });
      }

      doc.rect(0, 0, pageWidth, 7).fill(colors.green);
      doc.circle(margin + 16, 51, 15).fillAndStroke(colors.greenPale, colors.gold);
      write("T", margin + 11, 42, 10, { bold: true, color: colors.green, size: 17, height: 20 });
      write("TAJ TOURS AND TRAVELS", margin + 40, 35, 250, { bold: true, color: colors.green, size: 15, height: 18 });
      write("PERSONALISED INDIA JOURNEYS", margin + 40, 55, 250, { color: colors.muted, size: 7, height: 9 });
      write("TAX INVOICE", pageWidth - margin - 190, 33, 190, { bold: true, color: colors.green, size: 18, align: "right", height: 22 });
      write(`INVOICE ${invoice.invoiceNo}`, pageWidth - margin - 190, 59, 190, { bold: true, color: colors.ink, size: 8, align: "right", height: 11 });
      write("ORIGINAL FOR RECIPIENT", pageWidth - margin - 190, 72, 190, { color: colors.muted, size: 6.5, align: "right", height: 9 });
      drawLine(87);

      const gap = 12;
      const providerWidth = width * 0.58;
      const detailsWidth = width - providerWidth - gap;
      const detailsX = margin + providerWidth + gap;
      panel(margin, 98, providerWidth, 94, "Service provider");
      panel(detailsX, 98, detailsWidth, 94, "Invoice details");
      drawDataRows(margin, 125, providerWidth, [
        ["Name", "Taj Tours and Travels"],
        ["Address", "Shop 1, Plot 84, Lala Lajpat Rai Colony, Bagh Dilkusha, Bhopal"],
        ["GSTIN", "23ARKPM2258H1ZS"],
        ["State", "Madhya Pradesh  |  Code 23"],
      ], 48);
      drawDataRows(detailsX, 125, detailsWidth, [
        ["Invoice date", displayDate(invoice.invoiceDate)],
        ["Booking ref.", booking.bookingCode],
        ["Place of supply", invoice.placeOfSupply || booking.destination],
        ["Document type", hasGst ? "Tax invoice" : "Tax invoice  |  RCM"],
      ], 68);

      const partyY = 204;
      const partyGap = 12;
      const partyWidth = (width - partyGap) / 2;
      const journeyX = margin + partyWidth + partyGap;
      panel(margin, partyY, partyWidth, 101, "Bill to");
      panel(journeyX, partyY, partyWidth, 101, "Journey details");
      const hasBusinessBillingDetails = booking.isManualBill || booking.customerType === "business";
      const billToRows = hasBusinessBillingDetails
        ? [
          ["Name", booking.fullName],
          ["Company", booking.companyName || "—"],
          ["GSTIN", booking.customerGstin || "—"],
          ["Address", booking.customerAddress || "—"],
          ["Contact", [booking.phone, booking.email].filter(Boolean).join("  |  ") || "—"],
        ]
        : booking.customerAddress
          ? [
            ["Name", booking.fullName],
            ["Address", booking.customerAddress],
            ["Phone", booking.phone],
            ["Email", booking.email || "—"],
            ["Travelers", String(booking.travelers)],
          ]
        : [
          ["Name", booking.fullName],
          ["Phone", booking.phone],
          ["Email", booking.email || "—"],
          ["Travelers", String(booking.travelers)],
        ];
      drawDataRows(margin, partyY + 27, partyWidth, billToRows, 51, hasBusinessBillingDetails || booking.customerAddress ? 14 : 17);
      drawDataRows(journeyX, partyY + 27, partyWidth, [
        ["Route", `${booking.origin} to ${booking.destination}`],
        ["Travel dates", tripDates],
        ["Trip style", booking.packageType],
        ["Vehicle / distance", `${invoice.carNumber ? `${invoice.carNumber}  |  ` : ""}${distanceKm === null ? "—" : `${distanceKm.toLocaleString("en-IN", { maximumFractionDigits: 2 })} km${invoice.roundTrip ? " round trip" : ""}`}`],
      ], 70);

      write("SERVICE AND FARE BREAKDOWN", margin, 322, width, { bold: true, color: colors.green, size: 8, height: 11 });
      const tableY = 338;
      const tableColumns = [215, 77, 105, width - 397];
      const headings = ["DESCRIPTION", "QUANTITY", "RATE", "AMOUNT (INR)"];
      let columnX = margin;
      headings.forEach((heading, index) => {
        const columnWidth = tableColumns[index];
        doc.rect(columnX, tableY, columnWidth, 22).fill(colors.green);
        write(heading, columnX + 7, tableY + 7, columnWidth - 14, {
          bold: true,
          color: colors.white,
          size: 6.8,
          align: index === 0 ? "left" : "right",
          height: 9,
        });
        columnX += columnWidth;
      });

      function itemRow(y, height, description, detail, quantity, rate, amount, shaded = false) {
        doc.rect(margin, y, width, height)
          .fillAndStroke(shaded ? colors.pale : colors.white, colors.border);
        write(description, margin + 8, y + 5, tableColumns[0] - 16, {
          bold: true,
          size: 8,
          height: 10,
        });
        if (detail) {
          write(detail, margin + 8, y + 18, tableColumns[0] - 16, {
            color: colors.muted,
            size: 6.8,
            height: 9,
          });
        }
        let x = margin + tableColumns[0];
        [quantity, rate, money(amount)].forEach((value, index) => {
          write(value, x + 5, y + 8, tableColumns[index + 1] - 12, {
            align: "right",
            size: 7.5,
            height: 10,
          });
          x += tableColumns[index + 1];
        });
      }

      const rowHeight = lineItems.length > 4 ? 21 : 25;
      lineItems.slice(0, 5).forEach((item, index) => {
        const quantity = typeof item.quantity === "number"
          ? `${item.quantity.toLocaleString("en-IN", { maximumFractionDigits: 2 })}${item.unit ? ` ${item.unit}` : ""}`
          : item.quantity;
        const rate = typeof item.rate === "number"
          ? `${money(item.rate)}${item.unit ? ` / ${item.unit}` : ""}`
          : item.rate;
        const detail = item.detail || (String(item.description).toLowerCase().startsWith("rent a cab service")
          ? `${booking.origin} to ${booking.destination}  |  ${tripDates}${invoice.roundTrip ? "  |  Round trip" : ""}`
          : "");
        itemRow(
          tableY + 22 + index * rowHeight,
          rowHeight,
          item.description,
          detail,
          quantity,
          rate,
          Number(item.amount),
          index % 2 === 1,
        );
      });

      const subtotalY = tableY + 22 + Math.min(lineItems.length, 5) * rowHeight;
      doc.rect(margin, subtotalY, width, 23).fill(colors.greenPale);
      write("INVOICE SUBTOTAL", margin + 8, subtotalY + 7, width - tableColumns[3] - 16, {
        bold: true,
        color: colors.green,
        size: 7.5,
        height: 10,
      });
      write(money(invoice.totalAmount), margin + width - tableColumns[3] - 7, subtotalY + 7, tableColumns[3] - 14, {
        bold: true,
        color: colors.green,
        size: 8,
        align: "right",
        height: 10,
      });

      const summaryY = subtotalY + 31;
      const summaryLeftWidth = 222;
      const summaryRightX = margin + summaryLeftWidth + gap;
      const summaryRightWidth = width - summaryLeftWidth - gap;
      const summaryHeight = 132;
      panel(margin, summaryY, summaryLeftWidth, summaryHeight, "Tax treatment");
      doc.roundedRect(margin + 10, summaryY + 31, summaryLeftWidth - 20, 102, 3)
        .fill(colors.greenPale);
      write(hasGst ? `GST @ ${gstRate}%` : "REVERSE CHARGE MECHANISM", margin + 20, summaryY + 42, summaryLeftWidth - 40, {
        bold: true,
        color: colors.green,
        size: 8,
        height: 11,
      });
      write(hasGst
        ? "GST is calculated on the taxable value and shown separately below."
        : "GST is shown separately. The service receiver is responsible for payment of GST under RCM.", margin + 20, summaryY + 62, summaryLeftWidth - 40, {
        color: colors.ink,
        size: 8,
        height: 45,
      });
      write(hasGst
        ? `CGST ${(gstRate / 2).toLocaleString("en-IN")}%  +  SGST ${(gstRate / 2).toLocaleString("en-IN")}%`
        : "CGST 2.5%  +  SGST 2.5%", margin + 20, summaryY + 112, summaryLeftWidth - 40, {
        color: colors.muted,
        size: 7,
        height: 10,
      });

      panel(summaryRightX, summaryY, summaryRightWidth, summaryHeight, "Payment summary");
      const totals = hasGst
        ? [
          ["Taxable value", money(invoice.totalAmount)],
          [`CGST (${(gstRate / 2).toLocaleString("en-IN")}%)`, money(eachTax)],
          [`SGST (${(gstRate / 2).toLocaleString("en-IN")}%)`, money(totalTax - eachTax)],
          ["Total including GST", money(totalWithGst)],
          ["Advance received", money(invoice.advanceAmount)],
          ["Balance due", money(balanceDue)],
        ]
        : [
          ["CGST (2.5%)", money(eachTax)],
          ["SGST (2.5%)", money(eachTax)],
          ["Total GST under RCM", money(totalTax)],
          ["Invoice value incl. GST", money(totalWithGst)],
          ["Less: GST payable by receiver", `− ${money(totalTax)}`],
          ["Net payable to provider", money(invoice.totalAmount)],
          ["Advance received", money(invoice.advanceAmount)],
          ["Balance due", money(balanceDue)],
        ];
      const totalsRowHeight = hasGst ? 16.5 : 14;
      totals.forEach(([label, value], index) => {
        const y = summaryY + 25 + index * totalsRowHeight;
        if (index === totals.length - 1) {
          doc.rect(summaryRightX + 1, y - 2, summaryRightWidth - 2, totalsRowHeight)
            .fill(colors.greenPale);
        }
        write(label, summaryRightX + 10, y + 1, summaryRightWidth * 0.57, {
          bold: index === totals.length - 1 || (hasGst ? index === 3 : index === 2 || index === 5),
          color: index === totals.length - 1 ? colors.green : colors.ink,
          size: 7,
          height: 9,
        });
        write(value, summaryRightX + summaryRightWidth * 0.6, y + 1, summaryRightWidth * 0.36 - 10, {
          bold: index === totals.length - 1 || (hasGst ? index === 3 : index === 2 || index === 5),
          color: index === totals.length - 1 ? colors.green : colors.ink,
          align: "right",
          size: 7,
          height: 9,
        });
        if (index < totals.length - 1) {
          doc.moveTo(summaryRightX + 10, y + totalsRowHeight - 2)
            .lineTo(summaryRightX + summaryRightWidth - 10, y + totalsRowHeight - 2)
            .lineWidth(0.3)
            .strokeColor(colors.border)
            .stroke();
        }
      });

      const wordsY = summaryY + summaryHeight + 8;
      doc.roundedRect(margin, wordsY, width, 30, 3).fill(colors.pale);
      write("AMOUNT IN WORDS", margin + 10, wordsY + 5, 104, { bold: true, color: colors.muted, size: 6.5, height: 8 });
      write(amountInWords(hasGst ? totalWithGst : invoice.totalAmount), margin + 118, wordsY + 5, width - 130, {
        bold: true,
        size: 7.2,
        height: 18,
      });

      const footerY = wordsY + 39;
      const paymentDetails = [
        ["Bank", invoice.bankName],
        ["Account name", invoice.bankAccountName],
        ["Account number", invoice.bankAccountNumber],
        ["Branch", invoice.bankBranch],
        ["IFSC", invoice.bankIfsc],
        ["UPI ID", invoice.upiId],
        ["Payment / UPI transaction ID", invoice.transactionId],
      ].filter(([, value]) => typeof value === "string" && value.trim());
      const footerHeight = paymentDetails.length ? 120 : 99;
      const footerLeftWidth = paymentDetails.length ? width * 0.52 : width;
      panel(margin, footerY, footerLeftWidth, footerHeight, "Declaration");
      write("We declare that the details above describe the services provided for this booking and that the invoice particulars are correct.", margin + 11, footerY + 30, footerLeftWidth - 22, {
        color: colors.ink,
        size: 7.4,
        height: 38,
      });
      write("PAN  ARKPM2258H", margin + 11, footerY + 75, footerLeftWidth - 22, {
        bold: true,
        color: colors.muted,
        size: 7,
        height: 9,
      });
      write("For Taj Tours and Travels  |  Authorized signatory", margin + 11, footerY + footerHeight - 18, footerLeftWidth - 22, {
        bold: true,
        color: colors.green,
        size: 7.1,
        align: "right",
        height: 10,
      });

      if (paymentDetails.length) {
        const footerRightX = margin + footerLeftWidth + gap;
        const footerRightWidth = width - footerLeftWidth - gap;
        panel(footerRightX, footerY, footerRightWidth, footerHeight, "Payment details");
        paymentDetails.forEach(([label, value], index) => {
          const y = footerY + 25 + index * 12.5;
          write(label, footerRightX + 9, y, 76, { color: colors.muted, size: 6.2, height: 8 });
          write(value, footerRightX + 87, y, footerRightWidth - 96, {
            color: colors.ink,
            size: 6.6,
            height: 8,
          });
        });
      }

      const closingY = footerY + footerHeight + 6;
      drawLine(closingY);
      write("Thank you for travelling with Taj Tours and Travels.", margin, closingY + 9, width, {
        color: colors.muted,
        size: 7,
        align: "center",
        height: 9,
      });
      write("Road distance calculated using OpenStreetMap data. © OpenStreetMap contributors.", margin, closingY + 22, width, {
        color: colors.muted,
        size: 5.8,
        align: "center",
        height: 8,
      });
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
      { header: "Distance fare (INR)", key: "distanceFare", width: 20 },
      { header: "Rate per KM (INR)", key: "ratePerKm", width: 18 },
      { header: "Toll charges (INR)", key: "tollCharges", width: 18 },
      { header: "GST rate (%)", key: "gstRate", width: 14 },
      { header: "GST amount (INR)", key: "gstAmount", width: 18 },
      { header: "Grand total (INR)", key: "grandTotal", width: 18 },
      { header: "Round trip", key: "roundTrip", width: 12 },
      { header: "Vehicle number", key: "carNumber", width: 18 },
      { header: "Place of supply", key: "placeOfSupply", width: 24 },
      { header: "Bill items", key: "lineItems", width: 60 },
      { header: "Bank name", key: "bankName", width: 24 },
      { header: "Account holder", key: "bankAccountName", width: 24 },
      { header: "Account number", key: "bankAccountNumber", width: 24 },
      { header: "Bank branch", key: "bankBranch", width: 24 },
      { header: "Bank IFSC", key: "bankIfsc", width: 18 },
      { header: "UPI ID", key: "upiId", width: 24 },
      { header: "Payment / UPI transaction ID", key: "transactionId", width: 30 },
    ];
    styleHeader(sheet.getRow(1));
  }

  const sheet = workbook.getWorksheet("Invoices");
  if (!sheet) {
    throw new Error(`The backup workbook is missing its Invoices sheet: ${backupPath}`);
  }
  const pricingColumns = [
    ["Distance (KM)", "distanceKm", 16],
    ["Distance fare (INR)", "distanceFare", 20],
    ["Rate per KM (INR)", "ratePerKm", 18],
    ["Toll charges (INR)", "tollCharges", 18],
    ["GST rate (%)", "gstRate", 14],
    ["GST amount (INR)", "gstAmount", 18],
    ["Grand total (INR)", "grandTotal", 18],
    ["Round trip", "roundTrip", 12],
    ["Vehicle number", "carNumber", 18],
    ["Place of supply", "placeOfSupply", 24],
    ["Bill items", "lineItems", 60],
    ["Bank name", "bankName", 24],
    ["Account holder", "bankAccountName", 24],
    ["Account number", "bankAccountNumber", 24],
    ["Bank branch", "bankBranch", 24],
    ["Bank IFSC", "bankIfsc", 18],
    ["UPI ID", "upiId", 24],
    ["Payment / UPI transaction ID", "transactionId", 30],
  ];
  const pricingColumnIndexes = {};
  let addedPricingHeaders = false;
  for (const [header, key, columnWidth] of pricingColumns) {
    let columnIndex = sheet.getRow(1).values.indexOf(header);
    if (columnIndex < 1) {
      columnIndex = sheet.columnCount + 1;
      sheet.getCell(1, columnIndex).value = header;
      sheet.getColumn(columnIndex).width = columnWidth;
      addedPricingHeaders = true;
    }
    pricingColumnIndexes[key] = columnIndex;
  }
  const customerColumns = [
    ["Customer type", "customerType", 18],
    ["Company name", "companyName", 30],
    ["Customer GSTIN", "customerGstin", 20],
    ["Customer billing address", "customerAddress", 60],
    ["Customer place of service", "placeOfService", 24],
  ];
  const customerColumnIndexes = {};
  let addedCustomerHeaders = false;
  for (const [header, key, columnWidth] of customerColumns) {
    let columnIndex = sheet.getRow(1).values.indexOf(header);
    if (columnIndex < 1) {
      columnIndex = sheet.columnCount + 1;
      sheet.getCell(1, columnIndex).value = header;
      sheet.getColumn(columnIndex).width = columnWidth;
      addedCustomerHeaders = true;
    }
    customerColumnIndexes[key] = columnIndex;
  }
  if (addedPricingHeaders || addedCustomerHeaders) styleHeader(sheet.getRow(1));
  const archivedRowIndex = sheet.getColumn(1).values.findIndex(
    (value, index) => index > 1 && value === booking.bookingCode,
  );
  let row;
  if (archivedRowIndex < 0) {
    row = sheet.addRow([]);
  } else {
    row = sheet.getRow(archivedRowIndex);
  }
  const headerIndexes = new Map();
  sheet.getRow(1).eachCell((cell, columnIndex) => {
    if (cell.value) headerIndexes.set(cell.value, columnIndex);
  });
  const updates = {
    "Booking reference": booking.bookingCode,
    "Invoice date": invoice.invoiceDate,
    Customer: booking.fullName,
    Phone: booking.phone,
    Email: booking.email || "",
    From: booking.origin,
    Destination: booking.destination,
    Departure: booking.departureDate,
    Return: booking.returnDate || "",
    Travelers: booking.travelers,
    Package: booking.packageType,
    "Total (INR)": invoice.grandTotal ?? invoice.totalAmount,
    "Advance (INR)": invoice.advanceAmount,
    "Balance (INR)": (invoice.grandTotal ?? invoice.totalAmount) - invoice.advanceAmount,
    "Request notes": booking.notes || "",
  };
  for (const [header, value] of Object.entries(updates)) {
    const columnIndex = headerIndexes.get(header);
    if (columnIndex) row.getCell(columnIndex).value = value;
  }
  for (const [key, columnIndex] of Object.entries(pricingColumnIndexes)) {
    const value = key === "lineItems"
      ? JSON.stringify(invoice.lineItems || [])
      : invoice[key];
    row.getCell(columnIndex).value = value;
  }
  for (const [key, columnIndex] of Object.entries(customerColumnIndexes)) {
    row.getCell(columnIndex).value = booking[key] || "";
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
  const invoicePath = path.join(backupDir, invoiceFilename(invoice));
  const write = invoiceWriteQueue.then(
    () => writeAtomically(invoicePath, invoiceBuffer),
    () => writeAtomically(invoicePath, invoiceBuffer),
  );
  invoiceWriteQueue = write.then(() => undefined, () => undefined);
  await write;
  await appendBackupRow(booking, invoice, backupDir);
  return invoiceBuffer;
}

module.exports = { archiveInvoice, createInvoiceBuffer, invoiceFilename };
