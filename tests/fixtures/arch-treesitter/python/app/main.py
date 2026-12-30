from pkg.mod import helper


def compute(items):
    total = 0

    def add(value):
        return value + total

    for item in items:
        total = add(item)

    return total


result = compute([1, 2])
