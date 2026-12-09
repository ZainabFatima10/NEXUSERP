"""
NEXUS ERP — build customer Q&A from the complaint taxonomy.

Writes data/qa/category_qa.jsonl: question/answer pairs for the customer
Q&A path (POST /api/rag/query searches doc_type 'qa'), derived only from
taxonomy.py — each category's description, subtypes, required details and
guidance. No policy, timeline or fee is invented here; regenerate after a
taxonomy change:

    python -m rag.build_category_qa
    # then upload: Admin -> RAG -> Ingest, or POST /api/rag/ingest

The hand-written data/qa/seed_qa.jsonl stays the place for answers that
need real DISCO policy (payment methods, resolution times, ...).
"""
import json
import os
import sys

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BASE_DIR)
from taxonomy import TAXONOMY  # noqa: E402

OUT_FILE = os.path.join(BASE_DIR, "data", "qa", "category_qa.jsonl")
SOURCE = "taxonomy_qa"

FIELD_LABELS = {
    "account_or_reference_number": "your account or bill reference number",
    "billing_month": "the billing month",
    "disputed_amount": "the amount you are disputing",
}


def _field(name: str) -> str:
    return FIELD_LABELS.get(name, name.replace("_", " "))


def _join(items) -> str:
    items = list(items)
    if len(items) <= 1:
        return "".join(items)
    return ", ".join(items[:-1]) + " and " + items[-1]


def _how_to_file(category: str, info: dict) -> str:
    parts = [f"File it as a {category} complaint in the Customer Portal, by voice or chat."]
    if info.get("required_fields"):
        parts.append(f"Have ready: {_join(_field(f) for f in info['required_fields'])}.")
    if info.get("guidance"):
        parts.append(info["guidance"])
    return " ".join(parts)


def build() -> list:
    rows = []

    def add(question, answer, category, language="en"):
        rows.append({"question": question, "answer": answer, "category": category,
                     "language": language, "source": SOURCE})

    for category, info in TAXONOMY.items():
        subtypes = info.get("subtypes", [])
        how = _how_to_file(category, info)

        add(f"What counts as a {category.lower()} complaint?",
            f"{info['description']} It covers: {_join(subtypes)}." if subtypes else info["description"],
            category)

        if info.get("required_fields"):
            add(f"What details do I need to file a {category.lower()} complaint?",
                f"Please have {_join(_field(f) for f in info['required_fields'])}. "
                + (info.get("guidance") or ""), category)

        for subtype in subtypes:
            add(f"How do I report {subtype}?", how, category)

        for phrase in info["example_phrases"].get("en", []):
            add(f"{phrase[0].upper()}{phrase[1:]}. What should I do?", how, category)
        for phrase in info["example_phrases"].get("roman_ur", []):
            add(f"{phrase[0].upper()}{phrase[1:]}, kya karoon?", how, category, language="roman_ur")

    add("What kinds of complaints can I file here?",
        "You can file complaints about: " + _join(
            f"{c.lower()} ({_join(i.get('subtypes', [])[:2])})" for c, i in TAXONOMY.items())
        + ". Describe the problem by voice or chat and it is sorted into the right category automatically.",
        None)
    return rows


def main():
    rows = build()
    os.makedirs(os.path.dirname(OUT_FILE), exist_ok=True)
    with open(OUT_FILE, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"Wrote {len(rows)} Q&A pairs -> {OUT_FILE}")


if __name__ == "__main__":
    main()
