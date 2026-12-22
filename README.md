# Twiggy

Food ordering for AI assistants: a commerce API, an MCP server and Genie, a web agent.

**Status:** the commerce API and the MCP server work. Genie is not built yet, and nothing is deployed yet.

## Run it

Needs Node 22 or later. No database setup: without `DATABASE_URL` it uses an embedded Postgres in `.data/`.
Only one process can open that embedded database, so stop the server before seeding.

```
npm install
npm run seed
npm run dev
```

`npm run seed` loads the challenge dataset in `data/twiggy_genie_v1` (120 restaurants, 3,000 dishes). It is safe to re-run.
Settings are listed in `.env.example`.

## Get a test token

```
curl -X POST http://localhost:8787/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":500}'
```

Each call creates a new user. Send the token as `Authorization: Bearer <token>`.

To walk through a whole order (search, cart, preview, place, track) in PowerShell:

```
powershell -ExecutionPolicy Bypass -File scripts/try.ps1
```

## Connect an MCP client

The MCP server is at `/mcp` on the same port (Streamable HTTP). It needs a token from the step above, in the `Authorization` header.
The examples use `http://localhost:8787/mcp`; replace `<token>` with yours.

**MCP Inspector**, from the command line:

```
npx @modelcontextprotocol/inspector --cli http://localhost:8787/mcp --transport http --header "Authorization: Bearer <token>" --method tools/list
```

**Claude Desktop** (Settings > Developer > Edit Config), through the `mcp-remote` bridge, because it can't send a fixed token to a remote server by itself:

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "http://localhost:8787/mcp", "--transport", "http-only", "--header", "Authorization:${AUTH_HEADER}"],
      "env": { "AUTH_HEADER": "Bearer <token>" }
    }
  }
}
```

**Cursor** (`.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "twiggy": { "url": "http://localhost:8787/mcp", "headers": { "Authorization": "Bearer <token>" } }
  }
}
```

**Claude Code**:

```
claude mcp add --transport http twiggy http://localhost:8787/mcp --header "Authorization: Bearer <token>"
```

| Tool | Purpose |
|---|---|
| `search_restaurants` | Restaurants with their matching dishes. Filters for price, spice, cuisine, rating, delivery time and more |
| `get_menu` | One menu, split into what the user can order and what they can't, with reasons |
| `add_to_cart` | Adds a dish. With `mode: "set"` it sets the quantity; 0 removes the dish |
| `view_cart` | The cart and anything that stops it from being ordered |
| `preview_order` | Checks the cart and returns a `confirmation_id` |
| `place_order` | Needs that `confirmation_id`, and `acknowledge_high_value` above ₹2,000 |
| `track_order` | One order, or the latest if no id is given |
| `cancel_order` | Until it is out for delivery |

The tools call the same functions as the API below, so the same rules apply. They have typed input and output schemas, and refusals come back as tool errors that say what to do next.

A confirmation id proves that this exact cart was previewed. It does not prove that a person said yes: a client could preview and place by itself. Keep tool approval on for `place_order` in your client.

## API

All routes except the first group need a token.

| Route | Purpose |
|---|---|
| `POST /api/auth/signup`, `/api/auth/login`, `/api/eval/token` | Get a token |
| `GET /api/me`, `PATCH /api/me/profile` | Diet, allergens, budget, address, city |
| `GET /api/restaurants` | Search. Filters: `query`, `cuisine`, `vegOnly`, `maxPrice`, `minRating`, `maxEtaMin`, `minSpice`, `maxSpice`, `excludeAllergens`, `includeClosed`, `sort`, `limit` |
| `GET /api/restaurants/:id/menu` | Menu, with dishes the user may not have listed separately |
| `GET`, `DELETE /api/cart`; `POST /api/cart/items`; `PUT /api/cart/items/:dishId` | Cart |
| `POST /api/orders/preview` | Checks the cart and returns a confirmation id |
| `POST /api/orders` | Places the order; needs that confirmation id |
| `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel` | Track and cancel |

Rules enforced in code:

- The user's diet and allergens are checked when searching, adding, previewing and placing.
- A confirmation id belongs to one user, works once, lasts 5 minutes, and stops working if the cart, a price or the address changes.
- An order above ₹2,000 also needs `acknowledgeHighValue`. Going over the user's own budget gives a warning.
- Closed restaurants and restaurants in another city can't take the order.
- An order can be cancelled until it is out for delivery.

- Allergens are filled in from the dish name where the dataset has gaps: "Fish Fry" lists none.
- `is_open` alone decides whether a restaurant takes orders; `open_hours` is only shown.

ETA = prep time + straight-line distance at 20 km/h + 3 minutes for pickup. Totals are dish prices only: no fees or taxes.
Set `SIM_SPEED=60` to make a simulated minute last one second.

## Deploy

`render.yaml` describes one Render service for the API and the MCP server. In Render choose New > Blueprint, pick this repo, and paste a Postgres URL (for example from Neon) as `DATABASE_URL`.

## Check it

```
npm run typecheck
npm test
```

To check a running server through `/mcp`, as a client would (auth, tools, diet and allergen traps, injected descriptions, the confirmation flow, isolation, orders above ₹2,000):

```
npm run check:deploy -- https://your-server.example.com
```

Without a URL it checks `http://localhost:8787`. It creates a few test users and orders on that server.
