const bookingForm = document.querySelector("#booking-form");
const bookingMessage = document.querySelector("#booking-message");
const invoiceDownloadForm = document.querySelector("#invoice-download-form");
const invoiceDownloadMessage = document.querySelector("#invoice-download-message");
const adminPanel = document.querySelector("#admin-panel");
const adminLogin = document.querySelector("#admin-login");
const adminMessage = document.querySelector("#admin-message");
const adminBookings = document.querySelector("#admin-bookings");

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

function adminFetch(url, options = {}) {
  return fetch(url, {
    ...options,
    headers: {
      ...options.headers,
      Authorization: `Bearer ${sessionStorage.getItem("taj-admin-token") || ""}`,
    },
  });
}

function addText(parent, tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

function renderBooking(booking) {
  const card = document.createElement("article");
  card.className = "booking-card";
  const title = document.createElement("div");
  title.className = "booking-card-title";
  addText(title, "h3", booking.fullName);
  addText(title, "span", booking.bookingCode);
  if (booking.invoice) addText(title, "span", "APPROVED", "approval-badge");
  card.append(title);
  addText(card, "p", `${booking.origin} → ${booking.destination} · ${booking.departureDate}${booking.returnDate ? ` to ${booking.returnDate}` : ""}`);
  addText(card, "p", `${booking.phone}${booking.email ? ` · ${booking.email}` : ""} · ${booking.travelers} traveler(s)`);
  addText(card, "p", `Trip style: ${booking.packageType}${booking.notes ? ` · ${booking.notes}` : ""}`);
  if (booking.invoice && Number.isFinite(booking.invoice.distanceKm)) {
    addText(card, "p", `Road distance on invoice: ${booking.invoice.distanceKm.toLocaleString("en-IN")} km (OpenStreetMap estimate).`);
  } else {
    addText(card, "p", "Road distance will be calculated automatically from the journey cities.");
  }
  if (
    booking.invoice &&
    Number.isFinite(booking.invoice.ratePerKm) &&
    Number.isFinite(booking.invoice.tollCharges) &&
    Number.isFinite(booking.invoice.totalAmount)
  ) {
    addText(card, "p", `Rate: ₹${booking.invoice.ratePerKm.toFixed(2)}/km · Tolls: ₹${booking.invoice.tollCharges.toFixed(2)} · Total: ₹${booking.invoice.totalAmount.toFixed(2)}`);
  }

  const form = document.createElement("form");
  form.className = "invoice-form";
  const rateLabel = addText(form, "label", "Rate per kilometre (₹)");
  const rateInput = document.createElement("input");
  rateInput.type = "number";
  rateInput.name = "ratePerKm";
  rateInput.min = "0.01";
  rateInput.max = "1000000";
  rateInput.step = "0.01";
  rateInput.required = true;
  rateInput.value = booking.invoice ? booking.invoice.ratePerKm ?? "" : "";
  rateInput.readOnly = Boolean(booking.invoice);
  rateLabel.append(rateInput);

  const tollLabel = addText(form, "label", "Toll charges (₹)");
  const tollInput = document.createElement("input");
  tollInput.type = "number";
  tollInput.name = "tollCharges";
  tollInput.min = "0";
  tollInput.max = "100000000";
  tollInput.step = "0.01";
  tollInput.required = true;
  tollInput.value = booking.invoice ? booking.invoice.tollCharges ?? "" : "0";
  tollInput.readOnly = Boolean(booking.invoice);
  tollLabel.append(tollInput);

  const advanceLabel = addText(form, "label", "Advance paid (₹)");
  const advanceInput = document.createElement("input");
  advanceInput.type = "number";
  advanceInput.name = "advanceAmount";
  advanceInput.min = "0";
  advanceInput.step = "0.01";
  advanceInput.value = booking.invoice ? booking.invoice.advanceAmount : "0";
  advanceInput.readOnly = Boolean(booking.invoice);
  advanceLabel.append(advanceInput);

  let distanceKm = booking.invoice && Number.isFinite(booking.invoice.distanceKm)
    ? booking.invoice.distanceKm
    : null;
  const calculateDistance = document.createElement("button");
  calculateDistance.type = "button";
  calculateDistance.className = "invoice-distance-button";
  calculateDistance.textContent = "Calculate road distance";
  calculateDistance.hidden = Boolean(booking.invoice);
  form.append(calculateDistance);

  const preview = addText(form, "p", "");
  preview.className = "invoice-preview";
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.textContent = booking.invoice
    ? "Download approved PDF invoice"
    : "Approve & generate PDF invoice";
  submit.disabled = !booking.invoice;
  form.append(submit);
  const status = addText(form, "p", "");

  function updatePreview() {
    if (booking.invoice) {
      preview.textContent = Number.isFinite(booking.invoice.distanceKm) &&
        Number.isFinite(booking.invoice.ratePerKm) &&
        Number.isFinite(booking.invoice.tollCharges)
        ? `${booking.invoice.distanceKm.toLocaleString("en-IN")} km × ₹${booking.invoice.ratePerKm.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} + toll ₹${booking.invoice.tollCharges.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} = ₹${booking.invoice.totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`
        : "This previously approved invoice uses its original manually entered total.";
      return;
    }

    const rate = Number(rateInput.value);
    const tolls = Number(tollInput.value);
    if (distanceKm === null) {
      preview.textContent = "Calculate the road distance to preview the invoice total.";
      submit.disabled = true;
      return;
    }
    if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(tolls) || tolls < 0) {
      preview.textContent = "Enter a valid rate per kilometre and toll amount.";
      submit.disabled = true;
      return;
    }

    const distanceFare = Math.round((distanceKm * rate + Number.EPSILON) * 100) / 100;
    const total = Math.round((distanceFare + tolls + Number.EPSILON) * 100) / 100;
    const format = (amount) => amount.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    preview.textContent = `${format(distanceKm)} km × ₹${format(rate)} + toll ₹${format(tolls)} = ₹${format(total)}.`;
    submit.disabled = total < 1 || total > 100000000 || rate > 1000000 || tolls > 100000000;
  }

  rateInput.addEventListener("input", updatePreview);
  tollInput.addEventListener("input", updatePreview);
  calculateDistance.addEventListener("click", async () => {
    status.textContent = "Calculating road distance…";
    status.className = "";
    calculateDistance.disabled = true;
    try {
      const response = await adminFetch(`/api/admin/bookings/${encodeURIComponent(booking._id)}/distance`, {
        method: "POST",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to calculate the road distance.");
      distanceKm = result.distanceKm;
      status.textContent = "";
      updatePreview();
    } catch (error) {
      status.textContent = error.message || "Unable to calculate the road distance.";
      status.className = "error";
    } finally {
      calculateDistance.disabled = false;
    }
  });
  updatePreview();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    status.textContent = "";
    submit.disabled = true;
    try {
      const response = await adminFetch(`/api/admin/bookings/${encodeURIComponent(booking._id)}/invoice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ratePerKm: Number(rateInput.value),
          tollCharges: Number(tollInput.value),
          advanceAmount: Number(advanceInput.value),
        }),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "Invoice generation failed.");
      }
      const file = await response.blob();
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = downloadFilename(response, `${booking.bookingCode}.pdf`);
      link.click();
      URL.revokeObjectURL(url);
      await loadBookings();
    } catch (error) {
      status.textContent = error.message || "Unable to generate the invoice.";
      status.className = "error";
      submit.disabled = false;
    }
  });
  card.append(form);
  return card;
}

async function loadBookings() {
  adminMessage.textContent = "Loading booking requests…";
  adminBookings.replaceChildren();
  const response = await adminFetch("/api/admin/bookings");
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401) sessionStorage.removeItem("taj-admin-token");
    throw new Error(result.error || "Unable to load booking requests.");
  }
  adminMessage.textContent = `${result.bookings.length} booking request(s), including approved invoices.`;
  if (!result.bookings.length) {
    addText(adminBookings, "p", "You’re all caught up. New trip requests will appear here.");
    return;
  }
  for (const booking of result.bookings) adminBookings.append(renderBooking(booking));
}

document.querySelector("#admin-toggle").addEventListener("click", async () => {
  adminPanel.hidden = false;
  adminPanel.scrollIntoView({ behavior: "smooth" });
  if (!sessionStorage.getItem("taj-admin-token")) return;
  try {
    await loadBookings();
  } catch (error) {
    adminMessage.textContent = error.message;
    adminMessage.classList.add("error");
  }
});

document.querySelector("#admin-close").addEventListener("click", () => {
  adminPanel.hidden = true;
});

adminLogin.addEventListener("submit", async (event) => {
  event.preventDefault();
  const tokenInput = document.querySelector("#admin-token");
  sessionStorage.setItem("taj-admin-token", tokenInput.value);
  tokenInput.value = "";
  try {
    await loadBookings();
    adminMessage.classList.remove("error");
  } catch (error) {
    sessionStorage.removeItem("taj-admin-token");
    adminMessage.textContent = error.message || "Sign-in failed.";
    adminMessage.classList.add("error");
  }
});
