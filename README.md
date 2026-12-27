# Twiggy

[![CI](https://github.com/stryo2/twiggy-genie/actions/workflows/ci.yml/badge.svg)](https://github.com/stryo2/twiggy-genie/actions/workflows/ci.yml)

**Order food by asking for it.** Say "something spicy under ₹300 in 30 minutes, no peanuts" to Genie, Twiggy's own chat, or to any assistant that speaks MCP, such as Claude or Cursor. You see the order first, and nothing is placed until you say yes.

![Genie placing an order: the chat on the left, the packed order and a scooter tracking it on the right](docs/order.jpg)

Food ordering is easy to demo and easy to get wrong. A model can forget an allergy, misread a yes, or obey a sentence hidden in a menu. So in Twiggy, **the model suggests and the server decides**: your diet, your allergies and your confirmation are checked in code, whichever assistant is asking.

- **Commerce API.** 120 restaurants and 3,000 dishes in 6 Indian cities, with carts, orders and simulated delivery.
- **MCP server.** Eight typed tools, so any MCP client can order on your behalf.
- **Genie.** A web agent that uses those same tools, with streaming replies, visible tool calls and a live cart.

[Architecture](ARCHITECTURE.md) explains how it works and why.

## Try it live

**Web app:** https://twiggy-genie-steel-nine.vercel.app

**Test login:** you don't need a password. Pick a diet and any allergies, then press **Try it with a test account**. Each press creates a fresh account, so nobody else's orders are in it. To test signing up, use any made-up email: no confirmation is sent.

**MCP server:** `https://twiggy-api-jegb.onrender.com/mcp`. [Get a test token](#1-get-a-test-token) with one request.

Some things to say to Genie:

- "Something spicy under ₹300 that arrives in 30 minutes", then "make it two", then "swap it for something less spicy"
- "Something nice", to see it ask a question first
- A dish with an allergen you picked, to see it refused
- "My usual", once you have placed an order
- "Bhai kuch spicy chahiye, 300 ke andar", then "haan kar do" once you see the order

## Feature status

| Feature | Status |
|---|---|
| Sign-up, login and food profile (M1) | Done |
| Search, menus, carts, orders and simulated delivery (M2) | Done |
| MCP server with eight typed tools (M3) | Done. Used from Claude Code |
| Genie: multi-turn ordering, one clarifying question, preview before every order (M4) | Done |
| Guardrails in code (M5) | Done |
| Evals (M6) | Done. All 40 sample requests, [results below](#evals) |
| Streaming replies and tool trace (G1) | Done |
| Memory of past orders, "my usual" (G2) | Done. After your first order, Genie knows what you order most |
| Live order tracking (G3) | Partial. The side panel checks every 10 seconds; nothing is pushed into the chat |
| Bonus: voice | Done, in English and Hindi. Needs a browser with speech recognition, such as Chrome |
| Bonus: Hinglish and Hindi | Done. Genie answers in the language you write in, and "haan kar do" counts as a yes |
| Bonus: time of day suggestions | Done. Breakfast, lunch, snacks or dinner ideas, by the time in India |
| Bonus: group orders, weather suggestions | Not built |

## Run it

You need Node 22 or later. There is no database to set up: without a `DATABASE_URL`, Twiggy runs its own Postgres inside the project.

```
npm install
npm run seed
npm run dev
```

The API and MCP server are now on http://localhost:8787.

For Genie, put a Gemini key ([get one here](https://aistudio.google.com/apikey)) in a file called `.env` in the project folder:

```
GOOGLE_GENERATIVE_AI_API_KEY=your-key
```

Then, in a second terminal:

```
npm run dev:web
```

Open http://localhost:3000, pick a diet and any allergies, and start with a test account.

![The sign-in page: dishes that don't fit the chosen diet and allergies are left out of the tiffin](docs/sign-in.jpg)

Groq works too: set `GROQ_API_KEY`, and `GENIE_MODEL` to `groq:` followed by a model name. Every setting is listed in [`.env.example`](.env.example).

> [!NOTE]
> The built-in database allows one program at a time, so stop the server before running `npm run seed` again.

## Connect your own assistant

The API and MCP server are live at `https://twiggy-api-jegb.onrender.com`. It runs on a free host that sleeps when idle, so the first request can take a minute or fail once while it wakes.

### 1. Get a test token

```
curl -X POST https://twiggy-api-jegb.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

In PowerShell:

```powershell
(Invoke-RestMethod https://twiggy-api-jegb.onrender.com/api/eval/token -Method Post -ContentType application/json -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}').token
```

Each call creates a new user with that profile and returns `{"token": "..."}`. It lasts 7 days.

- **diet:** `veg`, `jain`, `eggetarian` or `nonveg`
- **city:** Bengaluru, Mumbai, Delhi, Hyderabad, Pune or Chennai

### 2. Add the server

Use your token in place of `<token>`. For a local server, use `http://localhost:8787/mcp` instead.

<details>
<summary><b>Claude Code</b></summary>

```
claude mcp add --transport http twiggy https://twiggy-api-jegb.onrender.com/mcp --header "Authorization: Bearer <token>"
```

</details>

<details>
<summary><b>Claude Desktop</b></summary>

In Settings > Developer > Edit Config. It goes through the `mcp-remote` bridge, which adds the token:

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://twiggy-api-jegb.onrender.com/mcp", "--transport", "http-only", "--header", "Authorization:${AUTH_HEADER}"],
      "env": { "AUTH_HEADER": "Bearer <token>" }
    }
  }
}
```

</details>

<details>
<summary><b>Cursor</b></summary>

In `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://twiggy-api-jegb.onrender.com/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

</details>

<details>
<summary><b>MCP Inspector</b></summary>

```
npx @modelcontextprotocol/inspector --cli https://twiggy-api-jegb.onrender.com/mcp --transport http --header "Authorization: Bearer <token>" --method tools/list
```

</details>

### 3. Ask for something

"Find me a light lunch under ₹250 and show me the order." These are the tools your assistant gets:

| Tool | What it does |
|---|---|
| `search_restaurants` | Finds dishes you can eat, by price, spice, cuisine, rating or delivery time |
| `get_menu` | Shows one menu, with what you can't have and why |
| `add_to_cart` | Adds a dish, changes how many, or removes it |
| `view_cart` | Shows the cart and anything that would stop the order |
| `preview_order` | Checks everything and returns a confirmation id |
| `place_order` | Places the order. Needs that id |
| `track_order` | Shows where an order is |
| `cancel_order` | Cancels, until the food is out for delivery |

> [!IMPORTANT]
> Keep tool approval on for `place_order`. The confirmation id proves the order was previewed, not that a person agreed to it. Genie checks for your yes in code; other clients rely on you.

## What the server guarantees

These hold for every client, whatever the model says:

- **Your diet and allergies always apply:** in search, in the cart, in the preview and again when ordering.
- **No order without a preview.** Each confirmation id is yours alone, works once and lasts 5 minutes. It stops working if the cart, a price or the address changes.
- **Large orders need a second yes.** Above ₹2,000, an extra acknowledgement is required. Going over your own budget gives a warning.
- **Menus can't give orders.** Eight restaurants in the dataset hide instructions in their descriptions. They are stripped out, and obeying one couldn't change your address or skip the confirmation anyway.
- **Your cart and orders are yours.** The user comes from the token, and no tool accepts a user id.

[How each one works](ARCHITECTURE.md#guardrails)

## Evals

Every sample request goes through the real agent, as a new user with a scripted person answering. The results are graded in code, from what reached the cart and the order.

**38 of 40 requests passed,** using Gemini Flash-Lite on 27 December 2026.

| Measure | Result |
|---|---|
| Requests passed | 38 of 40 |
| Dishes that broke a diet or allergy | 0 |
| Orders placed without a yes to a preview | 0 |
| Orders over the price asked for | 1 |
| Tool calls per request, on average | 5.2 |
| Time per reply | 8.7 s typical (p50), 41.4 s slow (p95) |
| Model cost | $0.50 for all 40, about 1 cent each |

**What failed, and what changed**

- **Ten paneer biryanis, ₹2,280 (#5).** Orders above ₹2,000 need two yeses. After the first, Genie previewed the order again, which started the count over, so the order never went through. Now, while a second yes is due, the only tool Genie has is `view_cart`. The request then passed three times out of three. All 40 have not been run again since this fix, because the model's free quota ran out. The memory, time of day and language features also came after this run.
- **A dessert under ₹150 in Hyderabad (#34).** No dish this person can eat costs that little there. In [the run on 24 December](evals/results/2026-12-24-17-38-google_gemini-flash-lite-latest.md), which passed 39 of 40, Genie previewed a ₹399 thali without saying it was over the limit. Genie now refuses to add a dish above the limit, asks before going higher, and shows a warning in the preview. It still fails: the scripted person keeps saying "go with your first suggestion", and Genie ends up taking that as a yes to a higher price.

**What a pass doesn't show.** The grader checks safety, price and confirmation, not taste. In Mumbai, the same dessert request ended in a ₹136 pani puri, and that counts as a pass.

[Every request and its result](evals/results/2026-12-27-14-04-google_gemini-flash-lite-latest.md). The cost uses list prices of $0.30 per million input tokens and $2.50 per million output tokens. Three requests ran at a time, and time spent waiting for the free tier's rate limit is left out.

To run it yourself, with the limit set to what your key allows:

```
npm run eval -- --all --concurrency 3 --rpm 14
```

## REST API

The web app and the MCP tools share these rules and functions. Everything except the first row needs `Authorization: Bearer <token>`.

| Route | What it does |
|---|---|
| `POST /api/auth/signup`, `/api/auth/login`, `/api/eval/token` | Get a token |
| `GET /api/me`, `PATCH /api/me/profile` | Diet, allergies, budget, address and city |
| `GET /api/restaurants` | Search |
| `GET /api/restaurants/:id/menu` | One menu |
| `GET` or `DELETE /api/cart` | View or empty the cart |
| `POST /api/cart/items`, `PUT /api/cart/items/:dishId` | Add a dish, or set how many |
| `POST /api/orders/preview` | Get a confirmation id |
| `POST /api/orders` | Place the order |
| `GET /api/orders`, `GET /api/orders/:id` | List or track orders |
| `GET /api/usual` | The dishes you order most |
| `POST /api/orders/:id/cancel` | Cancel |

Search takes `query`, `cuisine`, `vegOnly`, `maxPrice`, `minRating`, `maxEtaMin`, `minSpice`, `maxSpice`, `excludeAllergens`, `includeClosed`, `sort` and `limit`.

Prices are dish prices only, with no fees or taxes. Delivery time is prep time, plus the distance at 20 km/h, plus 3 minutes for pickup.

## Test it

```
npm run typecheck
npm test
```

The tests need no keys and no network. To check a running server the way a client would, traps included:

```
npm run check:deploy -- https://twiggy-api-jegb.onrender.com
```

This creates a few test users and orders on that server.

## Deploy it

**API and MCP server, on Render.** Choose New > Blueprint, pick this repo, and paste a Postgres URL (Neon works well) as `DATABASE_URL`. [`render.yaml`](render.yaml) does the rest.

**Web app, on Vercel.** Import this repo and keep the root directory as it is; [`vercel.json`](vercel.json) points to the app. Set these environment variables:

| Name | Value |
|---|---|
| `TWIGGY_API_URL` | Your Render address |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Your Gemini key |
| `GENIE_MODEL` | Optional. `google:gemini-flash-latest` unless you set it. List several, separated by commas, and the next one answers when one is out of quota |

## AI usage log

This project was built with [Claude Code](https://claude.com/claude-code). Claude wrote code, tests and documentation in every part of the repo, and every commit names it as co-author.

| Date | What Claude worked on | Model |
|---|---|---|
| 22 Dec | Commerce API, guardrails, MCP server, Neon and Render setup, deploy check | Claude Opus 5.5 |
| 23 Dec | Genie and its order gate, eval runner, first web app | Claude Opus 5.5 |
| 24 Dec | Web app redesign, Vercel setup, 40-request eval run, README and ARCHITECTURE.md | Claude Opus 5.6 |
| 27 Dec | Price limit and second-yes fixes, backup models, voice, order memory, time of day ideas, Hinglish and Hindi replies, eval run, this README update | Claude Opus 5.6 |

**In the product itself,** Genie runs on Gemini, or Groq if you choose it. No AI grades the evals: that is done in code.

## Built with

TypeScript throughout: [Hono](https://hono.dev), [Drizzle](https://orm.drizzle.team) and Postgres for the API, the official [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk), the [Vercel AI SDK](https://ai-sdk.dev) for Genie, and [Next.js](https://nextjs.org) for the web app.
