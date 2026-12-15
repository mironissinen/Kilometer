const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { calculateLeaseBreakdown } = require("./lease-calculator.cjs");

const dataPath = process.env.GRUD_DATA_FILE || path.join(__dirname, "data.json");
const lockPath = `${dataPath}.lock`;
const collections = ["quotes", "vehicles", "contracts", "customers", "suppliers", "formulas"];
const allowedFields = {
  quotes: ["customer", "vehicle", "vehiclePrice", "deposit", "residualValue", "termMonths", "annualInterestRatePercent", "monthlyServiceFee", "marginPercent", "taxRatePercent", "status"],
  vehicles: ["make", "model", "year", "registration", "customerId", "supplierId", "status"],
  contracts: ["quoteId", "vehicleId", "startDate", "status"],
  customers: ["name", "contact", "email", "status"],
  suppliers: ["name", "contact", "email", "vehicles", "status"],
  formulas: ["name", "category", "expression", "description", "updated"],
};
const requiredFields = {
  quotes: ["customer", "vehicle", "vehiclePrice", "termMonths"],
  vehicles: ["make", "model", "year", "registration", "customerId"],
  contracts: ["quoteId", "vehicleId", "startDate"],
  customers: ["name", "contact", "email"],
  suppliers: ["name", "contact", "email"],
  formulas: ["name", "category", "expression", "description"],
};
const numericFields = new Set([
  "vehiclePrice", "deposit", "residualValue", "termMonths", "annualInterestRatePercent",
  "monthlyServiceFee", "marginPercent", "taxRatePercent", "vehicles", "year",
]);
const initialData = require("./data.json");

function inputError(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function assertCollection(collection) {
  if (!collections.includes(collection)) {
    throw inputError(`Unknown collection "${collection}". Choose ${collections.join(", ")}.`);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function writeData(data) {
  const tempPath = `${dataPath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(tempPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
    await fs.rename(tempPath, dataPath);
  } catch (error) {
    try {
      await fs.unlink(tempPath);
    } catch (cleanupError) {
      if (cleanupError.code !== "ENOENT") throw cleanupError;
    }
    throw error;
  }
}

async function withWriteLock(operation) {
  const deadline = Date.now() + 5000;
  let lock;
  while (!lock) {
    try {
      lock = await fs.open(lockPath, "wx");
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      try {
        const stat = await fs.stat(lockPath);
        if (Date.now() - stat.mtimeMs > 30000) {
          await fs.unlink(lockPath);
          continue;
        }
      } catch (statError) {
        if (statError.code !== "ENOENT") throw statError;
      }
      if (Date.now() >= deadline) throw new Error("Timed out waiting to write demo data.");
      await sleep(25);
    }
  }

  try {
    return await operation();
  } finally {
    await lock.close();
    try {
      await fs.unlink(lockPath);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
}

async function readData() {
  try {
    const raw = await fs.readFile(dataPath, "utf8");
    const data = JSON.parse(raw);
    for (const collection of collections) {
      if (collection === "vehicles" && data[collection] === undefined) {
        data[collection] = [];
        continue;
      }
      if (collection === "contracts" && data[collection] === undefined) {
        data[collection] = [];
        continue;
      }
      if (!Array.isArray(data[collection])) throw new Error(`Invalid data.json: "${collection}" must be an array.`);
    }
    return data;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return withWriteLock(async () => {
      try {
        return JSON.parse(await fs.readFile(dataPath, "utf8"));
      } catch (readError) {
        if (readError.code !== "ENOENT") throw readError;
        await writeData(initialData);
        return structuredClone(initialData);
      }
    });
  }
}

function normalizeFields(collection, fields, { creating = false } = {}) {
  assertCollection(collection);
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) throw inputError("Record fields must be an object.");
  const normalized = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!allowedFields[collection].includes(key)) throw inputError(`Field "${key}" is not allowed for ${collection}.`);
    if (typeof value !== "string" && typeof value !== "number") throw inputError(`Field "${key}" must be text or a number.`);
    if (typeof value === "string" && !value.trim()) {
      if (collection === "vehicles" && key === "supplierId") {
        normalized[key] = "";
        continue;
      }
      throw inputError(`Field "${key}" cannot be empty.`);
    }
    if (numericFields.has(key)) {
      const number = Number(value);
      if (!Number.isFinite(number) || number < 0) throw inputError(`Field "${key}" must be a non-negative number.`);
      normalized[key] = number;
    } else {
      normalized[key] = String(value).trim();
    }
  }
  if (creating) {
    for (const key of requiredFields[collection]) {
      if (normalized[key] === undefined) throw inputError(`Missing required field "${key}" for ${collection}.`);
    }
    if (collection === "quotes") {
      normalized.deposit ??= 0;
      normalized.residualValue ??= normalized.vehiclePrice * 0.4;
      normalized.annualInterestRatePercent ??= 4.9;
      normalized.monthlyServiceFee ??= 35;
      normalized.marginPercent ??= 8;
      normalized.taxRatePercent ??= 20;
      normalized.status ??= "Draft";
    }
    if (collection === "vehicles") {
      normalized.supplierId ??= "";
      normalized.status ??= "Leased";
    }
    if (collection === "contracts") normalized.status ??= "Active";
    if (collection === "customers" || collection === "suppliers") {
      normalized.vehicles ??= 0;
      normalized.status ??= "Active";
    }
    if (collection === "formulas") normalized.updated ??= "Updated today";
  }
  if (collection === "quotes" && normalized.status && !["Draft", "Pending", "Review", "Approved", "Declined"].includes(normalized.status)) {
    throw inputError("Quote status must be Draft, Pending, Review, Approved, or Declined.");
  }
  if ((collection === "customers" || collection === "suppliers") && normalized.status && !["Active", "Inactive"].includes(normalized.status)) {
    throw inputError("Customer and supplier status must be Active or Inactive.");
  }
  if (collection === "vehicles") {
    if (normalized.year !== undefined && (!Number.isInteger(normalized.year) || normalized.year < 1990 || normalized.year > 2100)) {
      throw inputError("Vehicle year must be a whole year between 1990 and 2100.");
    }
    if (normalized.status && !["Leased", "Available", "Maintenance", "Returned"].includes(normalized.status)) {
      throw inputError("Vehicle status must be Leased, Available, Maintenance, or Returned.");
    }
    if (normalized.registration) normalized.registration = normalized.registration.toUpperCase();
  }
  if (collection === "contracts") {
    if (normalized.status && !["Active", "Scheduled", "Ended", "Cancelled"].includes(normalized.status)) {
      throw inputError("Contract status must be Active, Scheduled, Ended, or Cancelled.");
    }
    if (normalized.startDate) {
      const parsedDate = new Date(`${normalized.startDate}T00:00:00.000Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized.startDate) || !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== normalized.startDate) {
        throw inputError("Contract start date must be a valid date in YYYY-MM-DD format.");
      }
    }
  }
  if (collection === "formulas" && normalized.category && !["Pricing", "Vehicle", "Fees", "Risk"].includes(normalized.category)) {
    throw inputError("Formula category must be Pricing, Vehicle, Fees, or Risk.");
  }
  return normalized;
}

function nextId(collection, records) {
  const prefix = { quotes: "QT", vehicles: "VEH", contracts: "CON", customers: "CUS", suppliers: "SUP", formulas: "FOR" }[collection];
  const max = records.reduce((value, row) => Math.max(value, Number(row.id.split("-")[1]) || 0), 0);
  return `${prefix}-${String(max + 1).padStart(3, "0")}`;
}

function syncVehicleCounts(data) {
  for (const customer of data.customers) {
    customer.vehicles = data.vehicles.filter((vehicle) => vehicle.customerId === customer.id && vehicle.status !== "Returned").length;
  }
}

function validateVehicleReferences(data, vehicle) {
  if (!data.customers.some((customer) => customer.id === vehicle.customerId)) {
    throw inputError(`Customer "${vehicle.customerId}" was not found.`);
  }
  if (vehicle.supplierId && !data.suppliers.some((supplier) => supplier.id === vehicle.supplierId)) {
    throw inputError(`Supplier "${vehicle.supplierId}" was not found.`);
  }
  const duplicate = data.vehicles.find((item) => item.id !== vehicle.id && item.registration.toLowerCase() === vehicle.registration.toLowerCase());
  if (duplicate) throw inputError(`Registration "${vehicle.registration}" is already assigned to ${duplicate.id}.`);
}

function withVehicleNames(vehicle, data) {
  return {
    ...vehicle,
    customerName: data.customers.find((customer) => customer.id === vehicle.customerId)?.name || "Unknown customer",
    supplierName: data.suppliers.find((supplier) => supplier.id === vehicle.supplierId)?.name || "",
  };
}

function addMonths(dateString, months) {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString().slice(0, 10);
}

function prepareQuote(quote) {
  if (!Number.isFinite(Number(quote.vehiclePrice))) {
    quote.vehiclePrice = 42000;
    quote.deposit = 0;
    quote.residualValue = 16800;
    quote.termMonths = Number(quote.termMonths) || Number(String(quote.term || "").match(/\d+/)?.[0]) || 48;
    quote.annualInterestRatePercent = 4.9;
    quote.monthlyServiceFee = 35;
    quote.marginPercent = 8;
    quote.taxRatePercent = 20;
  }
  quote.deposit ??= 0;
  quote.residualValue ??= quote.vehiclePrice * 0.4;
  quote.annualInterestRatePercent ??= 4.9;
  quote.monthlyServiceFee ??= 35;
  quote.marginPercent ??= 8;
  quote.taxRatePercent ??= 20;
  const breakdown = calculateLeaseBreakdown(quote);
  quote.breakdown = breakdown;
  quote.monthly = breakdown.monthlyTotal;
  quote.term = `${breakdown.termMonths} months`;
  return quote;
}

async function initialize() {
  const data = await readData();
  return withWriteLock(async () => {
    const latest = await readData();
    latest.vehicles ??= [];
    latest.contracts ??= [];
    const before = JSON.stringify(latest);
    latest.quotes.forEach(prepareQuote);
    syncVehicleCounts(latest);
    const changed = before !== JSON.stringify(latest);
    if (changed) await writeData(latest);
    return latest;
  });
}

async function getData() {
  return readData();
}

async function listRecords(collection, search = "") {
  assertCollection(collection);
  const data = await readData();
  const term = String(search).trim().toLowerCase();
  const records = collection === "vehicles"
    ? data.vehicles.map((vehicle) => withVehicleNames(vehicle, data))
    : data[collection];
  return records.filter((record) => !term || Object.values(record).some((value) => String(value).toLowerCase().includes(term)));
}

async function createRecord(collection, fields) {
  const normalized = normalizeFields(collection, fields, { creating: true });
  return withWriteLock(async () => {
    const data = await readData();
    if (collection === "contracts") {
      const quote = data.quotes.find((item) => item.id === normalized.quoteId);
      if (!quote) throw inputError(`Quote "${normalized.quoteId}" was not found.`);
      if (quote.status !== "Approved") throw inputError("Only approved quotes can be converted to contracts.");
      if (normalized.status !== "Active") throw inputError("New contracts start as Active; future start dates are scheduled automatically.");
      if (data.contracts.some((contract) => contract.quoteId === quote.id && ["Active", "Scheduled"].includes(contract.status))) {
        throw inputError(`Quote "${quote.id}" already has an active contract.`);
      }
      const vehicle = data.vehicles.find((item) => item.id === normalized.vehicleId);
      if (!vehicle) throw inputError(`Vehicle "${normalized.vehicleId}" was not found.`);
      if (data.contracts.some((contract) => contract.vehicleId === vehicle.id && ["Active", "Scheduled"].includes(contract.status))) {
        throw inputError(`Vehicle "${vehicle.id}" already has an active contract.`);
      }
      if (vehicle.status !== "Available") {
        throw inputError("Choose a vehicle that is available for a contract.");
      }
      const customer = data.customers.find((item) => item.name.toLowerCase() === quote.customer.toLowerCase());
      if (!customer || vehicle.customerId !== customer.id) {
        throw inputError("The selected vehicle must belong to the customer on the approved quote.");
      }
      const quoteVehicle = quote.vehicle.toLowerCase().replace(/[^a-z0-9]/g, "");
      const registryVehicle = `${vehicle.make} ${vehicle.model}`.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (quoteVehicle !== registryVehicle) throw inputError("The selected vehicle does not match the vehicle on the quote.");
      const startDate = normalized.startDate;
      const status = startDate > new Date().toISOString().slice(0, 10) ? "Scheduled" : normalized.status;
      const record = {
        id: nextId(collection, data.contracts),
        quoteId: quote.id,
        vehicleId: vehicle.id,
        customerId: customer.id,
        customer: customer.name,
        vehicle: `${vehicle.make} ${vehicle.model}`,
        registration: vehicle.registration,
        termMonths: quote.termMonths,
        monthly: quote.monthly,
        breakdown: structuredClone(quote.breakdown),
        startDate,
        endDate: addMonths(startDate, quote.termMonths),
        status,
      };
      data.contracts.unshift(record);
      vehicle.status = "Leased";
      await writeData(data);
      return record;
    }
    const record = { id: nextId(collection, data[collection]), ...normalized };
    if (collection === "quotes") {
      record.breakdown = calculateLeaseBreakdown(record);
      record.monthly = record.breakdown.monthlyTotal;
      record.term = `${record.termMonths} months`;
      record.date = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(new Date());
    }
    if (collection === "vehicles") validateVehicleReferences(data, record);
    data[collection].unshift(record);
    syncVehicleCounts(data);
    await writeData(data);
    return collection === "vehicles" ? withVehicleNames(record, data) : record;
  });
}

async function updateRecord(collection, id, fields) {
  const normalized = normalizeFields(collection, fields);
  if (!Object.keys(normalized).length) throw inputError("Provide at least one field to update.");
  if (collection === "contracts" && Object.keys(normalized).some((key) => key !== "status")) {
    throw inputError("Only contract status can be changed after creation.");
  }
  return withWriteLock(async () => {
    const data = await readData();
    const record = data[collection].find((item) => item.id === id);
    if (!record) {
      const error = new Error(`${collection} record "${id}" was not found.`);
      error.status = 404;
      throw error;
    }
    const previousCustomerId = record.customerId;
    Object.assign(record, normalized);
    if (collection === "contracts") {
      const vehicle = data.vehicles.find((item) => item.id === record.vehicleId);
      if (!vehicle) throw new Error(`Contract vehicle "${record.vehicleId}" was not found.`);
      if (record.status === "Active" || record.status === "Scheduled") {
        const conflict = data.contracts.some((contract) => contract.id !== id && contract.vehicleId === record.vehicleId && ["Active", "Scheduled"].includes(contract.status));
        if (conflict) throw inputError("This vehicle already has another active contract.");
        vehicle.status = "Leased";
      } else {
        const otherActiveContract = data.contracts.some((contract) => contract.id !== id && contract.vehicleId === record.vehicleId && ["Active", "Scheduled"].includes(contract.status));
        if (!otherActiveContract) vehicle.status = "Available";
      }
    }
    if (collection === "quotes") {
      record.breakdown = calculateLeaseBreakdown(record);
      record.monthly = record.breakdown.monthlyTotal;
      record.term = `${record.termMonths} months`;
    }
    if (collection === "vehicles") validateVehicleReferences(data, record);
    if (collection === "vehicles") {
      const activeContract = data.contracts.find((contract) => contract.vehicleId === id && ["Active", "Scheduled"].includes(contract.status));
      if (activeContract && normalized.customerId && normalized.customerId !== previousCustomerId) {
        throw inputError("Reassign the contract before changing this vehicle's customer.");
      }
      if (activeContract && normalized.status && ["Available", "Maintenance", "Returned"].includes(normalized.status)) {
        throw inputError("Update the linked contract before changing this vehicle's status.");
      }
    }
    syncVehicleCounts(data);
    await writeData(data);
    return collection === "vehicles" ? withVehicleNames(record, data) : record;
  });
}

async function deleteRecord(collection, id) {
  assertCollection(collection);
  return withWriteLock(async () => {
    const data = await readData();
    const index = data[collection].findIndex((item) => item.id === id);
    if (index === -1) {
      const error = new Error(`${collection} record "${id}" was not found.`);
      error.status = 404;
      throw error;
    }
    if (collection === "customers" && data.vehicles.some((vehicle) => vehicle.customerId === id)) {
      throw inputError("Reassign or return this customer's vehicles before deleting the customer.");
    }
    if (collection === "suppliers" && data.vehicles.some((vehicle) => vehicle.supplierId === id)) {
      throw inputError("Reassign this supplier's vehicles before deleting the supplier.");
    }
    if (collection === "quotes" && data.contracts.some((contract) => contract.quoteId === id)) {
      throw inputError("A quote linked to a contract cannot be deleted.");
    }
    if (collection === "vehicles" && data.contracts.some((contract) => contract.vehicleId === id)) {
      throw inputError("A vehicle linked to a contract cannot be deleted.");
    }
    if (collection === "contracts" && ["Active", "Scheduled"].includes(data[collection][index].status)) {
      throw inputError("End or cancel the contract before deleting it.");
    }
    const [record] = data[collection].splice(index, 1);
    syncVehicleCounts(data);
    await writeData(data);
    return record;
  });
}

async function resetData() {
  return withWriteLock(async () => {
    const data = structuredClone(initialData);
    data.vehicles ??= [];
    data.contracts ??= [];
    data.quotes.forEach(prepareQuote);
    syncVehicleCounts(data);
    await writeData(data);
    return data;
  });
}

module.exports = { collections, initialize, getData, listRecords, createRecord, updateRecord, deleteRecord, resetData };
