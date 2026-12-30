"""Package init."""
__all__ = ["package_helper"]

from .mod import Exported


def package_helper():
    return Exported()


def _package_private():
    return 1
