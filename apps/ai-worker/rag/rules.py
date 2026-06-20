import hashlib
import json
import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import psycopg
from psycopg.rows import dict_row

from .chunker import Chunk, chunk_text
from .embeddings import embed_query, embed_texts, embedding_model_name, mock_embeddings_enabled, vector_literal


DEFAULT_RULESET = "dnd5e"
DEFAULT_VERSION = "2014-srd-5.1"
DEFAULT_TITLE = "D&D 5e SRD 5.1"
DEFAULT_LICENSE_NAME = "Creative Commons Attribution 4.0 International"
DEFAULT_LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/"
DEFAULT_SOURCE_URL = "https://github.com/oldmanumby/dnd.srd.5.1"
DEFAULT_IMPORT_PATH = "/data/srd/2014-5.1"
HEADING_RE = re.compile(r"^#\s+(.+)$", re.MULTILINE)
SECTION_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*$", re.MULTILINE)


@dataclass(frozen=True)
class RuleEntityTarget:
    entity_type: str
    name: str
    slug: str
    aliases: tuple[str, ...]
    keywords: tuple[str, ...] = ()


@dataclass(frozen=True)
class RulesMarkdownSection:
    title: str
    level: int
    body: str


@dataclass(frozen=True)
class ExtractedRuleEntity:
    entity_type: str
    name: str
    slug: str
    summary: str
    body: str
    source_path: str
    source_heading: str
    metadata: dict[str, Any]


@dataclass(frozen=True)
class ExtractedMonster:
    slug: str
    name: str
    size: str | None
    type: str | None
    subtype: str | None
    alignment: str | None
    armor_class: int | None
    hit_points: int | None
    hit_dice: str | None
    speed: dict[str, Any]
    ability_scores: dict[str, int]
    saving_throws: dict[str, str]
    skills: dict[str, str]
    damage_vulnerabilities: list[str]
    damage_resistances: list[str]
    damage_immunities: list[str]
    condition_immunities: list[str]
    senses: dict[str, Any]
    languages: str | None
    challenge_rating: str | None
    xp: int | None
    proficiency_bonus: int | None
    traits: list[dict[str, str]]
    actions: list[dict[str, str]]
    reactions: list[dict[str, str]]
    legendary_actions: list[dict[str, str]]
    source_path: str
    source_heading: str
    metadata: dict[str, Any]


ACTION_TARGETS: tuple[RuleEntityTarget, ...] = (
    RuleEntityTarget("action", "Attack", "attack", ("Attack", "Making an Attack")),
    RuleEntityTarget("action", "Cast a Spell", "cast-a-spell", ("Cast a Spell", "Casting a Spell")),
    RuleEntityTarget("action", "Dash", "dash", ("Dash",)),
    RuleEntityTarget("action", "Disengage", "disengage", ("Disengage",)),
    RuleEntityTarget("action", "Dodge", "dodge", ("Dodge",)),
    RuleEntityTarget("action", "Help", "help", ("Help",)),
    RuleEntityTarget("action", "Hide", "hide", ("Hide",)),
    RuleEntityTarget("action", "Ready", "ready", ("Ready",)),
    RuleEntityTarget("action", "Search", "search", ("Search",)),
    RuleEntityTarget("action", "Use an Object", "use-an-object", ("Use an Object", "Use Object")),
    RuleEntityTarget("bonus_action", "Bonus Actions", "bonus-actions", ("Bonus Actions", "Bonus Action")),
    RuleEntityTarget("reaction", "Reactions", "reactions", ("Reactions", "Reaction")),
    RuleEntityTarget("reaction", "Opportunity Attacks", "opportunity-attacks", ("Opportunity Attacks", "Opportunity Attack")),
)

CONDITION_TARGETS: tuple[RuleEntityTarget, ...] = tuple(
    RuleEntityTarget("condition", name.title(), slug, (name.title(), name))
    for name, slug in [
        ("blinded", "blinded"),
        ("charmed", "charmed"),
        ("deafened", "deafened"),
        ("exhaustion", "exhaustion"),
        ("frightened", "frightened"),
        ("grappled", "grappled"),
        ("incapacitated", "incapacitated"),
        ("invisible", "invisible"),
        ("paralyzed", "paralyzed"),
        ("petrified", "petrified"),
        ("poisoned", "poisoned"),
        ("prone", "prone"),
        ("restrained", "restrained"),
        ("stunned", "stunned"),
        ("unconscious", "unconscious"),
    ]
)

CONCEPT_TARGETS: tuple[RuleEntityTarget, ...] = (
    RuleEntityTarget("rule_concept", "Concentration", "concentration", ("Concentration",), ("concentrating",)),
    RuleEntityTarget("rule_concept", "Death Saving Throws", "death-saving-throws", ("Death Saving Throws", "Death Saves"), ("stable", "dies")),
    RuleEntityTarget("rule_concept", "Cover", "cover", ("Cover",), ("half cover", "three-quarters cover", "total cover")),
    RuleEntityTarget("rule_concept", "Advantage and Disadvantage", "advantage-disadvantage", ("Advantage and Disadvantage", "Advantage", "Disadvantage")),
    RuleEntityTarget("rule_concept", "Movement and Position", "movement-basics", ("Movement and Position", "Movement", "Breaking Up Your Move", "Being Prone")),
    RuleEntityTarget("rule_concept", "Turn Economy", "turn-economy", ("Your Turn", "The Order of Combat", "Actions in Combat")),
)

RULE_ENTITY_TARGETS: tuple[RuleEntityTarget, ...] = ACTION_TARGETS + CONDITION_TARGETS + CONCEPT_TARGETS


@dataclass(frozen=True)
class RulesMarkdownDocument:
    path: str
    title: str
    category: str | None
    ordinal: int
    content: str
    content_hash: str


def database_url() -> str:
    return os.getenv("POSTGRES_DSN") or os.getenv("DATABASE_URL", "postgresql://dndmind:dndmind@localhost:5432/dndmind")


def configured_import_path(value: str | None = None) -> Path:
    if value and not _env_flag("ALLOW_SRD_IMPORT_PATH_OVERRIDE"):
        raise ValueError("SRD import path override is disabled. Set SRD_IMPORT_PATH on the worker or enable ALLOW_SRD_IMPORT_PATH_OVERRIDE for local admin use.")
    return Path(value or os.getenv("SRD_IMPORT_PATH") or DEFAULT_IMPORT_PATH)


def configured_ruleset(value: str | None = None) -> str:
    return (value or os.getenv("SRD_RULESET") or DEFAULT_RULESET).strip() or DEFAULT_RULESET


def configured_version(value: str | None = None) -> str:
    return (value or os.getenv("SRD_VERSION") or DEFAULT_VERSION).strip() or DEFAULT_VERSION


def _env_flag(name: str) -> bool:
    return os.getenv(name, "false").lower() in {"1", "true", "yes", "on"}


def ingest_rules_corpus(
    import_path: str | None = None,
    ruleset: str | None = None,
    version: str | None = None,
    title: str | None = None,
    license_name: str | None = None,
    license_url: str | None = None,
    source_url: str | None = None,
) -> dict[str, Any]:
    root = configured_import_path(import_path)
    if not root.exists() or not root.is_dir():
        raise ValueError(f"SRD import path does not exist or is not a directory: {root}")

    documents = discover_markdown_documents(root)
    if not documents:
        raise ValueError(f"No markdown files were found under SRD import path: {root}")

    resolved_ruleset = configured_ruleset(ruleset)
    resolved_version = configured_version(version)
    resolved_title = (title or os.getenv("SRD_TITLE") or DEFAULT_TITLE).strip() or DEFAULT_TITLE
    resolved_license_name = (license_name or os.getenv("SRD_LICENSE_NAME") or DEFAULT_LICENSE_NAME).strip()
    resolved_license_url = (license_url or os.getenv("SRD_LICENSE_URL") or DEFAULT_LICENSE_URL).strip()
    resolved_source_url = (source_url or os.getenv("SRD_SOURCE_URL") or DEFAULT_SOURCE_URL).strip()
    embedding_model = "mock" if mock_embeddings_enabled() else embedding_model_name()

    document_count = 0
    chunk_count = 0
    changed_document_count = 0
    monster_count = 0

    with psycopg.connect(database_url(), row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            source_id = upsert_rules_source(
                cur,
                resolved_ruleset,
                resolved_version,
                resolved_title,
                resolved_license_name,
                resolved_license_url,
                resolved_source_url,
            )

            entity_count = 0
            for document in documents:
                document_count += 1
                existing = cur.execute(
                    """
                    SELECT rd.id,
                           rd.content_hash,
                           count(rc.id)::int AS chunk_count,
                           max(rc.metadata->>'embeddingModel') AS embedding_model
                    FROM rules_documents rd
                    LEFT JOIN rules_chunks rc ON rc.document_id = rd.id
                    WHERE rd.source_id = %s AND rd.path = %s
                    GROUP BY rd.id
                    """,
                    (source_id, document.path),
                ).fetchone()
                if (
                    existing
                    and existing["content_hash"] == document.content_hash
                    and int(existing["chunk_count"] or 0) > 0
                    and existing.get("embedding_model") == embedding_model
                ):
                    document_id = existing["id"]
                    chunk_count += int(existing["chunk_count"] or 0)
                    entity_count += upsert_rules_entities_for_document(
                        cur,
                        source_id,
                        document_id,
                        document,
                        resolved_ruleset,
                        resolved_version,
                    )
                    monster_count += upsert_rules_monsters_for_document(
                        cur,
                        source_id,
                        document_id,
                        document,
                        resolved_ruleset,
                        resolved_version,
                    )
                    continue

                document_id = upsert_rules_document(cur, source_id, document)
                cur.execute("DELETE FROM rules_chunks WHERE document_id = %s", (document_id,))

                chunks = split_rules_markdown(document.content)
                embeddings = embed_texts([chunk.content for chunk in chunks]) if chunks else []
                for chunk, embedding in zip(chunks, embeddings):
                    metadata = chunk.metadata | {
                        "ruleset": resolved_ruleset,
                        "version": resolved_version,
                        "path": document.path,
                        "category": document.category,
                        "embeddingModel": embedding_model,
                    }
                    cur.execute(
                        """
                        INSERT INTO rules_chunks
                          (document_id, chunk_index, heading, content, char_count, embedding, metadata)
                        VALUES
                          (%s, %s, %s, %s, %s, %s::vector, %s::jsonb)
                        ON CONFLICT (document_id, chunk_index) DO UPDATE
                        SET heading = EXCLUDED.heading,
                            content = EXCLUDED.content,
                            char_count = EXCLUDED.char_count,
                            embedding = EXCLUDED.embedding,
                            metadata = EXCLUDED.metadata
                        """,
                        (
                            document_id,
                            chunk.chunk_index,
                            chunk.heading,
                            chunk.content,
                            len(chunk.content),
                            vector_literal(embedding),
                            json.dumps(metadata),
                        ),
                    )
                chunk_count += len(chunks)
                changed_document_count += 1
                entity_count += upsert_rules_entities_for_document(
                    cur,
                    source_id,
                    document_id,
                    document,
                    resolved_ruleset,
                    resolved_version,
                )
                monster_count += upsert_rules_monsters_for_document(
                    cur,
                    source_id,
                    document_id,
                    document,
                    resolved_ruleset,
                    resolved_version,
                )
        conn.commit()

    return {
        "sourceId": source_id,
        "ruleset": resolved_ruleset,
        "version": resolved_version,
        "documentCount": document_count,
        "chunkCount": chunk_count,
        "changedDocumentCount": changed_document_count,
        "entityCount": entity_count,
        "monsterCount": monster_count,
        "embeddingModel": embedding_model,
        "mockEmbeddings": mock_embeddings_enabled(),
    }


def upsert_rules_source(
    cur: Any,
    ruleset: str,
    version: str,
    title: str,
    license_name: str,
    license_url: str,
    source_url: str,
) -> Any:
    row = cur.execute(
        """
        INSERT INTO rules_sources (ruleset, version, title, license_name, license_url, source_url)
        VALUES (%s, %s, %s, %s, %s, %s)
        ON CONFLICT (ruleset, version) DO UPDATE
        SET title = EXCLUDED.title,
            license_name = EXCLUDED.license_name,
            license_url = EXCLUDED.license_url,
            source_url = EXCLUDED.source_url
        RETURNING id
        """,
        (ruleset, version, title, license_name, license_url, source_url),
    ).fetchone()
    return row["id"]


def upsert_rules_document(cur: Any, source_id: Any, document: RulesMarkdownDocument) -> Any:
    row = cur.execute(
        """
        INSERT INTO rules_documents (source_id, path, title, category, ordinal, content_hash)
        VALUES (%s, %s, %s, %s, %s, %s)
        ON CONFLICT (source_id, path) DO UPDATE
        SET title = EXCLUDED.title,
            category = EXCLUDED.category,
            ordinal = EXCLUDED.ordinal,
            content_hash = EXCLUDED.content_hash
        RETURNING id
        """,
        (source_id, document.path, document.title, document.category, document.ordinal, document.content_hash),
    ).fetchone()
    return row["id"]


def discover_markdown_documents(root: Path) -> list[RulesMarkdownDocument]:
    documents: list[RulesMarkdownDocument] = []
    for ordinal, path in enumerate(sorted(root.rglob("*.md"), key=lambda item: item.as_posix().lower())):
        if not path.is_file():
            continue
        content = path.read_text(encoding="utf-8-sig")
        relative_path = path.relative_to(root).as_posix()
        documents.append(
            RulesMarkdownDocument(
                path=relative_path,
                title=infer_title(content, path),
                category=infer_category(relative_path),
                ordinal=ordinal,
                content=content,
                content_hash=hash_content(content),
            )
        )
    return documents


def infer_category(relative_path: str) -> str | None:
    parts = [part for part in Path(relative_path).parts if part not in {".", ""}]
    if len(parts) <= 1:
        return None
    return prettify_title(parts[0])


def infer_title(content: str, path: Path) -> str:
    match = HEADING_RE.search(content)
    return match.group(1).strip() if match else prettify_title(path.stem)


def prettify_title(value: str) -> str:
    cleaned = re.sub(r"[_-]+", " ", value).strip()
    return re.sub(r"\s+", " ", cleaned).title() if cleaned else "Untitled"


def hash_content(content: str) -> str:
    normalized = content.replace("\r\n", "\n").strip().encode("utf-8")
    return hashlib.sha256(normalized).hexdigest()


def split_rules_markdown(content: str) -> list[Chunk]:
    return chunk_text(content, target_tokens=500, overlap_tokens=60)


def split_markdown_sections(content: str) -> list[RulesMarkdownSection]:
    matches = list(SECTION_RE.finditer(content))
    sections: list[RulesMarkdownSection] = []
    for index, match in enumerate(matches):
        start = match.end()
        end = matches[index + 1].start() if index + 1 < len(matches) else len(content)
        title = match.group(2).strip()
        body = content[start:end].strip()
        if title and body:
            sections.append(RulesMarkdownSection(title=title, level=len(match.group(1)), body=body))
    return sections


def extract_rule_entities(document: RulesMarkdownDocument) -> list[ExtractedRuleEntity]:
    sections = split_markdown_sections(document.content)
    extracted: list[ExtractedRuleEntity] = []
    used: set[tuple[str, str]] = set()
    for target in RULE_ENTITY_TARGETS:
        section = _best_section_for_target(target, sections)
        if section is None:
            continue
        key = (target.entity_type, target.slug)
        if key in used:
            continue
        used.add(key)
        body = f"{section.title}\n\n{section.body}".strip()
        extracted.append(
            ExtractedRuleEntity(
                entity_type=target.entity_type,
                name=target.name,
                slug=target.slug,
                summary=_summary_from_body(section.body),
                body=body,
                source_path=document.path,
                source_heading=section.title,
                metadata={
                    "category": document.category,
                    "aliases": list(target.aliases),
                    "keywords": list(target.keywords),
                    "extraction": "known_srd_heading",
                },
            )
        )
    return extracted


def extract_monsters(document: RulesMarkdownDocument) -> list[ExtractedMonster]:
    headings = list(SECTION_RE.finditer(document.content))
    monsters: list[ExtractedMonster] = []
    seen: set[str] = set()
    for index, match in enumerate(headings):
        title = _clean_heading_title(match.group(2))
        if not title or title.lower() in {"actions", "reactions", "legendary actions"}:
            continue
        level = len(match.group(1))
        end = len(document.content)
        for next_match in headings[index + 1 :]:
            if len(next_match.group(1)) <= level:
                end = next_match.start()
                break
        body = document.content[match.end() : end].strip()
        if not _looks_like_monster_statblock(body):
            continue
        monster = _parse_monster_statblock(title, body, document)
        if monster.slug not in seen:
            seen.add(monster.slug)
            monsters.append(monster)
    return monsters


def upsert_rules_monsters_for_document(
    cur: Any,
    source_id: Any,
    document_id: Any,
    document: RulesMarkdownDocument,
    ruleset: str,
    version: str,
) -> int:
    count = 0
    for monster in extract_monsters(document):
        source_chunk_id = find_source_chunk_id(cur, document_id, monster.source_heading, monster.name)
        metadata = monster.metadata | {
            "ruleset": ruleset,
            "version": version,
            "sourceDocumentId": str(document_id),
            "extraction": "srd_monster_statblock",
        }
        cur.execute(
            """
            INSERT INTO rules_monsters (
              source_id, ruleset, version, slug, name, size, type, subtype, alignment,
              armor_class, hit_points, hit_dice, speed, ability_scores, saving_throws, skills,
              damage_vulnerabilities, damage_resistances, damage_immunities, condition_immunities,
              senses, languages, challenge_rating, xp, proficiency_bonus, traits, actions, reactions,
              legendary_actions, source_path, source_chunk_id, metadata)
            VALUES (
              %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, %s::jsonb, %s::jsonb,
              %s::jsonb, %s::jsonb, %s::jsonb, %s::jsonb, %s::jsonb, %s, %s, %s, %s, %s::jsonb, %s::jsonb,
              %s::jsonb, %s::jsonb, %s, %s, %s::jsonb)
            ON CONFLICT (ruleset, version, slug) DO UPDATE
            SET source_id = EXCLUDED.source_id,
                name = EXCLUDED.name,
                size = EXCLUDED.size,
                type = EXCLUDED.type,
                subtype = EXCLUDED.subtype,
                alignment = EXCLUDED.alignment,
                armor_class = EXCLUDED.armor_class,
                hit_points = EXCLUDED.hit_points,
                hit_dice = EXCLUDED.hit_dice,
                speed = EXCLUDED.speed,
                ability_scores = EXCLUDED.ability_scores,
                saving_throws = EXCLUDED.saving_throws,
                skills = EXCLUDED.skills,
                damage_vulnerabilities = EXCLUDED.damage_vulnerabilities,
                damage_resistances = EXCLUDED.damage_resistances,
                damage_immunities = EXCLUDED.damage_immunities,
                condition_immunities = EXCLUDED.condition_immunities,
                senses = EXCLUDED.senses,
                languages = EXCLUDED.languages,
                challenge_rating = EXCLUDED.challenge_rating,
                xp = EXCLUDED.xp,
                proficiency_bonus = EXCLUDED.proficiency_bonus,
                traits = EXCLUDED.traits,
                actions = EXCLUDED.actions,
                reactions = EXCLUDED.reactions,
                legendary_actions = EXCLUDED.legendary_actions,
                source_path = EXCLUDED.source_path,
                source_chunk_id = EXCLUDED.source_chunk_id,
                metadata = EXCLUDED.metadata,
                updated_at = now()
            """,
            (
                source_id,
                ruleset,
                version,
                monster.slug,
                monster.name,
                monster.size,
                monster.type,
                monster.subtype,
                monster.alignment,
                monster.armor_class,
                monster.hit_points,
                monster.hit_dice,
                json.dumps(monster.speed),
                json.dumps(monster.ability_scores),
                json.dumps(monster.saving_throws),
                json.dumps(monster.skills),
                json.dumps(monster.damage_vulnerabilities),
                json.dumps(monster.damage_resistances),
                json.dumps(monster.damage_immunities),
                json.dumps(monster.condition_immunities),
                json.dumps(monster.senses),
                monster.languages,
                monster.challenge_rating,
                monster.xp,
                monster.proficiency_bonus,
                json.dumps(monster.traits),
                json.dumps(monster.actions),
                json.dumps(monster.reactions),
                json.dumps(monster.legendary_actions),
                monster.source_path,
                source_chunk_id,
                json.dumps(metadata),
            ),
        )
        count += 1
    return count


def upsert_rules_entities_for_document(
    cur: Any,
    source_id: Any,
    document_id: Any,
    document: RulesMarkdownDocument,
    ruleset: str,
    version: str,
) -> int:
    count = 0
    for entity in extract_rule_entities(document):
        source_chunk_id = find_source_chunk_id(cur, document_id, entity.source_heading, entity.name)
        metadata = entity.metadata | {
            "ruleset": ruleset,
            "version": version,
            "sourceDocumentId": str(document_id),
        }
        cur.execute(
            """
            INSERT INTO rules_entities
              (source_id, ruleset, version, entity_type, name, slug, summary, body, source_path, source_heading, source_chunk_id, metadata)
            VALUES
              (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)
            ON CONFLICT (ruleset, version, entity_type, slug) DO UPDATE
            SET source_id = EXCLUDED.source_id,
                name = EXCLUDED.name,
                summary = EXCLUDED.summary,
                body = EXCLUDED.body,
                source_path = EXCLUDED.source_path,
                source_heading = EXCLUDED.source_heading,
                source_chunk_id = EXCLUDED.source_chunk_id,
                metadata = EXCLUDED.metadata,
                updated_at = now()
            """,
            (
                source_id,
                ruleset,
                version,
                entity.entity_type,
                entity.name,
                entity.slug,
                entity.summary,
                entity.body,
                entity.source_path,
                entity.source_heading,
                source_chunk_id,
                json.dumps(metadata),
            ),
        )
        count += 1
    return count


def _parse_monster_statblock(title: str, body: str, document: RulesMarkdownDocument) -> ExtractedMonster:
    fields = _monster_labeled_fields(body)
    size, creature_type, subtype, alignment = _parse_size_type_alignment(body)
    armor_class = _first_int(fields.get("armor class"))
    hit_points, hit_dice = _parse_hit_points(fields.get("hit points"))
    challenge_rating, xp = _parse_challenge(fields.get("challenge"))
    traits_text, actions_text, reactions_text, legendary_text = _monster_feature_sections(body)
    raw_metadata = {
        "category": document.category,
        "sourceHeading": title,
        "statBlockText": body,
        "parsedFieldNames": sorted(fields.keys()),
    }
    return ExtractedMonster(
        slug=_slugify(title),
        name=title,
        size=size,
        type=creature_type,
        subtype=subtype,
        alignment=alignment,
        armor_class=armor_class,
        hit_points=hit_points,
        hit_dice=hit_dice,
        speed=_parse_speed(fields.get("speed")),
        ability_scores=_parse_ability_scores(body),
        saving_throws=_parse_named_bonus_map(fields.get("saving throws") or fields.get("saving throw")),
        skills=_parse_named_bonus_map(fields.get("skills")),
        damage_vulnerabilities=_split_list(fields.get("damage vulnerabilities")),
        damage_resistances=_split_list(fields.get("damage resistances")),
        damage_immunities=_split_list(fields.get("damage immunities")),
        condition_immunities=_split_list(fields.get("condition immunities")),
        senses=_parse_senses(fields.get("senses")),
        languages=_none_text(fields.get("languages")),
        challenge_rating=challenge_rating,
        xp=xp,
        proficiency_bonus=_parse_proficiency(fields.get("proficiency bonus")),
        traits=_parse_named_features(traits_text),
        actions=_parse_named_features(actions_text),
        reactions=_parse_named_features(reactions_text),
        legendary_actions=_parse_named_features(legendary_text),
        source_path=document.path,
        source_heading=title,
        metadata=raw_metadata,
    )


def _looks_like_monster_statblock(body: str) -> bool:
    lower = body.lower()
    required = ("armor class", "hit points", "speed")
    return all(label in lower for label in required) and ("challenge" in lower or "actions" in lower)


def _clean_heading_title(value: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"\{#.+?\}", "", value).strip(" *#")).strip()


def _slugify(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")


def _monster_labeled_fields(body: str) -> dict[str, str]:
    fields: dict[str, str] = {}
    aliases = {
        "str": "str",
        "dex": "dex",
        "con": "con",
        "int": "int",
        "wis": "wis",
        "cha": "cha",
    }
    for raw_line in body.splitlines():
        line = raw_line.strip().strip("|").strip()
        if not line:
            continue
        line = re.sub(r"^\s*[-*]\s+", "", line)
        match = re.match(r"^\*\*([^*]+)\*\*\s*[:.]?\s+(.+)$", line) or re.match(r"^([A-Za-z][A-Za-z /+-]+?)\s*[:.]\s+(.+)$", line)
        if not match:
            continue
        label = re.sub(r"\s+", " ", match.group(1).replace("*", "")).strip().lower()
        if label in aliases:
            continue
        if label in {
            "armor class",
            "hit points",
            "speed",
            "saving throws",
            "saving throw",
            "skills",
            "damage vulnerabilities",
            "damage resistances",
            "damage immunities",
            "condition immunities",
            "senses",
            "languages",
            "challenge",
            "proficiency bonus",
        }:
            fields[label] = re.sub(r"\s+", " ", match.group(2).strip())
    return fields


def _parse_size_type_alignment(body: str) -> tuple[str | None, str | None, str | None, str | None]:
    for raw_line in body.splitlines()[:8]:
        line = raw_line.strip().strip("*_ ")
        if not line or any(label in line.lower() for label in ["armor class", "hit points", "speed"]):
            continue
        match = re.match(r"^(Tiny|Small|Medium|Large|Huge|Gargantuan)\s+([^,]+),\s*(.+)$", line, flags=re.IGNORECASE)
        if not match:
            continue
        creature_type = match.group(2).strip()
        subtype = None
        subtype_match = re.match(r"^([a-zA-Z ]+)\s+\(([^)]+)\)$", creature_type)
        if subtype_match:
            creature_type = subtype_match.group(1).strip()
            subtype = subtype_match.group(2).strip()
        return match.group(1).title(), creature_type.lower(), subtype, match.group(3).strip()
    return None, None, None, None


def _first_int(value: str | None) -> int | None:
    match = re.search(r"-?\d+", value or "")
    return int(match.group(0)) if match else None


def _parse_hit_points(value: str | None) -> tuple[int | None, str | None]:
    hp = _first_int(value)
    dice_match = re.search(r"\(([^)]+)\)", value or "")
    return hp, dice_match.group(1).strip() if dice_match else None


def _parse_challenge(value: str | None) -> tuple[str | None, int | None]:
    if not value:
        return None, None
    cr_match = re.match(r"\s*([0-9]+(?:/[0-9]+)?)", value)
    xp_match = re.search(r"([\d,]+)\s*XP", value, flags=re.IGNORECASE)
    return cr_match.group(1) if cr_match else value.strip(), int(xp_match.group(1).replace(",", "")) if xp_match else None


def _parse_proficiency(value: str | None) -> int | None:
    match = re.search(r"\+?(-?\d+)", value or "")
    return int(match.group(1)) if match else None


def _parse_speed(value: str | None) -> dict[str, str]:
    if not value:
        return {}
    speeds: dict[str, str] = {}
    for part in value.split(","):
        item = part.strip()
        match = re.match(r"(?:(burrow|climb|fly|swim|walk)\s+)?(.+)", item, flags=re.IGNORECASE)
        if match:
            speeds[(match.group(1) or "walk").lower()] = match.group(2).strip()
    return speeds


def _parse_ability_scores(body: str) -> dict[str, int]:
    abilities = ("STR", "DEX", "CON", "INT", "WIS", "CHA")
    scores: dict[str, int] = {}
    table_match = re.search(
        r"STR\s*\|?\s*DEX\s*\|?\s*CON\s*\|?\s*INT\s*\|?\s*WIS\s*\|?\s*CHA[\s\S]{0,160}?(\d+)\s*\([^)]+\)\s*\|?\s*(\d+)\s*\([^)]+\)\s*\|?\s*(\d+)\s*\([^)]+\)\s*\|?\s*(\d+)\s*\([^)]+\)\s*\|?\s*(\d+)\s*\([^)]+\)\s*\|?\s*(\d+)\s*\([^)]+\)",
        body,
        flags=re.IGNORECASE,
    )
    if table_match:
        return {ability.lower(): int(table_match.group(index + 1)) for index, ability in enumerate(abilities)}
    for ability in abilities:
        match = re.search(rf"\b{ability}\b\s+(\d+)", body, flags=re.IGNORECASE)
        if match:
            scores[ability.lower()] = int(match.group(1))
    return scores


def _parse_named_bonus_map(value: str | None) -> dict[str, str]:
    result: dict[str, str] = {}
    for item in _split_list(value):
        match = re.match(r"(.+?)\s+([+-]\d+)$", item)
        if match:
            result[match.group(1).strip()] = match.group(2)
    return result


def _split_list(value: str | None) -> list[str]:
    if not value or value.strip().lower() in {"-", "none", "—"}:
        return []
    return [part.strip() for part in re.split(r",|;", value) if part.strip()]


def _parse_senses(value: str | None) -> dict[str, str]:
    senses: dict[str, str] = {}
    for part in _split_list(value):
        match = re.match(r"(.+?)\s+(\d+\s*ft\.?)$", part, flags=re.IGNORECASE)
        if match:
            senses[_slugify(match.group(1))] = match.group(2)
        elif part.lower().startswith("passive perception"):
            senses["passive_perception"] = part.split()[-1]
        else:
            senses[_slugify(part)] = part
    return senses


def _none_text(value: str | None) -> str | None:
    if not value or value.strip().lower() in {"-", "none", "—"}:
        return None
    return value.strip()


def _monster_feature_sections(body: str) -> tuple[str, str, str, str]:
    matches = list(re.finditer(r"^#{1,6}\s+(Actions|Reactions|Legendary Actions)\s*$", body, flags=re.IGNORECASE | re.MULTILINE))
    stat_end_match = re.search(r"^\s*(?:[-*]\s*)?\*?\*?Challenge\*?\*?", body, flags=re.IGNORECASE | re.MULTILINE)
    trait_start = stat_end_match.end() if stat_end_match else 0
    sections = {"traits": body[trait_start : matches[0].start()].strip() if matches else body[trait_start:].strip(), "actions": "", "reactions": "", "legendary actions": ""}
    for index, match in enumerate(matches):
        start = match.end()
        end = matches[index + 1].start() if index + 1 < len(matches) else len(body)
        sections[match.group(1).lower()] = body[start:end].strip()
    return sections["traits"], sections["actions"], sections["reactions"], sections["legendary actions"]


def _parse_named_features(text: str) -> list[dict[str, str]]:
    features: list[dict[str, str]] = []
    pattern = re.compile(r"(?:^|\n)\s*(?:[-*]\s*)?(?:\*\*\*|\*\*)?([^.\n*]{2,80})\.(?:\*\*\*|\*\*)?\s+([\s\S]*?)(?=\n\s*(?:[-*]\s*)?(?:\*\*\*|\*\*)?[^.\n*]{2,80}\.(?:\*\*\*|\*\*)?\s+|\Z)")
    for match in pattern.finditer(text.strip()):
        name = re.sub(r"\s+", " ", match.group(1)).strip("* _")
        description = re.sub(r"\s+", " ", match.group(2)).strip()
        if name and description:
            features.append({"name": name, "description": description})
    return features[:40]


def find_source_chunk_id(cur: Any, document_id: Any, heading: str, name: str) -> Any:
    row = cur.execute(
        """
        SELECT id
        FROM rules_chunks
        WHERE document_id = %s
          AND (
            heading = %s
            OR content ILIKE ('%%' || %s || '%%')
            OR content ILIKE ('%%' || %s || '%%')
          )
        ORDER BY
          CASE WHEN heading = %s THEN 0 ELSE 1 END,
          chunk_index ASC
        LIMIT 1
        """,
        (document_id, heading, heading, name, heading),
    ).fetchone()
    return row["id"] if row else None


def _best_section_for_target(target: RuleEntityTarget, sections: list[RulesMarkdownSection]) -> RulesMarkdownSection | None:
    normalized_aliases = {_normalize_heading(alias) for alias in target.aliases}
    for section in sections:
        if _normalize_heading(section.title) in normalized_aliases:
            return section
    for section in sections:
        normalized_title = _normalize_heading(section.title)
        if any(alias and alias in normalized_title for alias in normalized_aliases):
            return section
    if target.keywords:
        keywords = [keyword.lower() for keyword in target.keywords]
        for section in sections:
            haystack = f"{section.title}\n{section.body}".lower()
            if all(keyword in haystack for keyword in keywords[:2]):
                return section
    return None


def _normalize_heading(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", value.lower()).strip()


def _summary_from_body(body: str, limit: int = 280) -> str:
    compact = re.sub(r"\s+", " ", re.sub(r"^[*\-]\s*", "", body.strip()))
    sentence = re.split(r"(?<=[.!?])\s+", compact, maxsplit=1)[0].strip()
    summary = sentence or compact
    return summary if len(summary) <= limit else summary[: limit - 3].rstrip() + "..."


def search_rules_corpus(
    query: str,
    limit: int = 5,
    ruleset: str | None = None,
    version: str | None = None,
) -> list[dict[str, Any]]:
    cleaned_query = " ".join(str(query or "").split())
    if not cleaned_query:
        return []

    params = {
        "query": cleaned_query,
        "embedding": vector_literal(embed_query(cleaned_query)),
        "ruleset": configured_ruleset(ruleset),
        "version": version.strip() if isinstance(version, str) and version.strip() else None,
        "limit": max(1, min(int(limit or 5), 12)),
    }

    with psycopg.connect(database_url(), row_factory=dict_row) as conn:
        rows = conn.execute(_VECTOR_SEARCH_SQL, params).fetchall()
        if not rows:
            rows = conn.execute(_KEYWORD_SEARCH_SQL, params).fetchall()

    positive_rows = [dict(row) for row in rows if row.get("score") is None or float(row.get("score") or 0) > 0]
    return [row | {"citation": rules_citation_from_row(row)} for row in positive_rows]


def search_rule_entities(
    query: str,
    limit: int = 5,
    ruleset: str | None = None,
    version: str | None = None,
    entity_type: str | None = None,
) -> list[dict[str, Any]]:
    cleaned_query = " ".join(str(query or "").split())
    params = {
        "query": cleaned_query,
        "ruleset": configured_ruleset(ruleset),
        "version": version.strip() if isinstance(version, str) and version.strip() and version.strip().lower() != "latest" else None,
        "entity_type": entity_type.strip() if isinstance(entity_type, str) and entity_type.strip() else None,
        "limit": max(1, min(int(limit or 5), 20)),
    }
    with psycopg.connect(database_url(), row_factory=dict_row) as conn:
        rows = conn.execute(_ENTITY_SEARCH_SQL, params).fetchall()
    return [dict(row) | {"citation": rule_entity_citation_from_row(row)} for row in rows]


def rules_citation_from_row(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "source": "rules",
        "title": row["title"],
        "heading": row.get("heading"),
        "chunkId": str(row["chunk_id"]),
        "documentId": str(row["document_id"]),
        "ruleset": row.get("ruleset"),
        "version": row.get("version"),
        "category": row.get("category"),
        "path": row.get("path"),
        "licenseName": row.get("license_name"),
        "licenseUrl": row.get("license_url"),
        "sourceUrl": row.get("source_url"),
        "score": row.get("score"),
        "snippet": _snippet(row["content"]),
        "citationType": "rules",
    }


def rule_entity_citation_from_row(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "source": "rules",
        "title": row["name"],
        "heading": row.get("source_heading"),
        "chunkId": str(row["source_chunk_id"]) if row.get("source_chunk_id") else None,
        "documentId": str(row["document_id"]) if row.get("document_id") else None,
        "ruleset": row.get("ruleset"),
        "version": row.get("version"),
        "category": (row.get("metadata") or {}).get("category") if isinstance(row.get("metadata"), dict) else None,
        "path": row.get("source_path"),
        "licenseName": row.get("license_name"),
        "licenseUrl": row.get("license_url"),
        "sourceUrl": row.get("source_url"),
        "score": row.get("score"),
        "snippet": _snippet(row.get("summary") or row.get("body") or ""),
        "citationType": "rules_entity",
        "entityType": row.get("entity_type"),
        "slug": row.get("slug"),
    }


def serialize_rules_match(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "chunkId": str(row["chunk_id"]),
        "documentId": str(row["document_id"]),
        "title": row["title"],
        "category": row.get("category"),
        "heading": row.get("heading"),
        "excerpt": _snippet(row["content"], 520),
        "ruleset": row["ruleset"],
        "version": row["version"],
        "path": row["path"],
        "score": row.get("score"),
        "citation": row["citation"],
    }


def serialize_rule_entity(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(row["id"]),
        "sourceId": str(row["source_id"]),
        "ruleset": row["ruleset"],
        "version": row["version"],
        "entityType": row["entity_type"],
        "name": row["name"],
        "slug": row["slug"],
        "summary": row.get("summary") or "",
        "body": row.get("body") or "",
        "sourcePath": row.get("source_path"),
        "sourceHeading": row.get("source_heading"),
        "sourceChunkId": str(row["source_chunk_id"]) if row.get("source_chunk_id") else None,
        "metadata": row.get("metadata") or {},
        "citation": row["citation"],
    }


def _snippet(content: str, limit: int = 220) -> str:
    collapsed = " ".join(content.split())
    if len(collapsed) <= limit:
        return collapsed
    return collapsed[: limit - 3].rstrip() + "..."


_RULES_SELECT = """
    SELECT
      rc.id AS chunk_id,
      rd.id AS document_id,
      rd.title,
      rd.category,
      rd.path,
      rc.heading,
      rc.content,
      rs.ruleset,
      rs.version,
      rs.license_name,
      rs.license_url,
      rs.source_url,
      {score_expression} AS score
    FROM rules_chunks rc
    JOIN rules_documents rd ON rd.id = rc.document_id
    JOIN selected_source rs ON rs.id = rd.source_id
"""

_SELECTED_SOURCE = """
    WITH selected_source AS (
      SELECT id, ruleset, version, license_name, license_url, source_url
      FROM rules_sources
      WHERE ruleset = %(ruleset)s
        AND (CAST(%(version)s AS text) IS NULL OR version = CAST(%(version)s AS text))
      ORDER BY created_at DESC, version DESC
      LIMIT 1
    )
"""

_VECTOR_SEARCH_SQL = (
    _SELECTED_SOURCE
    + _RULES_SELECT.format(score_expression="1 - (rc.embedding <=> %(embedding)s::vector)")
    + """
    WHERE rc.embedding IS NOT NULL
    ORDER BY rc.embedding <=> %(embedding)s::vector
    LIMIT %(limit)s
"""
)

_KEYWORD_SEARCH_SQL = (
    _SELECTED_SOURCE
    + _RULES_SELECT.format(score_expression="NULL::double precision")
    + """
    WHERE rc.content ILIKE ('%%' || %(query)s || '%%')
       OR rd.title ILIKE ('%%' || %(query)s || '%%')
       OR rc.heading ILIKE ('%%' || %(query)s || '%%')
    ORDER BY rd.ordinal ASC, rc.chunk_index ASC
    LIMIT %(limit)s
"""
)

_ENTITY_SEARCH_SQL = """
    WITH selected_source AS (
      SELECT id, ruleset, version, license_name, license_url, source_url
      FROM rules_sources
      WHERE ruleset = %(ruleset)s
        AND (CAST(%(version)s AS text) IS NULL OR version = CAST(%(version)s AS text))
      ORDER BY created_at DESC, version DESC
      LIMIT 1
    )
    SELECT
      re.id,
      re.source_id,
      re.ruleset,
      re.version,
      re.entity_type,
      re.name,
      re.slug,
      re.summary,
      re.body,
      re.source_path,
      re.source_heading,
      re.source_chunk_id,
      re.metadata,
      rd.id AS document_id,
      ss.license_name,
      ss.license_url,
      ss.source_url,
      CASE
        WHEN %(query)s = '' THEN 0::double precision
        WHEN re.slug = regexp_replace(lower(%(query)s), '[^a-z0-9]+', '-', 'g') THEN 1::double precision
        WHEN re.name ILIKE %(query)s THEN 0.95::double precision
        WHEN re.name ILIKE ('%%' || %(query)s || '%%') THEN 0.85::double precision
        WHEN re.summary ILIKE ('%%' || %(query)s || '%%') THEN 0.65::double precision
        WHEN re.body ILIKE ('%%' || %(query)s || '%%') THEN 0.5::double precision
        ELSE 0::double precision
      END AS score
    FROM rules_entities re
    JOIN selected_source ss ON ss.id = re.source_id
    LEFT JOIN rules_chunks rc ON rc.id = re.source_chunk_id
    LEFT JOIN rules_documents rd ON rd.id = rc.document_id
    WHERE (CAST(%(entity_type)s AS text) IS NULL OR re.entity_type = CAST(%(entity_type)s AS text))
      AND (
        %(query)s = ''
        OR re.slug = regexp_replace(lower(%(query)s), '[^a-z0-9]+', '-', 'g')
        OR re.name ILIKE ('%%' || %(query)s || '%%')
        OR re.summary ILIKE ('%%' || %(query)s || '%%')
        OR re.body ILIKE ('%%' || %(query)s || '%%')
      )
    ORDER BY score DESC, re.entity_type ASC, re.name ASC
    LIMIT %(limit)s
"""
