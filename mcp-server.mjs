import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import store from "./data-store.cjs";
import leaseCalculator from "./lease-calculator.cjs";

await store.initialize();

const collections = ["quotes", "vehicles", "contracts", "customers", "suppliers", "formulas"];
const { calculateLeaseBreakdown } = leaseCalculator;
const server = new McpServer({ name: "grud-vehicle-leasing", version: "1.0.0" });

function result(value) {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

function fail(error) {
  return { isError: true, content: [{ type: "text", text: error.message }] };
}

server.registerTool(
  "list_records",
  {
    description: "Search the vehicle-leasing demo's quotes, vehicles, contracts, customers, suppliers, or pricing formulas.",
    inputSchema: z.object({
      collection: z.enum(collections),
      search: z.string().optional().describe("Optional text to match against record fields."),
    }),
  },
  async ({ collection, search }) => {
    try {
      return result(await store.listRecords(collection, search));
    } catch (error) {
      return fail(error);
    }
  },
);

server.registerTool(
  "create_record",
  {
    description: "Create a quote, vehicle, contract, customer, supplier, or formula in the shared demo data. Contracts require an approved quoteId, an available matching vehicleId assigned to that quote's customer, and a YYYY-MM-DD startDate; contract monthly price and term are snapshotted from the quote. Vehicles require make, model, year, registration, and customerId; supplierId is optional. Quotes require customer, vehicle, vehiclePrice, and termMonths; optional quote inputs are deposit, residualValue, annualInterestRatePercent, monthlyServiceFee, marginPercent, and taxRatePercent. Quote monthly totals are calculated in EUR. Customers and suppliers require name, contact, and email; formulas require name, category, expression, and description.",
    inputSchema: z.object({
      collection: z.enum(collections),
      fields: z.record(z.string(), z.union([z.string(), z.number()])),
    }),
  },
  async ({ collection, fields }) => {
    try {
      return result(await store.createRecord(collection, fields));
    } catch (error) {
      return fail(error);
    }
  },
);

server.registerTool(
  "update_record",
  {
    description: "Update allowed fields on an existing quote, vehicle, contract, customer, supplier, or formula by its ID. Contract updates change status; ending or cancelling one releases the linked vehicle.",
    inputSchema: z.object({
      collection: z.enum(collections),
      id: z.string(),
      fields: z.record(z.string(), z.union([z.string(), z.number()])),
    }),
  },
  async ({ collection, id, fields }) => {
    try {
      return result(await store.updateRecord(collection, id, fields));
    } catch (error) {
      return fail(error);
    }
  },
);

server.registerTool(
  "delete_record",
  {
    description: "Delete a quote, vehicle, contract, customer, supplier, or formula by its ID. Active contracts must be ended or cancelled before deletion.",
    inputSchema: z.object({ collection: z.enum(collections), id: z.string() }),
  },
  async ({ collection, id }) => {
    try {
      return result(await store.deleteRecord(collection, id));
    } catch (error) {
      return fail(error);
    }
  },
);

server.registerTool(
  "calculate_lease_quote",
  {
    description: "Calculate a vehicle lease's monthly EUR total broken down into depreciation, finance charge, service fee, margin, and VAT.",
    inputSchema: z.object({
      vehiclePrice: z.number().positive(),
      deposit: z.number().min(0).default(0),
      termMonths: z.number().int().positive(),
      residualValue: z.number().min(0).optional(),
      annualInterestRatePercent: z.number().min(0).default(4.9),
      monthlyServiceFee: z.number().min(0).default(35),
      marginPercent: z.number().min(0).default(8),
      taxRatePercent: z.number().min(0).default(20),
    }),
  },
  async (input) => {
    try {
      return result(calculateLeaseBreakdown(input));
    } catch (error) {
      return fail(error);
    }
  },
);

serveStdio(() => server, {
  onerror: (error) => console.error("[grud-mcp]", error),
});
