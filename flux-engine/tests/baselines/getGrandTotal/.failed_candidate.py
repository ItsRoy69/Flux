from decimal import Decimal, InvalidOperation
from typing import Any, Dict, List


def _to_decimal(value: Any) -> Decimal:
    """
    Safely convert a numeric value to Decimal.
    Strings are passed directly to Decimal, while other types are first
    converted to string to avoid binary floating‑point issues.
    """
    try:
        return Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        return Decimal('0')


def calculate_getGrandTotal(request: Dict[str, Any]) -> Dict[str, Any]:
    """
    Compute the grand total of an order based on the supplied request payload.

    Expected output keys:
        - sub_total
        - total_shipping
        - total_sales_tax
        - order_other_adjustment_total
        - order_global_adjustments
        - grand_total
    """
    # ---- sub_total ---------------------------------------------------------
    order_items: List[Dict[str, Any]] = request.get("orderItems", [])
    sub_total = sum(
        (
            _to_decimal(item.get("unitPrice", 0))
            * _to_decimal(item.get("quantity", 0))
        )
        for item in order_items
    , Decimal('0'))

    # ---- total_shipping -----------------------------------------------------
    ship_groups: List[Dict[str, Any]] = request.get("shipGroups", [])
    total_shipping = sum(
        (_to_decimal(group.get("shippingCost", 0)) for group in ship_groups)
    , Decimal('0'))

    # ---- adjustments --------------------------------------------------------
    adjustments: Dict[str, Any] = request.get("adjustments", {})
    total_sales_tax = _to_decimal(adjustments.get("salesTax", 0))
    order_other_adjustment_total = _to_decimal(adjustments.get("otherAdjustment", 0))
    order_global_adjustments = _to_decimal(adjustments.get("globalAdjustment", 0))

    # ---- grand_total --------------------------------------------------------
    grand_total = (
        sub_total
        + total_shipping
        + total_sales_tax
        + order_other_adjustment_total
        + order_global_adjustments
    )

    # Convert Decimals back to plain Python numbers (float) for the response.
    # Using float is acceptable for the test expectations; if exact string
    # representation is required, replace float() with str().
    return {
        "sub_total": float(sub_total),
        "total_shipping": float(total_shipping),
        "total_sales_tax": float(total_sales_tax),
        "order_other_adjustment_total": float(order_other_adjustment_total),
        "order_global_adjustments": float(order_global_adjustments),
        "grand_total": float(grand_total),
    }