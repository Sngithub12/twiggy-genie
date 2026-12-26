# Twiggy Genie
Food ordering from any MCP client or from the Genie web chat.

- Live app: https://twiggy-genie-alpha-lemon.vercel.app
- MCP endpoint: https://twiggy-genie-alpha-lemon.vercel.app/mcp (Streamable HTTP, bearer token)
- Test login: TODO email / TODO password

## Setup
Needs Node 20.6+ and a Postgres database.

    cp .env.example .env    # set DATABASE_URL and ANTHROPIC_API_KEY (or GEMINI_API_KEY)
    npm install
    npm run seed
    npm run dev             # http://localhost:3000
    npm test
    npm run eval            # 30 intents; in-memory database, real model calls

## Get a test token
    curl -X POST https://twiggy-genie-alpha-lemon.vercel.app/api/eval/token \
      -H "content-type: application/json" \
      -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

Use the token as the bearer token in MCP Inspector (`npx @modelcontextprotocol/inspector`).

Tools: search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order, cancel_order.

## Evals
Latest run (26 Dec 2026): 30/30 tasks, 0 constraint violations, 5.7 tool calls and 12.3 s per intent,
1,081,663 input and 45,645 output tokens. Details in EVALS.md.

Read with care: scoring is rule-based. It checks diet, allergens, the max total and confirmation,
not whether the dish matches the wording (spice, delivery time, "biryani"). The script also sends a
follow-up asking Genie to choose a dish when it has not previewed one.

## Feature status
| Item | Status |
|---|---|
| Auth and profile, commerce logic, MCP server, agent, guardrails, evals | Done |
| Visible tool trace | Done; reply text is not streamed token by token |
| Preference memory, pushed live tracking, voice, group orders | Not built |

## Known limits
- ETA is measured from the city centre; the typed address is not geocoded.
- Only `is_open` marks a restaurant closed; `open_hours` is not enforced.
- Allergies typed in chat but missing from the profile are left to the model, not enforced in code.
- Tokens do not expire and there is no rate limiting.

Twiggy Genie: food ordering from any MCP client or its web chat, with diet, allergen and confirmation rules enforced in code.
Built with TypeScript, Express, Postgres and the MCP SDK; 30/30 on rule-based sample evals.
Next: enforce allergies typed in chat, real geocoding, and preference memory.

## AI usage log
- Claude (claude.ai chat) wrote the schema, application code, web page, tests, eval script and these docs, and fixed build and logic errors.
- I set up the database, repository and deployment, ran the app and evals, and reported failures.
- Genie itself calls a hosted LLM at runtime.
