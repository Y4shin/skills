from .helper import shared

import pkg.other


def use_shared():
    return shared()


def attribute_trap(holder):
    return holder.shared()


def dotted_trap():
    return pkg.other.shadowed()
