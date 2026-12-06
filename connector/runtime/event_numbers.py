"""Private selected-event carriage; the frozen surface SDK remains unchanged."""
from decimal import Decimal
import math

MARKER = '__craftmax_decimal_v1__'
BASE = 1_000_000_000


def pack_event(value, _depth=0):
    """Detach JSON data, escaping literal markers and preserving binary64 numbers.

    Decimal uses the shortest round-trip repr, never context-dependent arithmetic.
    Mantissa limbs avoid both the CBOR integer limit and AIDE's JSON-safe limit.
    The receiving Node relay must unpack BEFORE delivery to a backend policy.
    """
    if _depth > 48:
        raise ValueError('selected-event nesting limit')
    if type(value) is float:
        if not math.isfinite(value):
            raise ValueError('nonfinite selected-event number')
        if value.is_integer():
            return int(value)
        sign, digits, exp = Decimal(repr(value)).as_tuple()
        coefficient = int(''.join(map(str, digits)))
        high, low = divmod(coefficient, BASE)
        return {MARKER: dict(mantissa=[sign, high, low], exp=exp)}
    if type(value) is dict:
        if not all(type(k) is str for k in value):
            raise ValueError('selected-event keys must be text')
        if MARKER in value:
            return {MARKER: dict(object=[[k, pack_event(v, _depth + 1)] for k, v in value.items()])}
        return {k: pack_event(v, _depth + 1) for k, v in value.items()}
    if type(value) is list:
        return [pack_event(v, _depth + 1) for v in value]
    if value is None or type(value) in (bool, int, str):
        return value
    raise ValueError('selected-event value is not JSON')
