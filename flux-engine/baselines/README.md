# Baselines

Golden fixtures for T3 validation. Each fixture is one known-correct execution of the legacy Java `getGrandTotal` method — real inputs paired with the verified Java output. The validator runs the generated Python against all fixtures and compares results with decimal tolerance.

---

## Directory Layout

```
baselines/
├── README.md
└── getGrandTotal/
    ├── case_01_simple.json
    ├── case_02_shipping.json
    ├── case_03_tax.json
    ├── case_04_adjustment.json
    ├── case_05_global_adjustment.json
    ├── case_06_combined.json
    └── case_07_percentage_adjustment.json
```

Each file is a self-contained test case: input cart state + expected Java output.

---

## Fixture Format

```json
{
  "input": {
    "cart_lines": [{"item_sub_total": "120.00"}],
    "ship_info":  [{"ship_estimate": "10.00", "total_tax": "8.40"}],
    "adjustments": [{"amount": "-10.00"}],
    "global_adjustments": [{"amount": "2.00", "ship_group_seq_id": null}]
  },
  "expected": {
    "sub_total": "120.00",
    "total_shipping": "10.00",
    "total_sales_tax": "8.40",
    "order_other_adjustment_total": "-10.00",
    "order_global_adjustments": "2.00",
    "grand_total": "130.40"
  }
}
```

`expected` values are the authoritative Java output. All amounts are decimal strings, not floats.

---

## Validation Behavior

T3 loads all fixtures from this directory, calls the generated Python function with each `input`, and compares the return value against `expected` using decimal-normalized comparison (tolerance: 0.01).

- **Pass** — all fields match within tolerance
- **Fail** — any field diverges; diff is logged to the parity report

Known: `case_07_percentage_adjustment.json` currently fails due to LLM rounding on percentage-based adjustments. This is a prompt-engineering issue, not a fixture bug — do not modify the expected values.

---

## Legacy Baseline Adapter

For `java_executed` equivalence mode, an external adapter executes the actual Java method and returns the output. This is the source of truth used to verify or regenerate fixtures.

The adapter reads one JSON object from stdin, executes the legacy method, and writes one JSON object to stdout. Diagnostics go to stderr only.

**OFBiz adapter:** [FluxBaselineAdapter.java](../../ofbiz-framework/applications/order/src/test/java/org/apache/ofbiz/order/flux/FluxBaselineAdapter.java)

Build it:

```cmd
cd /d C:\path\to\flux\ofbiz-framework
gradlew.bat :applications:order:compileTestJava
```

Run it:

```cmd
type case_01_simple.json | java -cp "<ofbiz-runtime-classpath>" org.apache.ofbiz.order.flux.FluxBaselineAdapter
```

Invoke via CLI:

```bash
python flux-engine/server.py migrate \
  --file ofbiz-framework/applications/order/src/main/java/org/apache/ofbiz/order/shoppingcart/ShoppingCart.java \
  --target getGrandTotal \
  --baseline-mode java_executed \
  --baseline-command "<adapter command>"
```

Flux fails closed when the adapter is missing, exits non-zero, returns invalid JSON, or returns a non-object.

---

## Adding Fixtures

1. Run the legacy adapter with the new input to get the authoritative expected output.
2. Create `case_NN_<description>.json` in `getGrandTotal/` using the format above.
3. Verify with `pytest flux-engine/tests/test_golden_equivalence.py`.

Do not hand-author `expected` values — they must come from the Java execution.
