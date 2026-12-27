# Architecture

```mermaid
flowchart LR
  W[Web chat] -->|/api/chat| G[Genie agent]
  X[External MCP client] -->|/mcp + bearer token| M[MCP tools]
  G -->|in-memory MCP| M
  G <--> L[LLM]
  M --> S[Service layer + guardrails]
  S --> D[(Postgres)]
```
One Express app. Genie and external clients call the same eight tools, so the commerce rules are identical.

## Data model
users (profile, location, password hash), tokens (hashed), restaurants, dishes, cart_items,
confirmations (cart hash, expiry, used_at), orders. Carts and orders are keyed by user.

## Guardrails
- Diet and allergens are checked when adding to the cart, at preview and at placing.
- A confirmation id is tied to the user and a hash of the address and cart, expires in 5 minutes and is consumed in the same SQL statement that inserts the order.
- Orders above 2000 need `acknowledged_total`. In Genie the user must also type the amount.
- Restaurant descriptions are never returned by a tool, so injected text does not reach the model.
- Genie blocks `place_order` unless the latest message is an explicit yes and the preview came from an earlier turn.

## Trade-offs
- The MCP server cannot know whether an external client's user said yes; it only enforces preview then place.
- Order status is computed from elapsed time, so no background worker is needed.
- One restaurant per cart.
- Chat history is held by the browser. A user could alter it, but service checks still apply to their own account.
- Clearing the cart is a separate statement from creating the order.

## Ask or act
The prompt tells Genie to ask one question only when a request is too vague to search, and otherwise to act.
Ordering is never left to that judgement: code requires the yes.

## Failures found and fixed
- A small order demanded a typed total because the model filled an optional field; the gate now checks the amount.
- The eval reported 11/30 because the scorer never read the preview total, so it never approved an order.

## Data model diagram
```mermaid
erDiagram
  users ||--o{ tokens : has
  users ||--o{ cart_items : has
  users ||--o{ confirmations : gets
  users ||--o{ orders : places
  restaurants ||--o{ dishes : serves
  dishes ||--o{ cart_items : "added as"
```
