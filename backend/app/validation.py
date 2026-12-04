import re

GSTIN_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
GSTIN_PATTERN = re.compile(
    r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$"
)


def is_valid_gstin(value: str) -> bool:
    gstin = value.strip()
    if not GSTIN_PATTERN.fullmatch(gstin):
        return False
    try:
        total = 0
        for index, character in enumerate(gstin[:14]):
            product = GSTIN_ALPHABET.index(character) * (
                1 if index % 2 == 0 else 2
            )
            total += product // 36 + product % 36
        expected = GSTIN_ALPHABET[(36 - total % 36) % 36]
        return gstin[-1] == expected
    except ValueError:
        return False
