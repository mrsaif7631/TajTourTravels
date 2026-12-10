require("dotenv").config();

const crypto = require("node:crypto");
const path = require("node:path");
const express = require("express");
const mongoose = require("mongoose");
const { archiveInvoice, invoiceFilename } = require("./billing");
const { calculateRoadDistance } = require("./distance");
const { calculateInvoicePricing } = require("./invoice-pricing");
const { validateManualBill } = require("./manual-billing");
const { INVOICE_RETENTION_MS, invoiceExpiresAt, isInvoiceExpired } = require("./invoice-retention");

const app = express();
const port = Number(process.env.PORT) || 3000;
const backupDir = path.resolve(process.env.BACKUP_DIR || "./data/backups");
const publicDir = path.join(__dirname, "..", "public");

const invoiceSchema = new mongoose.Schema(
  {
    invoiceNo: { type: String, required: true },
    invoiceDate: { type: String, required: true },
    totalAmount: { type: Number, required: true },
    advanceAmount: { type: Number, required: true },
    generatedAt: { type: Date },
    expiresAt: { type: Date },
    distanceKm: { type: Number, required: true, min: 0, max: 20000 },
    distanceFare: { type: Number, min: 0 },
    ratePerKm: { type: Number, min: 0 },
    tollCharges: { type: Number, min: 0 },
    gstRate: { type: Number, min: 0, max: 100 },
    gstAmount: { type: Number, min: 0 },
    grandTotal: { type: Number, min: 0 },
    roundTrip: { type: Boolean, default: false },
    carNumber: { type: String, default: "" },
    placeOfSupply: { type: String, default: "" },
    bankName: { type: String, default: "" },
    bankAccountName: { type: String, default: "" },
    bankAccountNumber: { type: String, default: "" },
    bankBranch: { type: String, default: "" },
    bankIfsc: { type: String, default: "" },
    upiId: { type: String, default: "" },
    transactionId: { type: String, default: "" },
    lineItems: [{
      description: { type: String, required: true },
      quantity: { type: Number, required: true, min: 0 },
      unit: { type: String, default: "" },
      rate: { type: Number, required: true, min: 0 },
      amount: { type: Number, required: true, min: 0 },
    }],
  },
  { _id: false },
);

const bookingSchema = new mongoose.Schema(
  {
    bookingCode: { type: String, required: true, unique: true },
    fullName: { type: String, required: true },
    phone: { type: String, required: true },
    email: { type: String, default: "" },
    origin: { type: String, required: true },
    destination: { type: String, required: true },
    departureDate: { type: String, required: true },
    returnDate: { type: String, default: "" },
    travelers: { type: Number, required: true },
    packageType: { type: String, required: true },
    notes: { type: String, default: "" },
    invoice: { type: invoiceSchema, default: undefined },
  },
  { timestamps: true },
);

const Booking = mongoose.model("Booking", bookingSchema);

const invoiceRetentionMessage =
  "The download window has expired. Please contact the travel team to get your invoice.";

app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.set("X-Frame-Options", "DENY");
  next();
});
app.use(express.json({ limit: "20kb" }));
app.use(express.static(publicDir));

app.get("/admin", (req, res) => {
  res.sendFile(path.join(publicDir, "admin.html"));
});

function cleanText(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validateBooking(input) {
  const booking = {
    fullName: cleanText(input.fullName, 100),
    phone: cleanText(input.phone, 30),
    email: cleanText(input.email, 150),
    origin: cleanText(input.origin, 100),
    destination: cleanText(input.destination, 100),
    departureDate: cleanText(input.departureDate, 10),
    returnDate: cleanText(input.returnDate, 10),
    travelers: Number(input.travelers),
    packageType: cleanText(input.packageType, 60),
    notes: cleanText(input.notes, 1000),
  };
  const errors = [];
  if (!booking.fullName) errors.push("Enter your full name.");
  if (!/^[+()\d\s-]{7,30}$/.test(booking.phone)) errors.push("Enter a valid phone number.");
  if (booking.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(booking.email)) {
    errors.push("Enter a valid email address.");
  }
  if (!booking.origin) errors.push("Enter your departure city.");
  if (!booking.destination) errors.push("Enter a destination.");
  if (!isValidDate(booking.departureDate)) {
    errors.push("Choose a valid departure date.");
  }
  if (
    booking.returnDate &&
    (!isValidDate(booking.returnDate) ||
      booking.returnDate < booking.departureDate)
  ) {
    errors.push("Return date must be on or after departure.");
  }
  if (!Number.isInteger(booking.travelers) || booking.travelers < 1 || booking.travelers > 30) {
    errors.push("Travelers must be a whole number between 1 and 30.");
  }
  if (!booking.packageType) errors.push("Choose a tour style.");
  return { booking, errors };
}

function validateInvoice(input, distanceKm) {
  const { invoice, errors } = calculateInvoicePricing({
    distanceKm,
    ratePerKm: input.ratePerKm,
    tollCharges: input.tollCharges || 0,
    advanceAmount: input.advanceAmount || 0,
    gstRate: input.gstRate ?? 18,
    additionalItems: input.additionalItems || [],
  });
  const generatedAt = new Date();
  return {
    invoice: {
      invoiceNo: "",
      invoiceDate: new Date().toISOString().slice(0, 10),
      generatedAt,
      expiresAt: invoiceExpiresAt(generatedAt),
      roundTrip: Boolean(input.roundTrip),
      carNumber: cleanText(input.carNumber, 30),
      placeOfSupply: cleanText(input.placeOfSupply, 100),
      bankName: cleanText(input.bankName, 100),
      bankAccountName: cleanText(input.bankAccountName, 100),
      bankAccountNumber: cleanText(input.bankAccountNumber, 40),
      bankBranch: cleanText(input.bankBranch, 100),
      bankIfsc: cleanText(input.bankIfsc, 20),
      upiId: cleanText(input.upiId, 100),
      transactionId: cleanText(input.transactionId, 100),
      ...invoice,
    },
    errors,
  };
}

async function ensureInvoiceDistance(booking, invoice) {
  if (!Number.isFinite(invoice.distanceKm) || invoice.distanceKm < 0) {
    invoice.distanceKm = await calculateRoadDistance(booking.origin, booking.destination);
    if (!booking.invoice) booking.invoice = invoice;
    await booking.save();
  }
  return booking.invoice || invoice;
}

async function ensureInvoiceRetention(booking, invoice) {
  let changed = false;
  if (!invoice.generatedAt) {
    invoice.generatedAt = new Date();
    changed = true;
  }
  if (!invoice.expiresAt) {
    invoice.expiresAt = invoiceExpiresAt(invoice.generatedAt);
    changed = true;
  }
  if (changed) {
    if (!booking.invoice) booking.invoice = invoice;
    await booking.save();
  }
  return booking.invoice || invoice;
}

function requireAdmin(req, res, next) {
  const expected = process.env.ADMIN_TOKEN || "";
  const provided = req.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(provided);
  if (
    !expected ||
    expectedBuffer.length !== providedBuffer.length ||
    !crypto.timingSafeEqual(expectedBuffer, providedBuffer)
  ) {
    return res.status(401).json({ error: "Admin sign-in required." });
  }
  return next();
}

app.get("/healthz", (req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({ status: ready ? "ok" : "database unavailable" });
});

app.post("/api/bookings", async (req, res, next) => {
  const { booking, errors } = validateBooking(req.body || {});
  if (errors.length) return res.status(400).json({ error: errors.join(" ") });
  try {
    const bookingCode = `TJ-${new Date().getFullYear()}-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
    const savedBooking = await Booking.create({ ...booking, bookingCode });
    return res.status(201).json({
      message: "Your trip request is on its way.",
      bookingCode: savedBooking.bookingCode,
    });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/admin/bookings", requireAdmin, async (req, res, next) => {
  try {
    const bookings = await Booking.find()
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    return res.json({ bookings });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/admin/manual-bills", requireAdmin, async (req, res, next) => {
  const { bill, errors } = validateManualBill(req.body || {});
  if (errors.length) return res.status(400).json({ error: errors.join(" ") });

  const generatedAt = new Date();
  const datePart = bill.invoiceDate.replace(/-/g, "");
  const manualReference = `MB-${datePart}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const baseBooking = {
    fullName: bill.customerName,
    companyName: bill.companyName,
    customerGstin: bill.customerGstin,
    customerAddress: bill.customerAddress,
    phone: bill.phone,
    email: bill.email,
    origin: bill.origin,
    destination: bill.destination,
    departureDate: bill.departureDate,
    returnDate: bill.returnDate,
    travelers: 1,
    packageType: bill.packageType,
    notes: "",
    isManualBill: true,
  };
  const commonInvoice = {
    invoiceDate: bill.invoiceDate,
    generatedAt,
    totalAmount: bill.subtotal,
    advanceAmount: bill.advanceAmount,
    distanceFare: bill.subtotal,
    tollCharges: 0,
    roundTrip: false,
    carNumber: bill.carNumber,
    placeOfSupply: bill.placeOfSupply || bill.destination,
    bankName: bill.bankName,
    bankAccountName: bill.bankAccountName,
    bankAccountNumber: bill.bankAccountNumber,
    bankBranch: bill.bankBranch,
    bankIfsc: bill.bankIfsc,
    upiId: bill.upiId,
    transactionId: bill.transactionId,
    lineItems: bill.lineItems,
  };
  const document = bill.billType === "rcm"
    ? {
      type: "RCM 5%",
      bookingCode: `${manualReference}-RCM`,
      invoice: {
        ...commonInvoice,
        invoiceNo: `${manualReference}-RCM`,
        gstAmount: bill.rcmGstAmount,
        grandTotal: bill.rcmGrossTotal,
      },
    }
    : {
      type: "GST 18%",
      bookingCode: `${manualReference}-GST18`,
      invoice: {
        ...commonInvoice,
        invoiceNo: `${manualReference}-GST18`,
        gstRate: 18,
        gstAmount: bill.regularGstAmount,
        grandTotal: bill.regularGrandTotal,
      },
    };

  try {
    const booking = { ...baseBooking, bookingCode: document.bookingCode };
    const pdf = await archiveInvoice(booking, document.invoice, backupDir);
    return res.json({
      reference: manualReference,
      bill: {
        type: document.type,
        filename: invoiceFilename(document.invoice),
        pdf: pdf.toString("base64"),
      },
    });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/invoices/download", async (req, res, next) => {
  const bookingCode = cleanText(req.body?.bookingCode, 50).toUpperCase();
  const phone = cleanText(req.body?.phone, 30);
  try {
    const booking = await Booking.findOne({
      bookingCode,
      phone,
      invoice: { $exists: true },
    });
    if (!booking) {
      return res.status(404).json({
        error:
          "No approved invoice is available for those booking details. If the invoice was approved over 1 hour ago, please contact the travel team to get a copy.",
      });
    }

    let invoice = await ensureInvoiceRetention(booking, booking.invoice);
    if (isInvoiceExpired(invoice.expiresAt)) {
      await Booking.deleteOne({ _id: booking._id });
      return res.status(410).json({ error: invoiceRetentionMessage });
    }

    try {
      invoice = await ensureInvoiceDistance(booking, booking.invoice);
    } catch (error) {
      console.error("Road distance calculation failed:", error.message);
      return res.status(502).json({ error: error.message });
    }
    invoice = await ensureInvoiceRetention(booking, invoice);

    const invoiceBuffer = await archiveInvoice(booking, invoice, backupDir);
    res.set({
      "Cache-Control": "private, no-store",
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${invoiceFilename(invoice)}"`,
      "Content-Length": invoiceBuffer.length,
    });
    const bookingId = booking._id;
    res.once("finish", () => {
      Booking.deleteOne({ _id: bookingId }).catch((error) => {
        console.error("Failed to delete booking after invoice download:", error);
      });
    });
    return res.send(invoiceBuffer);
  } catch (error) {
    return next(error);
  }
});

app.post("/api/admin/bookings/:id/distance", requireAdmin, async (req, res, next) => {
  let booking;
  try {
    booking = await Booking.findById(req.params.id).lean();
  } catch (error) {
    return next(error);
  }
  if (!booking) return res.status(404).json({ error: "Booking not found." });
  if (Number.isFinite(booking.invoice?.distanceKm)) {
    const distanceKm = booking.invoice.roundTrip
      ? booking.invoice.distanceKm / 2
      : booking.invoice.distanceKm;
    return res.json({ distanceKm });
  }
  try {
    const distanceKm = await calculateRoadDistance(booking.origin, booking.destination);
    return res.json({ distanceKm });
  } catch (error) {
    console.error("Road distance calculation failed:", error.message);
    return res.status(502).json({ error: error.message });
  }
});

app.post("/api/admin/bookings/:id/invoice", requireAdmin, async (req, res, next) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ error: "Booking not found." });

    let distanceKm = Number(req.body?.distanceKm);
    if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
      if (booking.invoice && Number.isFinite(booking.invoice.distanceKm)) {
        distanceKm = booking.invoice.distanceKm;
      } else {
        try {
          distanceKm = await calculateRoadDistance(booking.origin, booking.destination);
        } catch (error) {
          console.error("Road distance calculation failed:", error.message);
          return res.status(502).json({ error: error.message });
        }
      }
    }
    const { invoice, errors } = validateInvoice(req.body || {}, distanceKm);
    if (errors.length) return res.status(400).json({ error: errors.join(" ") });
    invoice.invoiceNo = booking.invoice?.invoiceNo || booking.bookingCode;
    invoice.invoiceDate = booking.invoice?.invoiceDate || invoice.invoiceDate;
    booking.invoice = invoice;
    await booking.save();

    const invoiceBuffer = await archiveInvoice(booking, booking.invoice, backupDir);
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${invoiceFilename(booking.invoice)}"`,
      "Content-Length": invoiceBuffer.length,
    });
    return res.send(invoiceBuffer);
  } catch (error) {
    return next(error);
  }
});

app.use((req, res) => {
  res.status(404).json({ error: "Not found." });
});

app.use((error, req, res, next) => {
  console.error("Request failed:", error);
  if (res.headersSent) return next(error);
  return res.status(500).json({ error: "The request could not be completed. Please try again." });
});

async function start() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI must be configured.");
  if (!process.env.ADMIN_TOKEN) throw new Error("ADMIN_TOKEN must be configured.");
  await mongoose.connect(process.env.MONGODB_URI);
  const invoiceTimestamp = {
    $ifNull: [
      "$invoice.generatedAt",
      { $ifNull: ["$updatedAt", { $ifNull: ["$createdAt", "$$NOW"] }] },
    ],
  };
  await Booking.collection.updateMany(
    {
      invoice: { $exists: true },
      $or: [
        { "invoice.expiresAt": { $exists: false } },
        { "invoice.expiresAt": null },
      ],
    },
    [
      {
        $set: {
          "invoice.generatedAt": invoiceTimestamp,
          "invoice.expiresAt": { $add: [invoiceTimestamp, INVOICE_RETENTION_MS] },
        },
      },
    ],
  );
  await Booking.collection.createIndex(
    { "invoice.expiresAt": 1 },
    { expireAfterSeconds: 0, name: "invoice_expiration_ttl" },
  );
  app.listen(port, "0.0.0.0", () => {
    console.log(`Taj Tour & Travels listening on port ${port}`);
  });
}

start().catch((error) => {
  console.error("Application startup failed:", error);
  process.exitCode = 1;
});
