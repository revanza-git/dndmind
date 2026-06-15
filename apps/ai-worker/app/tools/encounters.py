from typing import Any


THRESHOLDS_BY_LEVEL = {
    1: {"Easy": 25, "Medium": 50, "Hard": 75, "Deadly": 100},
    2: {"Easy": 50, "Medium": 100, "Hard": 150, "Deadly": 200},
    3: {"Easy": 75, "Medium": 150, "Hard": 225, "Deadly": 400},
    4: {"Easy": 125, "Medium": 250, "Hard": 375, "Deadly": 500},
    5: {"Easy": 250, "Medium": 500, "Hard": 750, "Deadly": 1100},
    6: {"Easy": 300, "Medium": 600, "Hard": 900, "Deadly": 1400},
    7: {"Easy": 350, "Medium": 750, "Hard": 1100, "Deadly": 1700},
    8: {"Easy": 450, "Medium": 900, "Hard": 1400, "Deadly": 2100},
    9: {"Easy": 550, "Medium": 1100, "Hard": 1600, "Deadly": 2400},
    10: {"Easy": 600, "Medium": 1200, "Hard": 1900, "Deadly": 2800},
    11: {"Easy": 800, "Medium": 1600, "Hard": 2400, "Deadly": 3600},
    12: {"Easy": 1000, "Medium": 2000, "Hard": 3000, "Deadly": 4500},
    13: {"Easy": 1100, "Medium": 2200, "Hard": 3400, "Deadly": 5100},
    14: {"Easy": 1250, "Medium": 2500, "Hard": 3800, "Deadly": 5700},
    15: {"Easy": 1400, "Medium": 2800, "Hard": 4300, "Deadly": 6400},
    16: {"Easy": 1600, "Medium": 3200, "Hard": 4800, "Deadly": 7200},
    17: {"Easy": 2000, "Medium": 3900, "Hard": 5900, "Deadly": 8800},
    18: {"Easy": 2100, "Medium": 4200, "Hard": 6300, "Deadly": 9500},
    19: {"Easy": 2400, "Medium": 4900, "Hard": 7300, "Deadly": 10900},
    20: {"Easy": 2800, "Medium": 5700, "Hard": 8500, "Deadly": 12700},
}

XP_BY_CR = {
    "0": 10,
    "1/8": 25,
    "1/4": 50,
    "1/2": 100,
    "1": 200,
    "2": 450,
    "3": 700,
    "4": 1100,
    "5": 1800,
    "6": 2300,
    "7": 2900,
    "8": 3900,
    "9": 5000,
    "10": 5900,
    "11": 7200,
    "12": 8400,
    "13": 10000,
    "14": 11500,
    "15": 13000,
    "16": 15000,
    "17": 18000,
    "18": 20000,
    "19": 22000,
    "20": 25000,
    "21": 33000,
    "22": 41000,
    "23": 50000,
    "24": 62000,
    "25": 75000,
    "26": 90000,
    "27": 105000,
    "28": 120000,
    "29": 135000,
    "30": 155000,
}


def calculate_encounter_difficulty(arguments: dict[str, Any], context: dict[str, Any] | None = None) -> dict[str, Any]:
    party = arguments.get("party") or []
    monsters = arguments.get("monsters") or []
    warnings: list[str] = []

    if not party:
        warnings.append("No party levels were provided.")
    if not monsters:
        warnings.append("No monsters were provided.")

    monster_count = 0
    total_monster_xp = 0
    for monster in monsters:
        count = _positive_int(monster.get("count"), 1)
        monster_count += count
        xp = _monster_xp(monster)
        if xp is None:
            warnings.append(f"{monster.get('name') or 'Monster'} is missing XP or CR.")
            continue
        total_monster_xp += count * xp
    multiplier = _monster_multiplier(monster_count)
    adjusted_xp = int(total_monster_xp * multiplier)

    thresholds = {"Easy": 0, "Medium": 0, "Hard": 0, "Deadly": 0}
    for character in party:
        level = max(1, min(20, _positive_int(character.get("level"), 1)))
        level_thresholds = THRESHOLDS_BY_LEVEL[level]
        for key in thresholds:
            thresholds[key] += level_thresholds[key]

    difficulty = "Unknown"
    if party and total_monster_xp > 0:
        difficulty = "Trivial"
        for label in ["Easy", "Medium", "Hard", "Deadly"]:
            if adjusted_xp >= thresholds[label]:
                difficulty = label

    return {
        "totalMonsterXp": total_monster_xp,
        "monsterCount": monster_count,
        "multiplier": multiplier,
        "adjustedXp": adjusted_xp,
        "partyThresholds": thresholds,
        "difficulty": difficulty,
        "warnings": warnings,
        "isComplete": not warnings,
        "explanation": (
            f"{monster_count} monster(s) worth {total_monster_xp} XP use a x{multiplier:g} multiplier, "
            f"for {adjusted_xp} adjusted XP against party thresholds {thresholds}."
            if party and total_monster_xp > 0
            else "Encounter difficulty is partial until party levels and monster XP/CR are available."
        ),
    }


def _monster_multiplier(monster_count: int) -> float:
    if monster_count <= 1:
        return 1
    if monster_count == 2:
        return 1.5
    if monster_count <= 6:
        return 2
    if monster_count <= 10:
        return 2.5
    if monster_count <= 14:
        return 3
    return 4


def _monster_xp(monster: dict[str, Any]) -> int | None:
    xp = monster.get("xp")
    if xp is not None:
        parsed = _nonnegative_int(xp)
        if parsed is not None:
            return parsed
    cr = str(monster.get("cr") or monster.get("challengeRating") or "").strip()
    return XP_BY_CR.get(cr)


def _positive_int(value: Any, fallback: int) -> int:
    try:
        return max(1, int(value))
    except (TypeError, ValueError):
        return fallback


def _nonnegative_int(value: Any) -> int | None:
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        return None
