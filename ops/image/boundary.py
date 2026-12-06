"""Apply the repository's partner vocabulary fence to the install document."""
from pathlib import Path

FORBIDDEN = ('aide-harness', 'cogletd', 'coglet', 'coworld')


def check(path):
    text = Path(path).read_text().lower()
    if any(word in text for word in FORBIDDEN):
        raise ValueError('operator install document violates partner boundary')


if __name__ == '__main__':
    try:
        check(Path(__file__).parent / 'INSTALL.md')
    except ValueError as error:
        raise SystemExit(str(error))
    print('PASS operator install partner boundary (6 forbidden terms, 0 matches)')
