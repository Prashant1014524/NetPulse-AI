import json
from functools import lru_cache
from pathlib import Path

from embeddings.tfidf import inverse_document_frequency, normalized_vector, term_counts


@lru_cache(maxsize=1)
def case_index():
    path = Path(__file__).resolve().parents[2] / "data" / "cases.json"
    cases = json.loads(path.read_text(encoding="utf-8"))
    documents = [term_counts(f"{case['symptom']} {case['category']} {case['concept']}") for case in cases]
    weights = inverse_document_frequency(documents)
    return weights, [(case, normalized_vector(document, weights)) for case, document in zip(cases, documents)]


def related_cases(case_id: str, symptom: str, category: str) -> list[dict[str, str]]:
    weights, cases = case_index()
    query = normalized_vector(term_counts(f"{symptom} {category}"), weights)
    ranked = []
    for case, vector in cases:
        if case["caseId"] == case_id:
            continue
        similarity = sum(value * vector.get(term, 0.0) for term, value in query.items())
        if similarity > 0:
            ranked.append((similarity, case))

    ranked.sort(key=lambda result: (-result[0], result[1]["caseId"]))
    return [{field: case[field] for field in ("caseId", "concept", "symptom")} for _, case in ranked[:3]]
