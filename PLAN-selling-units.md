# Pava OS: selling units (bags, bars, plates)

Proposed item 9 for `PLAN.md`. Same rules as the rest of the plan: one patch,
`git apply`-able, additive migration only, audit calls on every stock and money
path, README and this plan updated in the same patch. Nothing here is built yet.

| # | Item | Needs a migration | Status |
| --- | --- | --- | --- |
| 9 | [Selling units](#9-selling-units) | yes | proposed, open questions below |

## 9. Selling units

**Problem.** Some goods are sold in more than one unit, and the prices do not
follow from each other:

| Example | Sold as |
| --- | --- |
| MS plate | Full, Half (the half is not half the full price) |
| Round bar | Full bar (40 ft), per foot (foot x 40 is not the full price); a half is 20 ft at the foot price |
| Nails | 50 kg bag, per kg (bag price / 50 is not the kg price) |

The numbers above are today's prices. **Prices are data, not design:** each
selling unit has its own price, edited like any other price, with history.

Quantities cannot simply become decimals. 0.5 of a plate would be priced at half
the full price, which is wrong, and fractions bring back the drift the
whole-number rule (README, *Domain rules*) was introduced to remove.

**Design.**

- **Whole numbers stay.** Each converted product counts stock in the smallest
  unit it is sold in (plates in halves, bars in feet, nails in kg). Every stock
  column stays `Int`.
- **Selling units per product** (`ProductSaleUnit`): a name, how many stock units
  it contains, its own whole-shilling price, an order, and which one is the unit
  stock is usually received in. Products with no selling units behave exactly as
  today.
- **Receiving is in the pack, at the pack's cost.** The receive screen defaults to
  the receive unit ("1 bag", "10 bars", "5 full plates") and takes the cost per
  that unit from the supplier's invoice. Nobody types 50 kg or works out a
  per-kg or per-foot cost. Receiving in any selling unit is allowed.
- **Cost is kept as what was paid.** A batch stores `costTotal` and
  `costRemaining` (whole shillings). Selling `n` of the `r` stock units left
  takes `round(costRemaining x n / r)` from the batch, and the last units take the
  exact remainder, so a batch always sums to exactly what was paid. No rounding
  drift, no gained or lost shillings. Per-unit cost is derived for reports only.
  Existing batches backfill exactly: `costTotal = unitCost x quantityReceived`,
  `costRemaining = unitCost x remainingQuantity`.
- **A sale line records the unit sold.** `DocumentItem` gets the unit's name and
  how many stock units one contains; `qty` stays the whole number the customer
  sees ("2 x Half plate"), stock drawn is `qty x contained`, and the line total
  is `qty x unitPrice`, both whole numbers. The negotiated line price still
  works: the unit's price is the list price, as `basePrice` is today. Returns
  work in the unit the line was sold in and restock `qty x contained`.
- **Stock reads in the shop's terms**, not raw counts: "2 bags + 37 kg",
  "2 full + 1 half", "2 bars + 15 ft" (largest unit first, the rest in the
  next, and so on). The reorder planner and thresholds stay in stock units.
- **Half a round bar** has no price of its own. The POS gets a "1/2 bar" shortcut
  that fills in 20 ft at the foot price. A real Half unit with its own price is
  possible if wanted.
- **Prices change, so changing them is easy.** Selling-unit price edits are
  recorded in price history (`ProductPriceHistory` gains a nullable sale-unit
  reference). Because the unit prices are independent, there is a bulk update:
  pick products (by family, category or selection) and set a unit's price to a
  value, or raise it by an amount or percentage rounded to whole shillings.
  Preview before applying, audited like single edits.
- **Setting up** many products: copy one product's selling units to a family,
  category or selection.
- **Converting existing stock** is opt-in per product and runs in one
  transaction per product: stock, batch quantities and remaining quantities are
  multiplied by the factor, batch costs are preserved exactly through
  `costTotal`, and an audit entry records before and after. Past documents are
  untouched (they keep their own quantities and units).

**Expected to touch.** `Product`, `InventoryBatch`, `InventoryMovement`,
`DocumentItem`, `ReturnItem`, `ProductPriceHistory`; `InventoryService`
(receiving, FIFO consumption, restock), `PosSalesService`, `DocumentsService`,
`ReturnsService`, `reorder.calc.ts`; on the web the POS, quote form, product
form, receive drawer, stock badge, thermal and PDF documents, and the dashboard
(its "units sold" adds up quantities, which stops meaning anything when bags and
kilos mix, so products with several selling units show revenue only).

**Rules.**

- Money and quantities stay whole numbers (`Int`); this item adds no decimal
  column.
- Stock can only go down by whole stock units: selling a full bar needs 40 ft
  on hand; one foot left cannot satisfy a full.
- A batch's `costRemaining` is zero exactly when its remaining quantity is zero.
- Every conversion, receive, sale, return and bulk price change is audited.

**Done when.**

- Receiving "1 bag" at 5,900 then selling 1 kg, 12 kg and the rest leaves the
  batch at zero cost remaining and the three costs sum to 5,900.
- Three full plates (6 halves), one half sold, reads "2 full + 1 half".
- A 40 ft bar received at 1,801 and sold as 1 ft then 39 ft costs 1,801 in total.
- Returning 1 half plate puts 1 stock unit back; returning 1 foot puts back 1.
- A bulk +5% on a unit's price shows a preview and lands in price history.
- Products that were not converted behave exactly as before.
- There are no automated tests yet, so this item ships with a test script for
  the cost-split and stock-reading rules.

## Open questions

1. **Round bars.** Is every size 40 ft, with only the full price changing by
   size? Is the "1/2 bar" shortcut enough, or should there be a real Half unit
   with its own price?
2. **Which products** to convert first: all MS plates, round bars and nails? Are
   they in categories or families that can be selected?
3. **Cost display.** Reports will show per-unit cost derived from batches (for
   example per foot). Is whole-shilling rounding for that display acceptable?
4. **Order.** Build this before or after items 7 and 8 are deployed and checked
   in the browser? It changes stock and money paths, so I would rather it lands on
   a dashboard you have already looked at.
