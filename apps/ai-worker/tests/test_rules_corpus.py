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


class FakeMonsterUpsertCursor:
    def __init__(self):
        self.statements = []

    def execute(self, sql, params=None):
        self.statements.append((sql, params))
        return self

    def fetchone(self):
        if "FROM rules_chunks" in self.statements[-1][0]:
            return {"id": uuid4()}
        return None


def monster_document() -> rules.RulesMarkdownDocument:
    return rules.RulesMarkdownDocument(
        path="Monsters/goblin.md",
        title="Goblin",
        category="Monsters",
        ordinal=0,
        content=(
            "# Goblin\n\n"
            "*Small humanoid (goblinoid), neutral evil*\n\n"
            "**Armor Class** 15 (leather armor, shield)\n"
            "**Hit Points** 7 (2d6)\n"
            "**Speed** 30 ft.\n\n"
            "| STR | DEX | CON | INT | WIS | CHA |\n"
            "|---|---|---|---|---|---|\n"
            "| 8 (-1) | 14 (+2) | 10 (+0) | 10 (+0) | 8 (-1) | 8 (-1) |\n\n"
            "**Skills** Stealth +6\n"
            "**Senses** darkvision 60 ft., passive Perception 9\n"
            "**Languages** Common, Goblin\n"
            "**Challenge** 1/4 (50 XP)\n\n"
            "***Nimble Escape.*** The goblin can take the Disengage or Hide action as a bonus action on each of its turns.\n\n"
            "## Actions\n\n"
            "***Scimitar.*** Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 slashing damage.\n\n"
            "***Shortbow.*** Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target. Hit: 5 piercing damage.\n"
        ),
        content_hash="hash",
    )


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

    def test_extracts_common_actions_from_srd_headings(self):
        document = rules.RulesMarkdownDocument(
            path="Combat/actions-in-combat.md",
            title="Actions in Combat",
            category="Combat",
            ordinal=0,
            content=(
                "# Actions in Combat\n\n"
                "When you take your action on your turn, you can take one of the actions presented here.\n\n"
                "## Attack\n\n"
                "With this action, you make one melee or ranged attack.\n\n"
                "## Dash\n\n"
                "When you take the Dash action, you gain extra movement for the current turn.\n\n"
                "## Ready\n\n"
                "Sometimes you want to get the jump on a foe or wait for a particular circumstance."
            ),
            content_hash="hash",
        )

        extracted = rules.extract_rule_entities(document)
        by_slug = {entity.slug: entity for entity in extracted}

        self.assertEqual(by_slug["attack"].entity_type, "action")
        self.assertIn("melee or ranged attack", by_slug["attack"].summary)
        self.assertEqual(by_slug["dash"].source_heading, "Dash")
        self.assertEqual(by_slug["ready"].source_path, "Combat/actions-in-combat.md")

    def test_extracts_conditions_from_srd_headings(self):
        document = rules.RulesMarkdownDocument(
            path="Appendix/conditions.md",
            title="Conditions",
            category="Appendix",
            ordinal=0,
            content=(
                "# Conditions\n\n"
                "Conditions alter a creature's capabilities in a variety of ways.\n\n"
                "## Blinded\n\n"
                "- A blinded creature can't see and automatically fails any ability check that requires sight.\n\n"
                "## Restrained\n\n"
                "- A restrained creature's speed becomes 0, and it can't benefit from any bonus to its speed."
            ),
            content_hash="hash",
        )

        extracted = rules.extract_rule_entities(document)
        by_slug = {entity.slug: entity for entity in extracted}

        self.assertEqual(by_slug["blinded"].entity_type, "condition")
        self.assertIn("can't see", by_slug["blinded"].summary)
        self.assertEqual(by_slug["restrained"].name, "Restrained")

    def test_extracts_basic_monster_statblock(self):
        extracted = rules.extract_monsters(monster_document())

        self.assertEqual(len(extracted), 1)
        goblin = extracted[0]
        self.assertEqual(goblin.slug, "goblin")
        self.assertEqual(goblin.size, "Small")
        self.assertEqual(goblin.type, "humanoid")
        self.assertEqual(goblin.subtype, "goblinoid")
        self.assertEqual(goblin.armor_class, 15)
        self.assertEqual(goblin.hit_points, 7)
        self.assertEqual(goblin.hit_dice, "2d6")
        self.assertEqual(goblin.speed["walk"], "30 ft.")
        self.assertEqual(goblin.ability_scores["dex"], 14)
        self.assertEqual(goblin.challenge_rating, "1/4")
        self.assertEqual(goblin.xp, 50)
        self.assertEqual(goblin.source_path, "Monsters/goblin.md")
        self.assertIn("statBlockText", goblin.metadata)

    def test_preserves_monster_traits_and_actions(self):
        goblin = rules.extract_monsters(monster_document())[0]

        self.assertEqual(goblin.traits[0]["name"], "Nimble Escape")
        self.assertIn("bonus action", goblin.traits[0]["description"])
        self.assertEqual([action["name"] for action in goblin.actions], ["Scimitar", "Shortbow"])
        self.assertIn("Melee Weapon Attack", goblin.actions[0]["description"])

    def test_monster_reingestion_upsert_is_idempotent(self):
        cursor = FakeMonsterUpsertCursor()

        first = rules.upsert_rules_monsters_for_document(cursor, uuid4(), uuid4(), monster_document(), "dnd5e", "2014-srd-5.1")
        second = rules.upsert_rules_monsters_for_document(cursor, uuid4(), uuid4(), monster_document(), "dnd5e", "2014-srd-5.1")

        self.assertEqual(first, 1)
        self.assertEqual(second, 1)
        upserts = [sql for sql, _ in cursor.statements if "INSERT INTO rules_monsters" in sql]
        self.assertEqual(len(upserts), 2)
        self.assertTrue(all("ON CONFLICT (ruleset, version, slug) DO UPDATE" in sql for sql in upserts))


if __name__ == "__main__":
    unittest.main()
