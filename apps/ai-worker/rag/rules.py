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
                    chunk_count += int(existing["chunk_count"] or 0)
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
        conn.commit()

    return {
        "sourceId": source_id,
        "ruleset": resolved_ruleset,
        "version": resolved_version,
        "documentCount": document_count,
        "chunkCount": chunk_count,
        "changedDocumentCount": changed_document_count,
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
        AND (%(version)s IS NULL OR version = %(version)s)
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
