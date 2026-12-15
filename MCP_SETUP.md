# Connect the leasing demo to Copilot Chat

The demo has a local stdio MCP server in `mcp-server.mjs`. It shares records with the web app through `data.json`, including the vehicle registry and customer assignments, so tool changes also appear in the UI.

## Prerequisites

- Node.js 20 or newer
- Dependencies installed from the project directory:

  ```powershell
  npm install
  ```

## Register the MCP server in VS Code

1. Open Copilot Chat and select the **Copilot** harness.
2. Run **Chat: Open Customizations**, then choose **MCP Servers**.
3. Select **Add Server** and choose **Copilot Global** to make it available across workspaces.
4. Configure a local **stdio** server:
   - **Command:** `node`
   - **Arguments:** `E:\Dev\Kilometer\mcp-server.mjs`
   - **Tools:** `list_records`, `create_record`, `update_record`, `delete_record`, `calculate_lease_quote`
5. Save the server and verify it is enabled in the current Copilot Chat session.

Copilot starts the MCP process when it connects. Do not start a second copy of `mcp-server.mjs` in a terminal.

### Optional workspace configuration

If workspace-root MCP configuration is enabled in VS Code, add this to a `.mcp.json` file in the project root:

```json
{
  "mcpServers": {
    "grud-leasing": {
      "type": "stdio",
      "command": "node",
      "args": ["E:\\Dev\\Kilometer\\mcp-server.mjs"],
      "tools": [
        "list_records",
        "create_record",
        "update_record",
        "delete_record",
        "calculate_lease_quote"
      ]
    }
  }
}
```

The path above is for this local checkout. Update it if the project is moved. For a portable team setup, use the VS Code MCP Servers UI to configure the server for each environment.

## Run the web app

In a separate terminal, from the project directory:

```powershell
npm start
```

Open [http://127.0.0.1:4174](http://127.0.0.1:4174). The MCP server can read and write `data.json` independently; keep the web app open to see those changes reflected in the UI.

## Try it in Copilot Chat

Example prompts:

- “List the pending quotes.”
- “Show me the vehicles assigned to Apex Studio.”
- “Create a contract from approved quote QT-1044 using its available matching vehicle, starting today.”
- “Add a customer named Alpine Works with contact Jamie Reed and email jamie@example.com.”
- “Calculate a lease quote for a €42,000 vehicle with a €6,000 deposit over 48 months at 5% annual interest.”

The server exposes:

| Tool | Purpose |
| --- | --- |
| `list_records` | Search quotes, vehicles, contracts, customers, suppliers, or formulas |
| `create_record` | Add a record to one of those collections. Contracts require an approved quote, an available matching customer vehicle, and a start date. |
| `update_record` | Update a record by ID; contract updates change status |
| `delete_record` | Delete a record by ID; active contracts must be ended or cancelled first |
| `calculate_lease_quote` | Calculate the EUR monthly total, broken into depreciation, finance charge, service fee, margin, and VAT |

If the tools do not appear, reopen **MCP Servers** in the current Copilot Chat session and check that `grud-leasing` is enabled. For more information, see the [VS Code MCP configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration.md).
