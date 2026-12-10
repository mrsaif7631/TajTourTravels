const bookingForm = document.querySelector("#booking-form");
const bookingMessage = document.querySelector("#booking-message");
const invoiceDownloadForm = document.querySelector("#invoice-download-form");
const invoiceDownloadMessage = document.querySelector("#invoice-download-message");
const bookingStepOne = document.querySelector("#booking-step-1");
const bookingStepTwo = document.querySelector("#booking-step-2");
const bookingStepLabel = document.querySelector("#booking-step-label");
const bookingProgressFill = document.querySelector("#booking-progress-fill");
const bookingReview = document.querySelector("#booking-review");
const departureDateInput = bookingForm.elements.departureDate;
const returnDateInput = bookingForm.elements.returnDate;
const businessFields = document.querySelector("#booking-business-fields");
const businessNameInput = bookingForm.elements.companyName;
const businessGstinInput = bookingForm.elements.customerGstin;
const billingAddressInput = bookingForm.elements.customerAddress;

document.querySelector("#year").textContent = new Date().getFullYear();

function updateCustomerBillingFields() {
  const isBusiness = bookingForm.elements.customerType.value === "business";
  businessFields.hidden = !isBusiness;
  businessNameInput.disabled = !isBusiness;
  businessGstinInput.disabled = !isBusiness;
  businessNameInput.required = isBusiness;
  businessGstinInput.required = isBusiness;
  billingAddressInput.required = isBusiness;
  document.querySelector("#billing-address-requirement").textContent = isBusiness ? "(required for company bills)" : "(optional)";
}

function updateBookingReview() {
  const formData = new FormData(bookingForm);
  const customerName = formData.get("fullName") || "Your trip";
  const route = [formData.get("origin"), formData.get("destination")].filter(Boolean).join(" → ");
  const dates = [formData.get("departureDate"), formData.get("returnDate")].filter(Boolean).join(" to ");
  const travelers = formData.get("travelers");
  const companyName = formData.get("companyName");
  bookingReview.textContent = [
    `Request summary: ${customerName}`,
    route,
    dates,
    travelers ? `${travelers} traveler(s)` : "",
    companyName ? `Bill to ${companyName}` : "",
  ].filter(Boolean).join(" · ");
}

function showBookingStep(step) {
  const isFirstStep = step === 1;
  bookingStepOne.hidden = !isFirstStep;
  bookingStepTwo.hidden = isFirstStep;
  bookingStepLabel.textContent = isFirstStep
    ? "Step 1 of 2 · Contact and journey"
    : "Step 2 of 2 · Trip preferences";
  bookingProgressFill.classList.toggle("complete", !isFirstStep);
  if (!isFirstStep) updateBookingReview();
}

function validateBookingStep() {
  const fields = bookingStepOne.querySelectorAll("input, select");
  for (const field of fields) {
    if (!field.checkValidity()) {
      field.reportValidity();
      return false;
    }
  }
  if (returnDateInput.value && returnDateInput.value < departureDateInput.value) {
    returnDateInput.setCustomValidity("Journey end must be on or after the start date.");
    returnDateInput.reportValidity();
    return false;
  }
  return true;
}

document.querySelector("#booking-next").addEventListener("click", () => {
  if (!validateBookingStep()) return;
  showBookingStep(2);
  bookingForm.elements.packageType.focus();
});
document.querySelector("#booking-back").addEventListener("click", () => {
  showBookingStep(1);
  bookingForm.elements.origin.focus();
});
bookingForm.querySelectorAll('input[name="customerType"]').forEach((input) => {
  input.addEventListener("change", () => {
    updateCustomerBillingFields();
    updateBookingReview();
  });
});
bookingForm.addEventListener("input", updateBookingReview);
bookingForm.addEventListener("change", (event) => {
  if (event.target === departureDateInput) {
    returnDateInput.min = departureDateInput.value;
    returnDateInput.setCustomValidity("");
  }
});
returnDateInput.addEventListener("input", () => returnDateInput.setCustomValidity(""));
updateCustomerBillingFields();

const linkedBookingCode = new URLSearchParams(window.location.search).get("bookingCode");
if (linkedBookingCode) invoiceDownloadForm.elements.bookingCode.value = linkedBookingCode;

function downloadFilename(response, fallback) {
  const disposition = response.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="([^"]+)"/i);
  return match ? match[1] : fallback;
}

bookingForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  bookingMessage.textContent = "";
  const submit = bookingForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  const booking = Object.fromEntries(new FormData(bookingForm));
  booking.travelers = Number(booking.travelers);
  try {
    const response = await fetch("/api/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(booking),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "We couldn't send your request.");
    bookingMessage.textContent = `${result.message} Your reference is ${result.bookingCode}. The travel team will complete and approve your bill, then share a private download link. Use this phone number to access the approved bill within 1 hour.`;
    bookingMessage.className = "booking-message success";
    invoiceDownloadForm.elements.bookingCode.value = result.bookingCode;
    invoiceDownloadForm.elements.phone.value = booking.phone.trim();
    bookingForm.reset();
    updateCustomerBillingFields();
    returnDateInput.min = departureDateInput.value;
    showBookingStep(1);
    updateBookingReview();
  } catch (error) {
    bookingMessage.textContent = error.message || "Connection issue. Please try again.";
    bookingMessage.className = "booking-message error";
  } finally {
    submit.disabled = false;
  }
});

invoiceDownloadForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  invoiceDownloadMessage.textContent = "Checking invoice approval…";
  invoiceDownloadMessage.className = "";
  const submit = invoiceDownloadForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  const credentials = Object.fromEntries(new FormData(invoiceDownloadForm));
  try {
    const response = await fetch("/api/invoices/download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(credentials),
    });
    if (!response.ok) {
      const result = await response.json();
      throw new Error(result.error || "Unable to download the invoice.");
    }
    const file = await response.blob();
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = downloadFilename(response, `${credentials.bookingCode}.pdf`);
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    invoiceDownloadMessage.textContent = "Your approved invoice is downloading.";
    invoiceDownloadMessage.className = "success";
  } catch (error) {
    invoiceDownloadMessage.textContent = error.message || "Connection issue. Please try again.";
    invoiceDownloadMessage.className = "error";
  } finally {
    submit.disabled = false;
  }
});
