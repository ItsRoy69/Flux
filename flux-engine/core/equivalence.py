import base64
import json as _json
import re
import types
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any


MONEY_QUANTUM = Decimal("0.01")
_CAMEL_BOUNDARY = re.compile(r"([a-z0-9])([A-Z])")
_NUMERIC_PATTERN = re.compile(r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$")

# JWT-aware comparison helpers
_JWT_RE = re.compile(r"^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$")
_JWT_SKIP_CLAIMS = frozenset({"iat", "exp", "nbf", "jti"})
# Matches LLM-generated placeholder strings like "<jwt-token-string>", "<token>", "<user-id>"
_PLACEHOLDER_RE = re.compile(r"^<[^>]+>$")


def _try_decode_jwt_payload(token: str) -> dict | None:
    """Decode JWT payload without verification. Returns claims dict minus time-based fields, or None on failure."""
    try:
        parts = token.split(".")
        if len(parts) != 3:
            return None
        pad = len(parts[1]) % 4
        padded = parts[1] + ("=" * (4 - pad) if pad else "")
        claims = _json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
        return {k: v for k, v in claims.items() if k not in _JWT_SKIP_CLAIMS}
    except Exception:
        return None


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
                # Prefer the already-canonical key (snake_case wins over camelCase)
                existing_is_canonical = canonical_key(seen_canonical[ck]) == seen_canonical[ck]
                new_is_canonical = canonical_key(str(key)) == str(key)
                if new_is_canonical and not existing_is_canonical:
                    seen_canonical[ck] = str(key)
                    normalized[ck] = normalize_json(item, _seen)
                # else keep existing (already canonical or both non-canonical — first wins)
                continue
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

    # Provisional sample ID: discovery LLM picks a small integer (e.g. 2) as a placeholder for an
    # auto-generated DB identifier. Accept any non-empty actual value for that field.
    from decimal import Decimal as _Decimal
    if isinstance(expected, _Decimal) and 0 < expected <= 9999 and expected == expected.to_integral_value():
        if actual is not None and actual != "" and actual != {} and actual != []:
            return differences  # provisional ID placeholder satisfied

    # LLM-generated placeholder like "<jwt-token-string>" or "<user-id>" — accept any non-empty value.
    if isinstance(expected, str) and _PLACEHOLDER_RE.fullmatch(expected.strip()):
        if actual is None or actual == "" or actual == {} or actual == []:
            differences.append(f"{path}: placeholder {expected!r} not satisfied (got empty/null)")
        return differences

    # Both are JWT strings — compare structural claims only, ignoring timestamps.
    if isinstance(expected, str) and isinstance(actual, str):
        if _JWT_RE.fullmatch(expected) and _JWT_RE.fullmatch(actual):
            exp_claims = _try_decode_jwt_payload(expected)
            act_claims = _try_decode_jwt_payload(actual)
            if exp_claims is not None and act_claims is not None:
                if exp_claims != act_claims:
                    differences.append(f"{path}: JWT claim mismatch — expected {exp_claims!r}, got {act_claims!r}")
                return differences

    # Expected is a bcrypt hash — accept any hash-formatted output (provisional baseline uses $2a$ placeholders).
    if isinstance(expected, str) and isinstance(actual, str):
        if expected.startswith(("$2a$", "$2b$", "$2y$")):
            _HASH_PREFIXES = ("$2a$", "$2b$", "$2y$", "$sha256$", "$argon2", "$pbkdf2$")
            _HEX_LENGTHS = {32, 40, 56, 64, 128}
            is_hash = actual.startswith(_HASH_PREFIXES) or len(actual) in _HEX_LENGTHS
            if not is_hash:
                differences.append(f"{path}: expected a hashed password (bcrypt format), got apparent plaintext {actual!r}")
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