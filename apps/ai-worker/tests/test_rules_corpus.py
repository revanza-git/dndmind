import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from rag import rules


class FakeRulesConnection:
    def __init__(self, rows):
        self.rows = rows

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, traceback):
        return False

    def execute(self, sql, params):
        if "FROM rules_chunks" not in sql:
            raise AssertionError("rules search must read from rules_chunks")
        if "JOIN rules_documents" not in sql or "JOIN selected_source" not in sql:
            raise AssertionError("rules search must include document and source metadata")
        return FakeRulesCursor(self.rows)


class FakeRulesCursor:
    def __init__(self, rows):
        self.rows = rows

    def fetchall(self):
        return self.rows


class RulesCorpusTests(unittest.TestCase):
    def test_discovers_markdown_with_category_title_and_stable_hash(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "Gameplay").mkdir()
            path = root / "Gameplay" / "ability-checks.md"
            path.write_text("# Ability Checks\n\nRoll a d20 and add modifiers.", encoding="utf-8")

            documents = rules.discover_markdown_documents(root)

        self.assertEqual(len(documents), 1)
        self.assertEqual(documents[0].path, "Gameplay/ability-checks.md")
        self.assertEqual(documents[0].category, "Gameplay")
        self.assertEqual(documents[0].title, "Ability Checks")
        self.assertEqual(documents[0].content_hash, rules.hash_content("# Ability Checks\n\nRoll a d20 and add modifiers."))

    def test_search_rules_returns_srd_citation_metadata(self):
        chunk_id = uuid4()
        document_id = uuid4()
        rows = [
            {
                "chunk_id": chunk_id,
                "document_id": document_id,
                "title": "Ability Checks",
                "category": "Gameplay",
                "path": "Gameplay/ability-checks.md",
                "heading": "Advantage and Disadvantage",
                "content": "Sometimes a special ability or spell tells you that you have advantage or disadvantage.",
                "ruleset": "dnd5e",
                "version": "2014-srd-5.1",
                "license_name": "Creative Commons Attribution 4.0 International",
                "license_url": "https://creativecommons.org/licenses/by/4.0/",
                "source_url": "https://github.com/oldmanumby/dnd.srd.5.1",
                "score": 0.91,
            }
        ]

        with (
            patch("rag.rules.embed_query", return_value=[0.1]),
            patch("rag.rules.vector_literal", return_value="[0.1]"),
            patch("rag.rules.psycopg.connect", return_value=FakeRulesConnection(rows)),
        ):
            results = rules.search_rules_corpus("advantage", 4)

        self.assertEqual(results[0]["chunk_id"], chunk_id)
        citation = results[0]["citation"]
        self.assertEqual(citation["source"], "rules")
        self.assertEqual(citation["citationType"], "rules")
        self.assertEqual(citation["ruleset"], "dnd5e")
        self.assertEqual(citation["version"], "2014-srd-5.1")
        self.assertEqual(citation["path"], "Gameplay/ability-checks.md")


if __name__ == "__main__":
    unittest.main()
