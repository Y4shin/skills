"""Module doc."""
__all__ = ["Exported", "helper"]

import os
import pkg.helper as ph

from .helper import shared as shared_alias

_CONSTANT = 1
__mangled = 2


def helper(value):
    def inner():
        local = value + _CONSTANT
        return local

    return inner()


class Exported:
    def __init__(self):
        self.value = 1

    def _private(self):
        return self.value

    def __mangled(self):
        return 1

    def run(self):
        return helper(shared_alias()) + ph.shared()
