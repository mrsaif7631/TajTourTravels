const adminLogin = document.querySelector("#admin-login");
const loginCard = document.querySelector("#admin-login-card");
const loginMessage = document.querySelector("#login-message");
const adminMessage = document.querySelector("#admin-message");
const adminWorkspace = document.querySelector("#admin-workspace");
const adminActions = document.querySelector("#admin-page-actions");
const adminBookings = document.querySelector("#admin-bookings");
const bookingFilter = document.querySelector("#booking-filter");
const bookingSearch = document.querySelector("#booking-search");
const manualBillForm = document.querySelector("#manual-bill-form");
const manualBillItems = document.querySelector("#manual-bill-items");
const manualBillPreview = document.querySelector("#manual-bill-preview");
const manualBillStatus = document.querySelector("#manual-bill-status");
const manualBillDownloads = document.querySelector("#manual-bill-downloads");
const manualBillSubmit = document.querySelector("#manual-bill-submit");
const adminTokenKey = "taj-admin-token";
let allBookings = [];
let manualBillObjectUrls = [];

document.querySelector("#admin-year").textContent = new Date().getFullYear();
const localToday = new Date();
const localDateValue = `${localToday.getFullYear()}-${String(localToday.getMonth() + 1).padStart(2, "0")}-${String(localToday.getDate()).padStart(2, "0")}`;
manualBillForm.elements.invoiceDate.value = localDateValue;
manualBillForm.elements.departureDate.value = localDateValue;

function downloadFilename(response, fallback) {
  const disposition = response.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="([^"]+)"/i);
  return match ? match[1] : fallback;
}

function adminFetch(url, options = {}) {
  return fetch(url, {
    ...options,
    headers: {
      ...options.headers,
      Authorization: `Bearer ${sessionStorage.getItem(adminTokenKey) || ""}`,
    },
  });
}

function addBillDownload(filename, base64, type) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.textContent = `Download ${type} bill`;
  manualBillObjectUrls.push(url);
  manualBillDownloads.append(link);
}

function addManualBillItem(item = {}) {
  const row = document.createElement("div");
  row.className = "manual-bill-item";
  const description = document.createElement("input");
  description.maxLength = 100;
  description.placeholder = "Description (e.g. Rent a cab service)";
  description.value = item.description || "";
  description.setAttribute("aria-label", "Service description");
  const quantity = document.createElement("input");
  quantity.type = "number";
  quantity.min = "0.01";
  quantity.max = "20000";
  quantity.step = "0.01";
  quantity.placeholder = "Qty";
  quantity.value = item.quantity ?? "1";
  quantity.setAttribute("aria-label", "Quantity");
  const unit = document.createElement("input");
  unit.maxLength = 20;
  unit.placeholder = "Unit";
  unit.value = item.unit || "Trip";
  unit.setAttribute("aria-label", "Unit");
  const rate = document.createElement("input");
  rate.type = "number";
  rate.min = "0";
  rate.max = "1000000";
  rate.step = "0.01";
  rate.placeholder = "Rate (₹)";
  rate.value = item.rate ?? "";
  rate.setAttribute("aria-label", "Rate");
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "Remove";
  remove.addEventListener("click", () => {
    row.remove();
    updateManualBillPreview();
  });
  for (const input of [description, quantity, unit, rate]) {
    input.addEventListener("input", updateManualBillPreview);
  }
  row.append(description, quantity, unit, rate, remove);
  manualBillItems.append(row);
  updateManualBillPreview();
}

function updateManualBillPreview() {
  const rows = Array.from(manualBillItems.children);
  const billType = manualBillForm.elements.billType.value;
  document.querySelector("#manual-add-item").disabled = rows.length >= 5;
  let subtotal = 0;
  for (const row of rows) {
    const [description, quantity, , rate] = Array.from(row.querySelectorAll("input"));
    if (!description.value && !rate.value) continue;
    const qty = Number(quantity.value);
    const price = Number(rate.value);
    if (!description.value.trim() || !Number.isFinite(qty) || qty <= 0 ||
      !Number.isFinite(price) || price < 0) {
      manualBillPreview.textContent = "Complete each service description, quantity and rate.";
      manualBillSubmit.disabled = true;
      return;
    }
    subtotal += qty * price;
  }
  subtotal = Math.round((subtotal + Number.EPSILON) * 100) / 100;
  const advance = Number(manualBillForm.elements.advanceAmount.value);
  if (subtotal < 1) {
    manualBillPreview.textContent = "Add a service item to see the selected bill total.";
    manualBillSubmit.disabled = true;
    return;
  }
  if (!Number.isFinite(advance) || advance < 0 || advance > subtotal) {
    manualBillPreview.textContent = "Advance must be between ₹0 and the service subtotal.";
    manualBillSubmit.disabled = true;
    return;
  }
  const format = (amount) => amount.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const rcmTax = Math.round((subtotal * 0.05 + Number.EPSILON) * 100) / 100;
  const gstTax = Math.round((subtotal * 0.18 + Number.EPSILON) * 100) / 100;
  if (billType === "rcm") {
    manualBillPreview.textContent =
      `Taxable ₹${format(subtotal)} · RCM GST 5% ₹${format(rcmTax)} (added, then deducted; provider net ₹${format(subtotal)}).`;
  } else {
    manualBillPreview.textContent =
      `Taxable ₹${format(subtotal)} · GST 18% ₹${format(gstTax)} · bill total ₹${format(subtotal + gstTax)}.`;
  }
  manualBillSubmit.textContent = billType === "rcm" ? "Generate RCM 5% bill" : "Generate GST 18% bill";
  manualBillSubmit.disabled = subtotal > 100000000;
}

manualBillForm.addEventListener("input", (event) => {
  if (event.target.name === "advanceAmount") updateManualBillPreview();
});
manualBillForm.addEventListener("change", (event) => {
  if (event.target.name !== "billType") return;
  for (const label of manualBillForm.querySelectorAll(".manual-bill-type-options label")) {
    label.classList.toggle("selected", label.contains(event.target));
  }
  updateManualBillPreview();
});
document.querySelector("#manual-add-item").addEventListener("click", () => {
  if (manualBillItems.children.length < 5) addManualBillItem();
});
addManualBillItem();

manualBillForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  manualBillStatus.textContent = "";
  manualBillStatus.className = "";
  manualBillSubmit.disabled = true;
  try {
    const formData = new FormData(manualBillForm);
    const lineItems = Array.from(manualBillItems.children).flatMap((row) => {
      const [description, quantity, unit, rate] = Array.from(row.querySelectorAll("input"));
      if (!description.value && !rate.value) return [];
      return [{
        description: description.value,
        quantity: Number(quantity.value),
        unit: unit.value,
        rate: Number(rate.value),
      }];
    });
    const response = await adminFetch("/api/admin/manual-bills", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...Object.fromEntries(formData.entries()),
        advanceAmount: Number(formData.get("advanceAmount")),
        lineItems,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Manual bill generation failed.");
    for (const url of manualBillObjectUrls) URL.revokeObjectURL(url);
    manualBillObjectUrls = [];
    manualBillDownloads.replaceChildren();
    addBillDownload(result.bill.filename, result.bill.pdf, result.bill.type);
    manualBillStatus.textContent = `${result.bill.type} bill ${result.reference} was generated and archived.`;
    manualBillStatus.className = "success";
  } catch (error) {
    manualBillStatus.textContent = error.message || "Unable to generate the manual bills.";
    manualBillStatus.className = "error";
  } finally {
    updateManualBillPreview();
  }
});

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
  addText(title, "span", booking.bookingCode, "booking-reference");
  addText(
    title,
    "span",
    booking.invoice ? "INVOICE APPROVED" : "AWAITING INVOICE",
    booking.invoice ? "approval-badge" : "pending-badge",
  );
  card.append(title);
  addText(card, "p", `${booking.origin} → ${booking.destination} · ${booking.departureDate}${booking.returnDate ? ` to ${booking.returnDate}` : ""}`);
  addText(card, "p", `${booking.phone}${booking.email ? ` · ${booking.email}` : ""} · ${booking.travelers} traveler(s)`);
  addText(card, "p", `Trip style: ${booking.packageType}${booking.notes ? ` · ${booking.notes}` : ""}`);
  if (booking.customerType === "business") {
    addText(card, "p", `Bill to: ${booking.companyName} · GSTIN: ${booking.customerGstin}`);
    addText(card, "p", `Billing address: ${booking.customerAddress}`);
    if (booking.placeOfService) addText(card, "p", `Customer place of service: ${booking.placeOfService}`);
  }

  if (booking.invoice) {
    const shareButton = document.createElement("button");
    shareButton.type = "button";
    shareButton.className = "admin-secondary-button booking-share-button";
    shareButton.textContent = "Share approved bill";
    const sharePanel = document.createElement("div");
    sharePanel.className = "booking-share-panel";
    sharePanel.hidden = true;
    addText(
      sharePanel,
      "p",
      "Share this private link with the customer. They must enter the phone number used for the booking; the bill is available for 1 hour after approval.",
    );
    const downloadUrl = new URL("/", window.location.origin);
    downloadUrl.searchParams.set("bookingCode", booking.bookingCode);
    downloadUrl.hash = "download-invoice";
    const linkInput = document.createElement("input");
    linkInput.type = "url";
    linkInput.readOnly = true;
    linkInput.value = downloadUrl.toString();
    linkInput.setAttribute("aria-label", "Private customer bill download link");
    const copyLink = document.createElement("button");
    copyLink.type = "button";
    copyLink.className = "admin-secondary-button";
    copyLink.textContent = "Copy link";
    const shareStatus = addText(sharePanel, "p", "");
    shareStatus.setAttribute("role", "status");
    copyLink.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(downloadUrl.toString());
        shareStatus.textContent = "Customer link copied.";
        shareStatus.className = "success";
      } catch {
        linkInput.focus();
        linkInput.select();
        shareStatus.textContent = "Copy is unavailable here. The link is selected so you can copy it manually.";
        shareStatus.className = "error";
      }
    });
    const openLink = document.createElement("a");
    openLink.href = downloadUrl.toString();
    openLink.target = "_blank";
    openLink.rel = "noopener";
    openLink.textContent = "Open customer page";
    const shareControls = document.createElement("div");
    shareControls.className = "booking-share-controls";
    shareControls.append(linkInput, copyLink, openLink);
    sharePanel.append(shareControls);
    shareButton.addEventListener("click", () => {
      sharePanel.hidden = !sharePanel.hidden;
      shareButton.setAttribute("aria-expanded", String(!sharePanel.hidden));
    });
    shareButton.setAttribute("aria-expanded", "false");
    shareButton.setAttribute("aria-controls", `share-${booking._id}`);
    sharePanel.id = `share-${booking._id}`;
    card.append(shareButton, sharePanel);
  }

  const form = document.createElement("form");
  form.className = "invoice-form";
  const invoice = booking.invoice || {};
  const roundTrip = document.createElement("input");
  roundTrip.type = "checkbox";
  roundTrip.name = "roundTrip";
  roundTrip.checked = invoice.roundTrip ?? Boolean(booking.returnDate);
  const roundTripLabel = addText(form, "label", "");
  roundTripLabel.className = "invoice-checkbox";
  roundTripLabel.append(roundTrip, document.createTextNode(" Bill as a round trip (double the one-way kilometers)"));

  function addField(labelText, name, value, options = {}) {
    const label = addText(form, "label", labelText);
    const input = document.createElement("input");
    input.name = name;
    input.type = options.type || "number";
    if (options.type !== "text") {
      input.min = options.min ?? "0";
      input.max = options.max || "100000000";
      input.step = options.step || "0.01";
    } else {
      input.maxLength = options.maxLength || 100;
    }
    input.required = Boolean(options.required);
    input.value = value ?? "";
    label.append(input);
    return input;
  }

  const oneWayDistance = invoice.distanceKm && Number.isFinite(invoice.distanceKm)
    ? invoice.distanceKm / (invoice.roundTrip ? 2 : 1)
    : "";
  const distanceInput = addField("Road distance (one way km)", "distanceKm", oneWayDistance, {
    min: "0.01",
    max: "20000",
    required: true,
  });
  const rateInput = addField("Rate per kilometre (₹)", "ratePerKm", invoice.ratePerKm, {
    min: "0.01",
    max: "1000000",
    required: true,
  });
  const tollInput = addField("Toll charges (₹)", "tollCharges", invoice.tollCharges ?? "0");
  const gstInput = addField("GST (%)", "gstRate", invoice.gstRate ?? "18", { max: "100" });
  const advanceInput = addField("Advance paid (₹)", "advanceAmount", invoice.advanceAmount ?? "0");
  const carInput = addField("Vehicle number", "carNumber", invoice.carNumber || "", { type: "text", maxLength: 30 });
  const supplyInput = addField("Place of supply", "placeOfSupply", invoice.placeOfSupply || booking.placeOfService || booking.destination, { type: "text" });
  addText(form, "strong", "Payment details (optional; only values you enter appear on the invoice)", "invoice-extra-heading");
  const bankNameInput = addField("Bank name", "bankName", invoice.bankName || "", { type: "text" });
  const bankAccountNameInput = addField("Account holder", "bankAccountName", invoice.bankAccountName || "", { type: "text" });
  const bankAccountNumberInput = addField("Account number", "bankAccountNumber", invoice.bankAccountNumber || "", { type: "text", maxLength: 40 });
  const bankBranchInput = addField("Bank branch", "bankBranch", invoice.bankBranch || "", { type: "text" });
  const bankIfscInput = addField("IFSC", "bankIfsc", invoice.bankIfsc || "", { type: "text", maxLength: 20 });
  const upiIdInput = addField("UPI ID", "upiId", invoice.upiId || "", { type: "text" });
  const transactionIdInput = addField("Payment reference / UPI Txn ID (if paid)", "transactionId", invoice.transactionId || "", { type: "text" });

  addText(form, "strong", "Extra bill items (night charges, package amount, extra hours / km, etc.)", "invoice-extra-heading");
  const extraItems = document.createElement("div");
  extraItems.className = "invoice-extra-items";
  const existingExtraItems = (invoice.lineItems || []).filter((item) =>
    !String(item.description).toLowerCase().startsWith("rent a cab service") &&
    String(item.description).toLowerCase() !== "toll charges",
  );
  const initialExtraItems = existingExtraItems.length
    ? existingExtraItems
    : [{ description: "", quantity: 1, unit: "Trip", rate: "" }];

  function addExtraItem(item = {}) {
    const row = document.createElement("div");
    row.className = "invoice-extra-row";
    const description = document.createElement("input");
    description.placeholder = "Description";
    description.maxLength = 100;
    description.value = item.description || "";
    description.setAttribute("aria-label", "Extra item description");
    const quantity = document.createElement("input");
    quantity.type = "number";
    quantity.min = "0.01";
    quantity.max = "20000";
    quantity.step = "0.01";
    quantity.placeholder = "Qty";
    quantity.value = item.quantity ?? "1";
    quantity.setAttribute("aria-label", "Extra item quantity");
    const unit = document.createElement("input");
    unit.placeholder = "Unit";
    unit.maxLength = 20;
    unit.value = item.unit || "Trip";
    unit.setAttribute("aria-label", "Extra item unit");
    const rate = document.createElement("input");
    rate.type = "number";
    rate.min = "0";
    rate.max = "1000000";
    rate.step = "0.01";
    rate.placeholder = "Rate (₹)";
    rate.value = item.rate ?? "";
    rate.setAttribute("aria-label", "Extra item rate");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => {
      row.remove();
      updatePreview();
    });
    for (const input of [description, quantity, unit, rate]) input.addEventListener("input", updatePreview);
    row.append(description, quantity, unit, rate, remove);
    extraItems.append(row);
  }

  initialExtraItems.slice(0, 3).forEach(addExtraItem);
  form.append(extraItems);
  const addItemButton = document.createElement("button");
  addItemButton.type = "button";
  addItemButton.className = "invoice-add-item";
  addItemButton.textContent = "＋ Add another bill item";
  addItemButton.addEventListener("click", () => {
    if (extraItems.children.length < 3) addExtraItem();
    addItemButton.disabled = extraItems.children.length >= 3;
  });
  form.append(addItemButton);

  const calculateDistance = document.createElement("button");
  calculateDistance.type = "button";
  calculateDistance.className = "invoice-distance-button";
  calculateDistance.textContent = "Calculate road distance";

  const actionBar = document.createElement("div");
  actionBar.className = "invoice-actions";
  const preview = addText(actionBar, "p", "");
  preview.className = "invoice-preview";
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.textContent = booking.invoice
    ? "Save bill & download updated PDF"
    : "Save bill, approve & download PDF";
  actionBar.append(calculateDistance, submit);
  const status = addText(actionBar, "p", "");
  form.insertBefore(actionBar, roundTripLabel.nextSibling);

  function updatePreview() {
    addItemButton.disabled = extraItems.children.length >= 3;
    const rate = Number(rateInput.value);
    const tolls = Number(tollInput.value);
    const oneWay = Number(distanceInput.value);
    const taxRate = Number(gstInput.value);
    if (!Number.isFinite(oneWay) || oneWay <= 0) {
      preview.textContent = "Enter the one-way distance or calculate it from the route.";
      submit.disabled = true;
      return;
    }
    if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(tolls) || tolls < 0 ||
      !Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
      preview.textContent = "Enter valid rate, toll and GST values.";
      submit.disabled = true;
      return;
    }

    const billedDistance = oneWay * (roundTrip.checked ? 2 : 1);
    if (billedDistance > 20000) {
      preview.textContent = "Billed distance cannot exceed 20,000 km.";
      submit.disabled = true;
      return;
    }
    let subtotal = Math.round((billedDistance * rate + tolls + Number.EPSILON) * 100) / 100;
    const additionalItems = [];
    for (const row of extraItems.children) {
      const [description, quantity, unit, itemRate] = Array.from(row.querySelectorAll("input"));
      if (description.value || itemRate.value) {
        const qty = Number(quantity.value);
        const price = Number(itemRate.value);
        if (!description.value.trim() || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
          preview.textContent = "Complete each extra item description, quantity and rate.";
          submit.disabled = true;
          return;
        }
        additionalItems.push({ description: description.value.trim(), quantity: qty, unit: unit.value.trim(), rate: price });
        subtotal += qty * price;
      }
    }
    subtotal = Math.round((subtotal + Number.EPSILON) * 100) / 100;
    const tax = Math.round((subtotal * taxRate / 100 + Number.EPSILON) * 100) / 100;
    const total = Math.round((subtotal + tax + Number.EPSILON) * 100) / 100;
    const advance = Number(advanceInput.value);
    if (!Number.isFinite(advance) || advance < 0 || advance > total) {
      preview.textContent = "Advance must be between ₹0 and the calculated invoice total.";
      submit.disabled = true;
      return;
    }
    const format = (amount) => amount.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    preview.textContent = `${format(billedDistance)} billed km · taxable ₹${format(subtotal)} · GST ₹${format(tax)} · total ₹${format(total)}.`;
    submit.disabled = total < 1 || total > 100000000 || rate > 1000000 || tolls > 100000000 || additionalItems.length > 3;
  }

  for (const input of [distanceInput, rateInput, tollInput, gstInput, advanceInput]) {
    input.addEventListener("input", updatePreview);
  }
  roundTrip.addEventListener("change", updatePreview);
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
      distanceInput.value = String(result.distanceKm);
      status.textContent = "";
      updatePreview();
    } catch (error) {
      status.textContent = error.message || "Unable to calculate the road distance.";
      status.className = "error";
    } finally {
      calculateDistance.disabled = false;
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    status.textContent = "";
    submit.disabled = true;
    try {
      const additionalItems = Array.from(extraItems.children).flatMap((row) => {
        const [description, quantity, unit, rate] = Array.from(row.querySelectorAll("input"));
        if (!description.value && !rate.value) return [];
        return [{
          description: description.value,
          quantity: Number(quantity.value),
          unit: unit.value,
          rate: Number(rate.value),
        }];
      });
      const response = await adminFetch(`/api/admin/bookings/${encodeURIComponent(booking._id)}/invoice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          distanceKm: Number(distanceInput.value) * (roundTrip.checked ? 2 : 1),
          ratePerKm: Number(rateInput.value),
          tollCharges: Number(tollInput.value),
          advanceAmount: Number(advanceInput.value),
          gstRate: Number(gstInput.value),
          roundTrip: roundTrip.checked,
          carNumber: carInput.value,
          placeOfSupply: supplyInput.value,
          bankName: bankNameInput.value,
          bankAccountName: bankAccountNameInput.value,
          bankAccountNumber: bankAccountNumberInput.value,
          bankBranch: bankBranchInput.value,
          bankIfsc: bankIfscInput.value,
          upiId: upiIdInput.value,
          transactionId: transactionIdInput.value,
          additionalItems,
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
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = booking.invoice
        ? "Bill changes saved. The updated invoice is downloading."
        : "Invoice approved. The PDF is downloading.";
      status.className = "success";
      await loadBookings();
    } catch (error) {
      status.textContent = error.message || "Unable to generate the invoice.";
      status.className = "error";
      submit.disabled = false;
    }
  });

  card.append(form);
  updatePreview();
  return card;
}

function renderVisibleBookings() {
  const query = bookingSearch.value.trim().toLowerCase();
  const status = bookingFilter.value;
  const visibleBookings = allBookings.filter((booking) => {
    const matchesStatus = status === "all" ||
      (status === "approved" ? Boolean(booking.invoice) : !booking.invoice);
    const matchesQuery = !query ||
      booking.fullName.toLowerCase().includes(query) ||
      (booking.companyName || "").toLowerCase().includes(query) ||
      (booking.customerGstin || "").toLowerCase().includes(query) ||
      booking.bookingCode.toLowerCase().includes(query) ||
      booking.phone.toLowerCase().includes(query);
    return matchesStatus && matchesQuery;
  });
  adminBookings.replaceChildren();
  if (!visibleBookings.length) {
    const message = status === "pending" && !query
      ? "No bookings are waiting for an invoice."
      : status === "approved" && !query
        ? "No approved invoices yet."
        : "No bookings match your search.";
    addText(adminBookings, "p", message, "admin-empty-state");
    return;
  }
  for (const booking of visibleBookings) adminBookings.append(renderBooking(booking));
}

function updateSummary() {
  document.querySelector("#total-bookings").textContent = String(allBookings.length);
  document.querySelector("#pending-bookings").textContent = String(allBookings.filter((booking) => !booking.invoice).length);
  document.querySelector("#approved-bookings").textContent = String(allBookings.filter((booking) => Boolean(booking.invoice)).length);
}

function showLogin(message = "") {
  loginCard.hidden = false;
  adminWorkspace.hidden = true;
  adminActions.hidden = true;
  loginMessage.textContent = message;
  loginMessage.className = message ? "error" : "";
  document.querySelector("#admin-token").focus();
}

async function loadBookings() {
  adminMessage.textContent = "Loading booking requests…";
  adminMessage.className = "admin-status";
  const response = await adminFetch("/api/admin/bookings");
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401) sessionStorage.removeItem(adminTokenKey);
    throw new Error(result.error || "Unable to load booking requests.");
  }
  allBookings = result.bookings;
  updateSummary();
  renderVisibleBookings();
  adminMessage.textContent = `Showing ${allBookings.length} booking request(s).`;
  adminMessage.className = "admin-status success";
  loginCard.hidden = true;
  adminWorkspace.hidden = false;
  adminActions.hidden = false;
}

adminLogin.addEventListener("submit", async (event) => {
  event.preventDefault();
  const tokenInput = document.querySelector("#admin-token");
  const submit = document.querySelector("#admin-login-submit");
  sessionStorage.setItem(adminTokenKey, tokenInput.value);
  tokenInput.value = "";
  submit.disabled = true;
  loginMessage.textContent = "Checking access…";
  loginMessage.className = "";
  try {
    await loadBookings();
    loginMessage.textContent = "";
  } catch (error) {
    sessionStorage.removeItem(adminTokenKey);
    loginMessage.textContent = error.message || "Sign-in failed.";
    loginMessage.className = "error";
  } finally {
    submit.disabled = false;
  }
});

document.querySelector("#refresh-bookings").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await loadBookings();
  } catch (error) {
    adminMessage.textContent = error.message || "Unable to refresh booking requests.";
    adminMessage.className = "admin-status error";
    if (!sessionStorage.getItem(adminTokenKey)) showLogin("Your session expired. Sign in again.");
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#admin-sign-out").addEventListener("click", () => {
  sessionStorage.removeItem(adminTokenKey);
  allBookings = [];
  for (const url of manualBillObjectUrls) URL.revokeObjectURL(url);
  manualBillObjectUrls = [];
  manualBillDownloads.replaceChildren();
  adminBookings.replaceChildren();
  adminMessage.textContent = "";
  showLogin("You have signed out.");
});

bookingFilter.addEventListener("change", renderVisibleBookings);
bookingSearch.addEventListener("input", renderVisibleBookings);

if (sessionStorage.getItem(adminTokenKey)) {
  loadBookings().catch((error) => {
    sessionStorage.removeItem(adminTokenKey);
    showLogin(error.message || "Please sign in to continue.");
  });
}
