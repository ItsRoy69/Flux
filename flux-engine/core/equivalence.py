import re
import types
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any


MONEY_QUANTUM = Decimal("0.01")
_CAMEL_BOUNDARY = re.compile(r"([a-z0-9])([A-Z])")
_NUMERIC_PATTERN = re.compile(r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$")


@dataclass(frozen=True)
class EquivalenceResult:
    passed: bool
    expected_normalized: Any
    actual_normalized: Any
    differences: list[str]

    @property
    def feedback(self) -> str:
        if self.passed:
            return "Success"
        return "Equivalence mismatch:\n" + "\n".join(self.differences)


def canonical_key(key: str) -> str:
    """Convert common Java/Python field naming to snake_case."""
    separated = _CAMEL_BOUNDARY.sub(r"\1_\2", key.replace("-", "_"))
    return separated.replace(" ", "_").lower()


def _normalize_number(value: Any) -> Any:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float, Decimal)):
        number = Decimal(str(value))
    elif isinstance(value, str) and _NUMERIC_PATTERN.fullmatch(value.strip()):
        try:
            number = Decimal(value.strip())
        except InvalidOperation:
            return value
    else:
        return value

    return number.quantize(MONEY_QUANTUM, rounding=ROUND_HALF_UP)


def normalize_json(value: Any, _seen=None) -> Any:
    """Normalize JSON-like data without treating missing fields as defaults."""
    if _seen is None:
        _seen = set()
    if isinstance(value, dict):
        if id(value) in _seen:
            return "<circular-ref>"
        _seen = _seen | {id(value)}
        normalized = {}
        seen_canonical: dict[str, str] = {}
        for key, item in value.items():
            ck = canonical_key(str(key))
            if ck in seen_canonical and seen_canonical[ck] != str(key):
                raise ValueError(
                    f"Key collision after normalization: '{seen_canonical[ck]}' and '{key}' "
                    f"both normalize to '{ck}'"
                )
            seen_canonical[ck] = str(key)
            normalized[ck] = normalize_json(item, _seen)
        return normalized
    if isinstance(value, list):
        if id(value) in _seen:
            return "<circular-ref>"
        _seen = _seen | {id(value)}
        return [normalize_json(item, _seen) for item in value]
    return _normalize_number(value)


def _collect_differences(expected: Any, actual: Any, path: str = "$") -> list[str]:
    differences = []
    if isinstance(expected, dict) and isinstance(actual, dict):
        expected_keys = set(expected)
        for key in sorted(expected_keys - set(actual)):
            differences.append(f"{path}.{key}: missing; expected {expected[key]!r}")
        for key in sorted(expected_keys & set(actual)):
            differences.extend(_collect_differences(expected[key], actual[key], f"{path}.{key}"))
        return differences

    if isinstance(expected, list) and isinstance(actual, list):
        if len(expected) != len(actual):
            differences.append(f"{path}: expected {len(expected)} items, got {len(actual)}")
        for index, (expected_item, actual_item) in enumerate(zip(expected, actual)):
            differences.extend(_collect_differences(expected_item, actual_item, f"{path}[{index}]"))
        return differences

    if expected != actual:
        differences.append(f"{path}: expected {expected!r}, got {actual!r}")
    return differences


def compare_outputs(expected: Any, actual: Any) -> EquivalenceResult:
    expected_normalized = normalize_json(expected)
    actual_normalized = normalize_json(actual)
    differences = _collect_differences(expected_normalized, actual_normalized)
    return EquivalenceResult(
        passed=not differences,
        expected_normalized=expected_normalized,
        actual_normalized=actual_normalized,
        differences=differences,
    )


def load_module_from_source(source: str, module_name: str) -> types.ModuleType:
    """Compile candidate Python source into an isolated in-memory module."""
    module = types.ModuleType(module_name)
    module.__file__ = f"<{module_name}>"
    # WARNING: exec() runs untrusted candidate code in the current process.
    # In production, sandbox this call (e.g., restricted __builtins__, subprocess with resource limits).
    exec(compile(source, module.__file__, "exec"), module.__dict__)
    return module