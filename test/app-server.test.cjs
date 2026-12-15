const assert = require("node:assert/strict");
const fsSync = require("node:fs");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");

const tempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), "grud-demo-test-"));
let baseUrl;
let server;

process.env.GRUD_DATA_FILE = path.join(tempDir, "data.json");
const store = require("../data-store.cjs");
const { createServer } = require("../app-server.cjs");

before(async () => {
  await store.initialize();
  server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server?.listening) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await fs.rm(tempDir, { recursive: true, force: true });
});

test("UI API and shared JSON store support CRUD safely", async () => {
  const indexResponse = await fetch(`${baseUrl}/`);
  assert.equal(indexResponse.status, 200);
  const indexHtml = await indexResponse.text();
  assert.match(indexHtml, /data-view="vehicles"/);
  assert.match(indexHtml, /data-view="contracts"/);

  const initialResponse = await fetch(`${baseUrl}/api/data`);
  assert.equal(initialResponse.status, 200);
  const initialData = await initialResponse.json();
  assert.equal(initialData.quotes.length, 5);
  assert.equal(initialData.vehicles.length, 10);
  assert.equal(initialData.contracts.length, 1);
  assert.equal(initialData.customers.length, 5);
  assert.equal(initialData.quotes[0].breakdown.currency, "EUR");
  assert.equal(initialData.quotes[0].monthly, initialData.quotes[0].breakdown.monthlyTotal);
  assert.equal(initialData.customers.find((customer) => customer.id === "CUS-021").vehicles, 3);
  const apexVehicles = await store.listRecords("vehicles", "Apex Studio");
  assert.equal(apexVehicles.length, 3);
  assert.ok(apexVehicles.every((vehicle) => vehicle.customerName === "Apex Studio"));

  const vehicleResponse = await fetch(`${baseUrl}/api/vehicles`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      make: "Demo",
      model: "Electric",
      year: 2026,
      registration: "TST-900",
      customerId: "CUS-021",
      supplierId: "SUP-008",
      status: "Leased",
    }),
  });
  assert.equal(vehicleResponse.status, 201);
  const vehicle = await vehicleResponse.json();
  assert.equal(vehicle.customerName, "Apex Studio");
  assert.equal((await store.getData()).customers.find((customer) => customer.id === "CUS-021").vehicles, 4);

  const reassignedVehicleResponse = await fetch(`${baseUrl}/api/vehicles/${vehicle.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerId: "CUS-020" }),
  });
  assert.equal(reassignedVehicleResponse.status, 200);
  let updatedData = await store.getData();
  assert.equal(updatedData.customers.find((customer) => customer.id === "CUS-021").vehicles, 3);
  assert.equal(updatedData.customers.find((customer) => customer.id === "CUS-020").vehicles, 3);

  const protectedCustomerDelete = await fetch(`${baseUrl}/api/customers/CUS-021`, { method: "DELETE" });
  assert.equal(protectedCustomerDelete.status, 400);

  const vehicleDelete = await fetch(`${baseUrl}/api/vehicles/${vehicle.id}`, { method: "DELETE" });
  assert.equal(vehicleDelete.status, 200);
  updatedData = await store.getData();
  assert.equal(updatedData.customers.find((customer) => customer.id === "CUS-020").vehicles, 2);

  const createCustomer = (name) => fetch(`${baseUrl}/api/customers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, contact: "Demo Contact", email: `${name.toLowerCase()}@example.test` }),
  });
  const createdResponses = await Promise.all([createCustomer("Concurrency One"), createCustomer("Concurrency Two")]);
  const created = await Promise.all(createdResponses.map(async (response) => {
    assert.equal(response.status, 201);
    return response.json();
  }));
  assert.notEqual(created[0].id, created[1].id);

  const updatedResponse = await fetch(`${baseUrl}/api/customers/${created[0].id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "Inactive" }),
  });
  assert.equal(updatedResponse.status, 200);
  assert.equal((await updatedResponse.json()).status, "Inactive");

  const invalidResponse = await fetch(`${baseUrl}/api/quotes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customer: "Demo", vehicle: "Demo EV", vehiclePrice: 42000, termMonths: 12 }),
  });
  assert.equal(invalidResponse.status, 400);
  assert.match((await invalidResponse.json()).error, /Lease term/);

  const quoteInputs = {
    customer: "Demo Customer",
    vehicle: "Demo EV",
    vehiclePrice: 42000,
    deposit: 4000,
    residualValue: 18000,
    termMonths: 48,
    annualInterestRatePercent: 5,
    monthlyServiceFee: 30,
    marginPercent: 7,
    taxRatePercent: 20,
  };
  const previewResponse = await fetch(`${baseUrl}/api/calculate-lease`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(quoteInputs),
  });
  assert.equal(previewResponse.status, 200);
  const preview = await previewResponse.json();

  const quoteResponse = await fetch(`${baseUrl}/api/quotes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(quoteInputs),
  });
  assert.equal(quoteResponse.status, 201);
  const quote = await quoteResponse.json();
  assert.deepEqual(quote.breakdown, preview);
  assert.equal(quote.monthly, preview.monthlyTotal);
  assert.equal(quote.term, "48 months");
  assert.equal(
    quote.breakdown.subtotal,
    Number((
      quote.breakdown.components.depreciation
      + quote.breakdown.components.financeCharge
      + quote.breakdown.components.serviceFee
      + quote.breakdown.components.margin
    ).toFixed(2)),
  );
  assert.equal(quote.breakdown.monthlyTotal, Number((quote.breakdown.subtotal + quote.breakdown.components.vat).toFixed(2)));

  const updatedQuoteResponse = await fetch(`${baseUrl}/api/quotes/${quote.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ marginPercent: 10 }),
  });
  assert.equal(updatedQuoteResponse.status, 200);
  assert.ok((await updatedQuoteResponse.json()).monthly > quote.monthly);

  const persistedRecords = await store.listRecords("customers", "Concurrency");
  assert.equal(persistedRecords.length, 2);
  assert.equal(persistedRecords.find((record) => record.id === created[0].id).status, "Inactive");

  const createContract = (fields) => fetch(`${baseUrl}/api/contracts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(fields),
  });
  const unapprovedContract = await createContract({ quoteId: "QT-1048", vehicleId: "VEH-101", startDate: "2026-12-15" });
  assert.equal(unapprovedContract.status, 400);
  assert.match((await unapprovedContract.json()).error, /Only approved quotes/);

  const wrongCustomerContract = await createContract({ quoteId: "QT-1044", vehicleId: "VEH-103", startDate: "2026-12-15" });
  assert.equal(wrongCustomerContract.status, 400);
  assert.match((await wrongCustomerContract.json()).error, /must belong to the customer/);

  const duplicateContract = await createContract({ quoteId: "QT-1047", vehicleId: "VEH-104", startDate: "2026-12-15" });
  assert.equal(duplicateContract.status, 400);
  assert.match((await duplicateContract.json()).error, /already has an active contract/);

  const contractResponse = await createContract({ quoteId: "QT-1044", vehicleId: "VEH-110", startDate: "2026-12-15" });
  assert.equal(contractResponse.status, 201);
  const contract = await contractResponse.json();
  assert.equal(contract.quoteId, "QT-1044");
  assert.equal(contract.vehicleId, "VEH-110");
  assert.equal(contract.customerId, "CUS-017");
  assert.equal(contract.monthly, initialData.quotes.find((item) => item.id === "QT-1044").monthly);
  assert.deepEqual(contract.breakdown, initialData.quotes.find((item) => item.id === "QT-1044").breakdown);
  assert.equal(contract.termMonths, 48);
  assert.equal(contract.endDate, "2030-12-15");
  assert.equal((await store.getData()).vehicles.find((item) => item.id === "VEH-110").status, "Leased");

  const quoteAfterContract = await fetch(`${baseUrl}/api/quotes/QT-1044`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ marginPercent: 12 }),
  });
  assert.equal(quoteAfterContract.status, 200);
  assert.equal((await store.getData()).contracts.find((item) => item.id === contract.id).monthly, contract.monthly);

  const guardedVehicleUpdate = await fetch(`${baseUrl}/api/vehicles/VEH-110`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "Available" }),
  });
  assert.equal(guardedVehicleUpdate.status, 400);
  assert.match((await guardedVehicleUpdate.json()).error, /Update the linked contract/);

  const protectedQuoteDelete = await fetch(`${baseUrl}/api/quotes/QT-1044`, { method: "DELETE" });
  assert.equal(protectedQuoteDelete.status, 400);
  const protectedVehicleDelete = await fetch(`${baseUrl}/api/vehicles/VEH-110`, { method: "DELETE" });
  assert.equal(protectedVehicleDelete.status, 400);

  const invalidContractStatus = await fetch(`${baseUrl}/api/contracts/${contract.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "Unknown" }),
  });
  assert.equal(invalidContractStatus.status, 400);

  const endContractResponse = await fetch(`${baseUrl}/api/contracts/${contract.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "Ended" }),
  });
  assert.equal(endContractResponse.status, 200);
  assert.equal((await store.getData()).vehicles.find((item) => item.id === "VEH-110").status, "Available");

  const scheduledResponse = await createContract({ quoteId: "QT-1044", vehicleId: "VEH-110", startDate: "2099-12-31" });
  assert.equal(scheduledResponse.status, 201);
  const scheduledContract = await scheduledResponse.json();
  assert.equal(scheduledContract.status, "Scheduled");
  const cancelContractResponse = await fetch(`${baseUrl}/api/contracts/${scheduledContract.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "Cancelled" }),
  });
  assert.equal(cancelContractResponse.status, 200);
  assert.equal((await store.getData()).vehicles.find((item) => item.id === "VEH-110").status, "Available");

  const deleteResponse = await fetch(`${baseUrl}/api/customers/${created[0].id}`, { method: "DELETE" });
  assert.equal(deleteResponse.status, 200);
  assert.equal((await store.listRecords("customers", "Concurrency")).length, 1);
});
