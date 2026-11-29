const bookingForm = document.querySelector("#booking-form");
const bookingMessage = document.querySelector("#booking-message");
const invoiceDownloadForm = document.querySelector("#invoice-download-form");
const invoiceDownloadMessage = document.querySelector("#invoice-download-message");

document.querySelector("#year").textContent = new Date().getFullYear();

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
    bookingMessage.textContent = `${result.message} Your reference is ${result.bookingCode}. Download your invoice within 1 hour of approval; after that, contact the travel team for a copy.`;
    bookingMessage.className = "booking-message success";
    invoiceDownloadForm.elements.bookingCode.value = result.bookingCode;
    invoiceDownloadForm.elements.phone.value = booking.phone.trim();
    bookingForm.reset();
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
