"""The local Brent root finder must give the same answers as scipy's brentq (which it replaces)."""
import math

import pytest

from app.calc.solvers import brentq


def test_finds_simple_roots():
    assert math.isclose(brentq(lambda x: x * x - 2, 0, 2), math.sqrt(2), rel_tol=1e-12)
    assert math.isclose(brentq(lambda x: math.cos(x) - x, 0, 1), 0.7390851332151607, rel_tol=1e-11)


def test_returns_an_end_point_that_is_a_root():
    assert brentq(lambda x: x, 0.0, 1.0) == 0.0
    assert brentq(lambda x: x - 1, 0.0, 1.0) == 1.0


def test_same_sign_is_a_value_error_like_scipy():
    with pytest.raises(ValueError, match="different signs"):
        brentq(lambda x: x * x + 1, -1, 1)


def test_non_convergence_is_a_runtime_error():
    with pytest.raises(RuntimeError):
        brentq(lambda x: x ** 3 - 1e-9, -1, 5, xtol=1e-300, rtol=0.0, maxiter=3)


@pytest.mark.parametrize("fn,a,b,xtol", [
    (lambda x: x ** 3 - 2 * x - 5, 2, 3, 2e-12),
    (lambda x: math.exp(x) - 10, 0, 5, 1e-7),
    (lambda x: math.tanh(5 * (x - 0.3)), -2, 2, 1e-12),
    (lambda x: 1 / x - 3, 0.01, 5, 1e-12),
    (lambda x: x - 0.123456789 + 0.01 * math.sin(40 * x), 0, 1, 1e-7),
])
def test_matches_scipy(fn, a, b, xtol):
    optimize = pytest.importorskip("scipy.optimize")
    assert brentq(fn, a, b, xtol=xtol) == pytest.approx(optimize.brentq(fn, a, b, xtol=xtol), abs=1e-12)
