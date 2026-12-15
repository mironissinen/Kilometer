let data = null;
let currentView = "overview";
let searchTerm = "";

const page = document.querySelector("#page-content");
const modalRoot = document.querySelector("#modal-root");
const labels = { overview: "Overview", quotes: "Quoting", vehicles: "Vehicles", contracts: "Contracts", customers: "Customers", suppliers: "Suppliers", formulas: "Formulas" };
const plurals = { quotes: "quotes", vehicles: "vehicles", contracts: "contracts", customers: "customers", suppliers: "suppliers", formulas: "formulas" };

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
  return result;
}

async function refreshData() {
  data = await apiRequest("/api/data");
  render();
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function statusClass(status) {
  return `status-${String(status).toLowerCase().replace(/\s+/g, "-")}`;
}

function money(value) {
  return new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value) || 0);
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timeout);
  showToast.timeout = setTimeout(() => toast.classList.remove("show"), 2600);
}

function setView(view, initialSearch = "") {
  currentView = view;
  searchTerm = initialSearch;
  document.querySelectorAll(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.view === view));
  document.querySelector("#breadcrumb-current").textContent = labels[view];
  render();
}

function heading(title, subtitle, actionText, action = "") {
  return `<div class="page-heading"><div><p class="eyebrow">MONDAY, 15 DECEMBER 2026</p><h1>${title}</h1><p class="heading-subtitle">${subtitle}</p></div>${actionText ? `<button class="primary-button" data-action="${action}"><span class="button-plus">＋</span>${actionText}</button>` : ""}</div>`;
}

function statusPill(status) {
  return `<span class="status ${statusClass(status)}">${escapeHtml(status)}</span>`;
}

function breakdownMarkup(breakdown) {
  const { components } = breakdown;
  return `<div class="breakdown-lines">
    <div><span>Depreciation</span><strong>${money(components.depreciation)}</strong></div>
    <div><span>Finance charge</span><strong>${money(components.financeCharge)}</strong></div>
    <div><span>Service fee</span><strong>${money(components.serviceFee)}</strong></div>
    <div><span>Margin</span><strong>${money(components.margin)}</strong></div>
    <div><span>VAT</span><strong>${money(components.vat)}</strong></div>
    <div class="breakdown-subtotal"><span>Pre-tax subtotal</span><strong>${money(breakdown.subtotal)}</strong></div>
    <div class="breakdown-total"><span>Total monthly lease</span><strong>${money(breakdown.monthlyTotal)}</strong></div>
  </div>`;
}

function quoteBreakdown(q) {
  return q.breakdown ? `<details class="quote-breakdown"><summary>Breakdown</summary><div class="breakdown-popover">${breakdownMarkup(q.breakdown)}</div></details>` : "";
}

function quoteHasContract(quoteId) {
  return data.contracts.some((contract) => contract.quoteId === quoteId && ["Active", "Scheduled"].includes(contract.status));
}

function normalizedModel(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function compatibleVehicles(quote) {
  const customer = data.customers.find((item) => item.name.toLowerCase() === quote.customer.toLowerCase());
  if (!customer) return [];
  return data.vehicles.filter((vehicle) =>
    vehicle.customerId === customer.id
    && vehicle.status === "Available"
    && normalizedModel(`${vehicle.make} ${vehicle.model}`) === normalizedModel(quote.vehicle)
    && !data.contracts.some((contract) => contract.vehicleId === vehicle.id && ["Active", "Scheduled"].includes(contract.status)),
  );
}

function quoteCanCreateContract(quote) {
  return quote.status === "Approved" && !quoteHasContract(quote.id) && compatibleVehicles(quote).length > 0;
}

function quoteRows(quotes) {
  return quotes.map((q) => `<tr>
    <td><span class="table-name">${escapeHtml(q.id)}</span><div class="table-sub">${escapeHtml(q.date || "Today")}</div></td>
    <td><span class="table-name">${escapeHtml(q.customer)}</span></td>
    <td><div class="vehicle-cell"><span class="vehicle-emoji">🚘</span><span>${escapeHtml(q.vehicle)}</span></div></td>
    <td>${escapeHtml(q.term)}</td><td><span class="table-name">${money(q.monthly)}</span><div class="table-sub">per month</div>${quoteBreakdown(q)}</td><td>${statusPill(q.status)}</td>
    <td><div class="row-actions">${quoteCanCreateContract(q) ? `<button class="row-action" title="Create contract from quote" data-action="create-contract" data-quote-id="${escapeHtml(q.id)}">▣</button>` : ""}<button class="row-action" title="Edit quote" data-action="edit" data-type="quotes" data-id="${escapeHtml(q.id)}">✎</button><button class="row-action" title="Delete quote" data-action="delete" data-type="quotes" data-id="${escapeHtml(q.id)}">×</button></div></td>
  </tr>`).join("");
}

function recentQuoteRows(quotes) {
  return quotes.map((q) => `<tr>
    <td><span class="table-name">${escapeHtml(q.id)}</span><div class="table-sub">${escapeHtml(q.date || "Today")}</div></td>
    <td><span class="table-name">${escapeHtml(q.customer)}</span></td>
    <td><div class="vehicle-cell"><span class="vehicle-emoji">🚘</span><span>${escapeHtml(q.vehicle)}</span></div></td>
    <td>${money(q.monthly)}<span class="table-sub"> / month</span></td><td>${statusPill(q.status)}</td>
  </tr>`).join("");
}

function recordRows(type, records) {
  return records.map((r) => {
    if (type === "contracts") {
      const quote = data.quotes.find((item) => item.id === r.quoteId);
      return `<tr><td><span class="table-name">${escapeHtml(r.id)}</span><div class="table-sub">${escapeHtml(r.quoteId)}</div></td><td><span class="table-name">${escapeHtml(r.customer)}</span></td><td><span class="table-name">${escapeHtml(r.vehicle)}</span><div class="table-sub">${escapeHtml(r.registration)}</div></td><td>${quote ? escapeHtml(quote.term) : `${Number(r.termMonths)} months`}<div class="table-sub">${escapeHtml(r.startDate)} – ${escapeHtml(r.endDate)}</div></td><td><span class="table-name">${money(r.monthly)}</span><div class="table-sub">per month</div></td><td><select class="contract-status" aria-label="Contract status" data-contract-status="${escapeHtml(r.id)}">${["Active", "Scheduled", "Ended", "Cancelled"].map((status) => `<option value="${status}" ${status === r.status ? "selected" : ""}>${status}</option>`).join("")}</select></td><td>${["Ended", "Cancelled"].includes(r.status) ? `<div class="row-actions"><button class="row-action" title="Delete contract" data-action="delete" data-type="contracts" data-id="${escapeHtml(r.id)}">×</button></div>` : ""}</td></tr>`;
    }
    if (type === "vehicles") {
      const customer = data.customers.find((item) => item.id === r.customerId);
      const supplier = data.suppliers.find((item) => item.id === r.supplierId);
      return `<tr><td><span class="table-name">${escapeHtml(r.make)} ${escapeHtml(r.model)}</span><div class="table-sub">${escapeHtml(r.id)} · ${Number(r.year)}</div></td><td>${escapeHtml(r.registration)}</td><td>${escapeHtml(customer?.name || "Unassigned")}</td><td>${escapeHtml(supplier?.name || "—")}</td><td>${statusPill(r.status)}</td><td><div class="row-actions"><button class="row-action" title="Edit vehicle" data-action="edit" data-type="vehicles" data-id="${escapeHtml(r.id)}">✎</button><button class="row-action" title="Delete vehicle" data-action="delete" data-type="vehicles" data-id="${escapeHtml(r.id)}">×</button></div></td></tr>`;
    }
    if (type === "customers" || type === "suppliers") {
      const vehicleCount = type === "customers"
        ? `<button class="text-button" data-customer-vehicles="${escapeHtml(r.id)}" title="View this customer's vehicles">${Number(r.vehicles) || 0} vehicles →</button>`
        : Number(r.vehicles) || 0;
      return `<tr><td><span class="table-name">${escapeHtml(r.name)}</span><div class="table-sub">${escapeHtml(r.id)}</div></td><td>${escapeHtml(r.contact)}</td><td>${escapeHtml(r.email)}</td><td>${vehicleCount}</td><td>${statusPill(r.status)}</td><td><div class="row-actions"><button class="row-action" title="Edit" data-action="edit" data-type="${type}" data-id="${escapeHtml(r.id)}">✎</button><button class="row-action" title="Delete" data-action="delete" data-type="${type}" data-id="${escapeHtml(r.id)}">×</button></div></td></tr>`;
    }
    return `<article class="formula-card"><div class="formula-top"><span class="formula-icon">ƒ</span><span class="row-actions"><button class="row-action" title="Edit formula" data-action="edit" data-type="formulas" data-id="${escapeHtml(r.id)}">✎</button><button class="row-action" title="Delete formula" data-action="delete" data-type="formulas" data-id="${escapeHtml(r.id)}">×</button></span></div><h3 class="formula-name">${escapeHtml(r.name)}</h3><p class="formula-description">${escapeHtml(r.description)}</p><div class="formula-expression">${escapeHtml(r.expression)}</div><div class="formula-meta">${escapeHtml(r.category)} · ${escapeHtml(r.updated || "Just now")}</div></article>`;
  }).join("");
}

function tablePanel(type, records) {
  const headers = type === "quotes"
    ? ["QUOTE", "CUSTOMER", "VEHICLE", "TERM", "MONTHLY", "STATUS", ""]
    : type === "vehicles"
      ? ["VEHICLE", "REGISTRATION", "CUSTOMER", "SUPPLIER", "STATUS", ""]
      : type === "contracts"
        ? ["CONTRACT / QUOTE", "CUSTOMER", "VEHICLE", "TERM", "MONTHLY", "STATUS", ""]
    : ["NAME", "CONTACT", "EMAIL", "VEHICLES", "STATUS", ""];
  const rows = type === "quotes" ? quoteRows(records) : recordRows(type, records);
  return `<div class="panel table-panel"><div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows || `<tr><td colspan="${headers.length}"><div class="empty-state"><strong>Nothing here yet</strong>Add a ${type.slice(0, -1)} to get started.</div></td></tr>`}</tbody></table></div><div class="table-footer"><span>Showing ${records.length} ${plurals[type]}</span><span>Shared JSON data · Syncing</span></div></div>`;
}

function filtered(type) {
  const rows = data[type];
  if (!searchTerm) return rows;
  const term = searchTerm.toLowerCase();
  return rows.filter((row) => {
    const searchable = type === "vehicles"
      ? { ...row, customerName: data.customers.find((customer) => customer.id === row.customerId)?.name, supplierName: data.suppliers.find((supplier) => supplier.id === row.supplierId)?.name }
      : row;
    return Object.values(searchable).some((value) => String(value).toLowerCase().includes(term));
  });
}

function listView(type) {
  const config = {
    quotes: ["Quote pipeline", "Build and track vehicle lease proposals across your fleet.", "New quote"],
    vehicles: ["Vehicle registry", "Track leased vehicles, registrations, customers, and suppliers.", "Add vehicle"],
    contracts: ["Lease contracts", "Turn approved quotes into vehicle-linked contracts and track their lifecycle.", "New contract"],
    customers: ["Customer directory", "Keep customer contacts and active fleet details in one place.", "Add customer"],
    suppliers: ["Supplier directory", "Manage vehicle partners and supplier relationships.", "Add supplier"],
    formulas: ["Pricing formulas", "A transparent home for the logic behind every quote.", "Add formula"],
  }[type];
  const records = filtered(type);
  const buttonAction = type === "quotes" ? "create-quote" : `create-${type.slice(0, -1)}`;
  const searchPlaceholder = { quotes: "Search quotes, customers, vehicles...", vehicles: "Search models, registrations, customers...", contracts: "Search contracts, quotes, customers, vehicles...", customers: "Search customers...", suppliers: "Search suppliers...", formulas: "Search formulas..." }[type];
  const content = type === "formulas"
    ? `<div class="formula-grid">${recordRows(type, records) || `<div class="empty-state"><strong>No formulas yet</strong>Add a formula to get started.</div>`}</div>`
    : tablePanel(type, records);
  return `${heading(config[0], config[1], config[2], buttonAction)}<div class="list-toolbar"><label class="search-box"><span>⌕</span><input id="search-input" type="search" placeholder="${searchPlaceholder}" value="${escapeHtml(searchTerm)}"></label><button class="secondary-button" data-action="export" data-type="${type}">↓ Export</button></div>${content}`;
}

function overview() {
  const activeQuotes = data.quotes.filter((q) => !["Declined"].includes(q.status)).length;
  const approved = data.quotes.filter((q) => q.status === "Approved").length;
  const monthly = data.quotes.reduce((sum, q) => sum + (Number(q.monthly) || 0), 0);
  const recent = [...data.quotes].slice(0, 4);
  return `${heading("Good morning, Alex", "Here’s what’s happening across your leasing workspace.", "Create a quote", "create-quote")}
    <div class="stats-grid">
      <article class="stat-card"><div class="stat-label">Active quotes <span class="stat-icon">▤</span></div><div class="stat-value">${activeQuotes}</div><div class="stat-foot"><span class="positive">+2</span> from last month</div></article>
      <article class="stat-card"><div class="stat-label">Customers <span class="stat-icon">♙</span></div><div class="stat-value">${data.customers.length}</div><div class="stat-foot"><span class="positive">+1</span> new this month</div></article>
      <article class="stat-card"><div class="stat-label">Vehicles in fleet <span class="stat-icon">⌁</span></div><div class="stat-value">${data.vehicles.filter((vehicle) => vehicle.status !== "Returned").length}</div><div class="stat-foot">Linked to customer records</div></article>
      <article class="stat-card"><div class="stat-label">Quoted monthly value <span class="stat-icon">€</span></div><div class="stat-value">${money(monthly)}</div><div class="stat-foot"><span class="positive">${approved} approved</span> quotes</div></article>
    </div>
    <div class="overview-grid">
      <section class="panel"><div class="panel-header"><div><h2 class="panel-title">Recent quotes</h2><p class="panel-subtitle">A snapshot of your latest proposals</p></div><button class="text-button" data-view-link="quotes">View all →</button></div><div class="table-wrap"><table><thead><tr><th>QUOTE</th><th>CUSTOMER</th><th>VEHICLE</th><th>MONTHLY</th><th>STATUS</th></tr></thead><tbody>${recentQuoteRows(recent)}</tbody></table></div></section>
      <section class="panel chart-panel"><div class="panel-header"><div><h2 class="panel-title">Quote activity</h2><p class="panel-subtitle">Quotes created over the last 7 months</p></div><span class="chart-legend"><span><i class="legend-dot"></i>Quotes</span></span></div><div class="panel-body"><div class="chart">${[38,55,47,68,58,82,72].map((h,i)=>`<div class="chart-column"><span class="bar" style="height:${Math.max(14,h-18)}%"></span><span class="bar dark" style="height:${h}%"></span></div>`).join("")}</div><div class="chart-labels"><span>Jun</span><span>Jul</span><span>Aug</span><span>Sep</span><span>Oct</span><span>Nov</span><span>Dec</span></div></div></section>
      <section class="panel"><div class="panel-header"><div><h2 class="panel-title">Quote pipeline</h2><p class="panel-subtitle">By current status</p></div></div><div class="pipeline-list">${["Approved","Review","Pending","Draft"].map((status) => {const count=data.quotes.filter((q)=>q.status===status).length; const width=data.quotes.length?Math.max(5,count/data.quotes.length*100):0; return `<div><div class="pipeline-row"><span>${status}</span><strong>${count}</strong></div><div class="pipeline-track"><div class="pipeline-fill" style="width:${width}%"></div></div></div>`}).join("")}</div></section>
      <section class="panel"><div class="panel-header"><div><h2 class="panel-title">Workspace activity</h2><p class="panel-subtitle">Your demo workspace at a glance</p></div><span class="status status-active">Live</span></div><div class="panel-body"><div class="activity-list"><div class="activity-item"><span class="activity-avatar">AM</span><div class="activity-copy"><strong>Alex Morgan</strong> created a new quote<small>QT-1048 · Today, 9:41 am</small></div></div><div class="activity-item"><span class="activity-avatar">JP</span><div class="activity-copy"><strong>Jamie Park</strong> customer profile updated<small>Apex Studio · Yesterday</small></div></div><div class="activity-item"><span class="activity-avatar">ER</span><div class="activity-copy"><strong>Elliot Reed</strong> quote approved<small>QT-1047 · 14 Dec 2026</small></div></div></div></div></section>
    </div>`;
}

function render() {
  if (!data) return;
  document.querySelector("#nav-quotes").textContent = data.quotes.length;
  document.querySelector("#nav-vehicles").textContent = data.vehicles.length;
  document.querySelector("#nav-contracts").textContent = data.contracts.length;
  page.innerHTML = currentView === "overview" ? overview() : listView(currentView);
}

const fieldSets = {
  quotes: [
    ["customer", "Customer", "text", "Company name"],
    ["vehicle", "Vehicle", "text", "Vehicle model"],
    ["vehiclePrice", "Vehicle price (€)", "number", "49000", 49000],
    ["deposit", "Deposit (€)", "number", "6000", 6000],
    ["residualValue", "Residual value (€)", "number", "24500", 24500],
    ["termMonths", "Lease term", "select", [["24", "24 months"], ["36", "36 months"], ["48", "48 months"], ["60", "60 months"]], "48"],
    ["annualInterestRatePercent", "Annual interest rate (%)", "number", "4.5", 4.5],
    ["monthlyServiceFee", "Monthly service fee (€)", "number", "35", 35],
    ["marginPercent", "Margin (%)", "number", "7", 7],
    ["taxRatePercent", "VAT rate (%)", "number", "20", 20],
    ["status", "Status", "select", ["Draft", "Pending", "Review", "Approved", "Declined"]],
  ],
  customers: [
    ["name", "Company name", "text", "Company Ltd"], ["contact", "Primary contact", "text", "Jamie Park"], ["email", "Email address", "email", "name@company.com"], ["status", "Status", "select", ["Active", "Inactive"]],
  ],
  suppliers: [
    ["name", "Supplier name", "text", "Supplier Ltd"], ["contact", "Primary contact", "text", "Rory Bennett"], ["email", "Email address", "email", "name@supplier.com"], ["vehicles", "Vehicles available", "number", "10"], ["status", "Status", "select", ["Active", "Inactive"]],
  ],
  formulas: [
    ["name", "Formula name", "text", "New formula"], ["category", "Category", "select", ["Pricing", "Vehicle", "Fees", "Risk"]], ["expression", "Expression", "text", "Base rental + fees"], ["description", "Description", "text", "What this formula calculates"],
  ],
  vehicles: [
    ["make", "Make", "text", "Volvo"],
    ["model", "Model", "text", "XC60 Recharge"],
    ["year", "Year", "number", "2025", 2025],
    ["registration", "Registration", "text", "ABC-123"],
    ["customerId", "Customer", "select", []],
    ["supplierId", "Supplier", "select", []],
    ["status", "Status", "select", ["Leased", "Available", "Maintenance", "Returned"]],
  ],
};

function openForm(type, id = "") {
  const existing = data[type].find((row) => row.id === id);
  const title = existing ? `Edit ${type.slice(0, -1)}` : `New ${type.slice(0, -1)}`;
  const fields = fieldSets[type].map(([key, label, kind, value, defaultValue]) => {
    let options = value;
    if (key === "customerId") options = [["", "Select customer"], ...data.customers.map((customer) => [customer.id, customer.name])];
    if (key === "supplierId") options = [["", "No supplier"], ...data.suppliers.map((supplier) => [supplier.id, supplier.name])];
    const firstOption = kind === "select" ? (Array.isArray(options[0]) ? options[0][0] : options[0]) : "";
    const currentValue = String(existing?.[key] ?? defaultValue ?? firstOption);
    const control = kind === "select"
      ? `<select name="${key}" ${key === "customerId" ? "required" : ""}>${options.map((option) => { const [optionValue, optionLabel] = Array.isArray(option) ? option : [option, option]; return `<option value="${escapeHtml(optionValue)}" ${currentValue === String(optionValue) ? "selected" : ""}>${escapeHtml(optionLabel)}</option>`; }).join("")}</select>`
      : `<input name="${key}" type="${kind}" value="${escapeHtml(currentValue)}" placeholder="${escapeHtml(value)}" ${kind === "number" ? 'min="0" step="0.01"' : ""} required>`;
    return `<div class="field ${key === "expression" || key === "description" ? "full" : ""}"><label for="field-${key}">${label}</label>${control.replace(`name="${key}"`, `id="field-${key}" name="${key}"`)}</div>`;
  }).join("");
  const preview = type === "quotes" ? `<section class="quote-preview full" id="quote-breakdown-preview"><p class="preview-loading">Enter lease details to calculate monthly components.</p></section>` : "";
  modalRoot.innerHTML = `<div class="modal-backdrop" data-action="dismiss-modal"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><header class="modal-header"><div><h2 id="modal-title">${title}</h2><p>Prices and the calculated breakdown are shown in EUR.</p></div><button class="modal-close" data-action="close-modal" aria-label="Close">×</button></header><form class="modal-form" id="record-form" data-type="${type}" data-id="${escapeHtml(id)}"><div class="form-grid">${fields}${preview}</div><div class="modal-actions"><button type="button" class="secondary-button" data-action="close-modal">Cancel</button><button class="primary-button" type="submit">${existing ? "Save changes" : `Create ${type.slice(0, -1)}`}</button></div></form></section></div>`;
  modalRoot.querySelector("input")?.focus();
  if (type === "quotes") void updateQuotePreview(modalRoot.querySelector("#record-form"));
}

function contractVehicleOptions(quoteId) {
  const quote = data.quotes.find((item) => item.id === quoteId);
  if (!quote) return [];
  return compatibleVehicles(quote);
}

function updateContractPreview(form) {
  const quote = data.quotes.find((item) => item.id === form.elements.quoteId.value);
  const preview = form.querySelector("#contract-quote-preview");
  if (!quote || !preview) return;
  preview.innerHTML = `<div class="contract-preview-heading"><strong>${escapeHtml(quote.customer)} · ${escapeHtml(quote.vehicle)}</strong><span>${escapeHtml(quote.term)} · ${money(quote.monthly)} / month</span></div>${quote.breakdown ? breakdownMarkup(quote.breakdown) : ""}`;
}

function openContractForm(quoteId = "") {
  const eligibleQuotes = data.quotes.filter(quoteCanCreateContract);
  const selectedQuote = eligibleQuotes.find((quote) => quote.id === quoteId) || eligibleQuotes[0];
  const quoteOptions = eligibleQuotes.map((quote) => `<option value="${escapeHtml(quote.id)}" ${quote.id === selectedQuote?.id ? "selected" : ""}>${escapeHtml(quote.id)} · ${escapeHtml(quote.customer)} · ${escapeHtml(quote.vehicle)}</option>`).join("");
  const vehicles = selectedQuote ? contractVehicleOptions(selectedQuote.id) : [];
  const vehicleOptions = vehicles.map((vehicle) => `<option value="${escapeHtml(vehicle.id)}">${escapeHtml(vehicle.id)} · ${escapeHtml(vehicle.registration)} · ${escapeHtml(vehicle.make)} ${escapeHtml(vehicle.model)}</option>`).join("");
  const noQuotes = eligibleQuotes.length === 0;
  modalRoot.innerHTML = `<div class="modal-backdrop" data-action="dismiss-modal"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><header class="modal-header"><div><h2 id="modal-title">New contract</h2><p>Contracts inherit pricing and term from an approved quote.</p></div><button class="modal-close" data-action="close-modal" aria-label="Close">×</button></header><form class="modal-form" id="record-form" data-type="contracts"><div class="form-grid">${noQuotes
    ? `<div class="empty-state full"><strong>No quotes ready for a contract</strong>Approve a quote with a matching available vehicle to continue.</div>`
    : `<div class="field full"><label for="field-quoteId">Approved quote</label><select id="field-quoteId" name="quoteId" required>${quoteOptions}</select></div><div class="field full"><label for="field-vehicleId">Assigned vehicle</label><select id="field-vehicleId" name="vehicleId" required>${vehicleOptions}</select></div><div class="field"><label for="field-startDate">Contract start date</label><input id="field-startDate" name="startDate" type="date" value="${new Date().toISOString().slice(0, 10)}" required></div><section class="quote-preview" id="contract-quote-preview"></section>`}</div><div class="modal-actions"><button type="button" class="secondary-button" data-action="close-modal">Close</button>${noQuotes ? "" : `<button class="primary-button" type="submit">Create contract</button>`}</div></form></section></div>`;
  if (selectedQuote) updateContractPreview(modalRoot.querySelector("#record-form"));
  modalRoot.querySelector("select")?.focus();
}

let previewSequence = 0;
async function updateQuotePreview(form) {
  const preview = form.querySelector("#quote-breakdown-preview");
  if (!preview) return;
  const sequence = ++previewSequence;
  const values = Object.fromEntries(new FormData(form).entries());
  for (const key of ["vehiclePrice", "deposit", "residualValue", "termMonths", "annualInterestRatePercent", "monthlyServiceFee", "marginPercent", "taxRatePercent"]) {
    values[key] = Number(values[key]);
  }
  if (!values.vehiclePrice || !values.termMonths) {
    preview.innerHTML = `<p class="preview-loading">Enter a vehicle price and lease term to calculate the breakdown.</p>`;
    return;
  }
  preview.innerHTML = `<p class="preview-loading">Calculating monthly components…</p>`;
  try {
    const breakdown = await apiRequest("/api/calculate-lease", { method: "POST", body: JSON.stringify(values) });
    if (sequence !== previewSequence || !preview.isConnected) return;
    preview.innerHTML = breakdownMarkup(breakdown);
  } catch (error) {
    if (sequence !== previewSequence || !preview.isConnected) return;
    preview.innerHTML = `<p class="preview-error">${escapeHtml(error.message)}</p>`;
  }
}

async function saveForm(form) {
  const type = form.dataset.type;
  const id = form.dataset.id;
  const item = Object.fromEntries(new FormData(form).entries());
  try {
    const existing = Boolean(id);
    await apiRequest(existing ? `/api/${type}/${encodeURIComponent(id)}` : `/api/${type}`, {
      method: existing ? "PUT" : "POST",
      body: JSON.stringify(item),
    });
    modalRoot.innerHTML = "";
    await refreshData();
    showToast(existing ? "Changes saved." : `${type.slice(0, -1)} created.`);
  } catch (error) {
    console.error("Could not save record.", error);
    showToast(error.message);
  }
}

async function deleteRecord(type, id) {
  const record = data[type].find((item) => item.id === id);
  if (!record || !window.confirm(`Delete "${record.name || record.id}"? This cannot be undone.`)) return;
  try {
    await apiRequest(`/api/${type}/${encodeURIComponent(id)}`, { method: "DELETE" });
    await refreshData();
    showToast("Record deleted.");
  } catch (error) {
    console.error("Could not delete record.", error);
    showToast(error.message);
  }
}

function exportCsv(type) {
  const rows = data[type];
  if (!rows.length) return showToast("There are no records to export.");
  const keys = Object.keys(rows[0]);
  const csv = [keys.join(","), ...rows.map((row) => keys.map((key) => `"${String(row[key] ?? "").replaceAll('"', '""')}"`).join(","))].join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  link.download = `grud-${type}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
  showToast("CSV export downloaded.");
}

document.addEventListener("click", (event) => {
  const customerVehicles = event.target.closest("[data-customer-vehicles]");
  if (customerVehicles) {
    const customer = data.customers.find((item) => item.id === customerVehicles.dataset.customerVehicles);
    if (customer) return setView("vehicles", customer.name);
  }
  const nav = event.target.closest("[data-view]");
  if (nav) return setView(nav.dataset.view);
  const viewLink = event.target.closest("[data-view-link]");
  if (viewLink) return setView(viewLink.dataset.viewLink);
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const { action, type, id } = button.dataset;
  if (action === "create-quote") return openForm("quotes");
  if (action === "create-contract") return openContractForm(button.dataset.quoteId || "");
  if (action.startsWith("create-")) return openForm(`${action.slice(7)}s`);
  if (action === "edit") return openForm(type, id);
  if (action === "delete") return deleteRecord(type, id);
  if (action === "export") return exportCsv(type);
  if (action === "close-modal" || (action === "dismiss-modal" && event.target === button)) modalRoot.innerHTML = "";
});

document.addEventListener("change", async (event) => {
  if (event.target.name === "quoteId" && event.target.form?.dataset.type === "contracts") {
    const form = event.target.form;
    const vehicleSelect = form.elements.vehicleId;
    const vehicles = contractVehicleOptions(event.target.value);
    vehicleSelect.innerHTML = vehicles.map((vehicle) => `<option value="${escapeHtml(vehicle.id)}">${escapeHtml(vehicle.id)} · ${escapeHtml(vehicle.registration)} · ${escapeHtml(vehicle.make)} ${escapeHtml(vehicle.model)}</option>`).join("");
    updateContractPreview(form);
    return;
  }
  const statusControl = event.target.closest("[data-contract-status]");
  if (!statusControl) return;
  try {
    await apiRequest(`/api/contracts/${encodeURIComponent(statusControl.dataset.contractStatus)}`, {
      method: "PUT",
      body: JSON.stringify({ status: statusControl.value }),
    });
    await refreshData();
    showToast("Contract status updated.");
  } catch (error) {
    console.error("Could not update contract status.", error);
    showToast(error.message);
    await refreshData();
  }
});

document.addEventListener("submit", (event) => {
  if (event.target.id !== "record-form") return;
  event.preventDefault();
  void saveForm(event.target);
});

document.addEventListener("input", (event) => {
  if (event.target.form?.id === "record-form" && event.target.form.dataset.type === "quotes") {
    void updateQuotePreview(event.target.form);
    return;
  }
  if (event.target.id !== "search-input") return;
  searchTerm = event.target.value;
  const cursor = event.target.selectionStart;
  render();
  const input = document.querySelector("#search-input");
  input.focus();
  input.setSelectionRange(cursor, cursor);
});

document.querySelector("#reset-button").addEventListener("click", async () => {
  if (!window.confirm("Reset this demo workspace to its sample data?")) return;
  try {
    await apiRequest("/api/reset", { method: "POST" });
    await refreshData();
    showToast("Demo data reset.");
  } catch (error) {
    console.error("Could not reset demo data.", error);
    showToast(error.message);
  }
});
document.querySelector("#help-button").addEventListener("click", () => showToast("Tip: use the left menu to explore and edit each workspace section."));

refreshData().catch((error) => {
  console.error("Could not load demo data.", error);
  page.innerHTML = `<div class="empty-state"><strong>Couldn't load the leasing workspace</strong>${escapeHtml(error.message)}<br>Make sure the Node demo server is running.</div>`;
});

setInterval(async () => {
  if (!data || modalRoot.querySelector(".modal")) return;
  try {
    const latest = await apiRequest("/api/data");
    if (JSON.stringify(latest) !== JSON.stringify(data)) {
      data = latest;
      render();
    }
  } catch (error) {
    console.error("Could not sync shared demo data.", error);
  }
}, 5000);
