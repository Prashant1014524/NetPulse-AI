import math
import re
from collections import Counter
from collections.abc import Iterable


def term_counts(text: str) -> Counter[str]:
    return Counter(re.findall(r"[a-z][a-z0-9]{2,}", text.lower()))


def inverse_document_frequency(documents: Iterable[Counter[str]]) -> dict[str, float]:
    documents = list(documents)
    frequencies = Counter(term for document in documents for term in document)
    return {
        term: math.log((1 + len(documents)) / (1 + frequency))
        for term, frequency in frequencies.items()
    }


def normalized_vector(counts: Counter[str], weights: dict[str, float]) -> dict[str, float]:
    vector = {term: count * weights[term] for term, count in counts.items() if weights.get(term)}
    length = math.sqrt(sum(value * value for value in vector.values()))
    return {term: value / length for term, value in vector.items()}
