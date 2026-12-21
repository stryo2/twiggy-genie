# Twiggy

Food ordering for AI assistants: a commerce API, an MCP server and Genie, a web agent.

**Status:** the commerce API works: accounts, search, menus, carts, orders and the order simulator. The MCP server and Genie are not built yet.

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

## Check it

```
npm run typecheck
npm test
```
