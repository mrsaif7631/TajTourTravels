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
    customerType: cleanText(input.customerType, 20) || "individual",
    companyName: cleanText(input.companyName, 150),
    customerGstin: cleanText(input.customerGstin, 15).toUpperCase(),
    customerAddress: cleanText(input.customerAddress, 500),
    placeOfService: cleanText(input.placeOfService, 100),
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
  if (!["individual", "business"].includes(booking.customerType)) {
    errors.push("Choose whether the bill is for an individual or a company.");
  }
  if (booking.customerType === "business") {
    if (!booking.companyName) errors.push("Enter the legal company or organization name.");
    if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(booking.customerGstin)) {
      errors.push("Enter a valid 15-character company GSTIN.");
    }
    if (!booking.customerAddress) errors.push("Enter the company billing address.");
  }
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

module.exports = { cleanText, isValidDate, validateBooking };
