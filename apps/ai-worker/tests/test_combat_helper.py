import unittest
from uuid import uuid4

from main import ActiveCombat, Combatant, build_combat_helper


class CombatHelperTests(unittest.TestCase):
    def test_suggests_deterministic_monster_action_for_current_turn(self):
        combat_id = uuid4()
        monster_id = uuid4()
        pc_id = uuid4()
        combat = ActiveCombat(
            id=combat_id,
            campaignId=uuid4(),
            name="Bridge Fight",
            roundNumber=2,
            currentTurnIndex=0,
            currentCombatantId=monster_id,
            combatants=[
                Combatant(
                    id=monster_id,
                    combatId=combat_id,
                    combatantType="monster",
                    name="Goblin Scout",
                    initiative=17,
                    hpCurrent=7,
                    hpMax=7,
                    armorClass=15,
                ),
                Combatant(
                    id=pc_id,
                    combatId=combat_id,
                    combatantType="pc",
                    name="Mira Thorn",
                    initiative=13,
                    hpCurrent=12,
                    hpMax=34,
                    armorClass=15,
                ),
            ],
        )

        summary, current_turn, suggested_action = build_combat_helper(combat, "What should the monster do?")

        self.assertIn("Bridge Fight: round 2", summary)
        self.assertEqual(current_turn["name"], "Goblin Scout")
        self.assertIn("ranged attack from cover", suggested_action)
        self.assertIn("Mira Thorn", suggested_action)


if __name__ == "__main__":
    unittest.main()
