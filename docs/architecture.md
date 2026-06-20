# Architecture

DNDMind is organized as a small multi-service AI product. The architecture keeps product data, AI orchestration, and user experience separate enough to be understandable without becoming over-engineered.

## Components

```mermaid
flowchart LR
  DM[Dungeon Master Browser]
  Web[Next.js Web App<br/>Command center, manual, structured cards]
  API[ASP.NET Core API<br/>Validation, persistence, worker proxy]
  DB[(PostgreSQL + pgvector<br/>Campaigns, chat, memory, vectors)]
  Worker[FastAPI AI Worker<br/>RAG, tools, structured output]
  Provider[Gemini API, Vertex AI Gemini, or Mock LLM<br/>Chat, summaries, suggestions, images]

  DM --> Web
  Web -->|HTTP + X-Dndmind-Client-Id| API
  API -->|SQL| DB
  API -->|AI request context| Worker
  Worker -->|rules and memory search| DB
  Worker -->|mock, Gemini API-key, or Vertex call| Provider
  Provider --> Worker
  Worker -->|answer, citations, tools, cards| API
  API -->|persist messages and traces| DB
  API --> Web
```

```text
Next.js Frontend
  command center UI
  SRD rules search panel
  Canon & Continuity panel
  dense Party Snapshot panel for table-facing PC facts
  compact Encounter Builder for planned and active combat prep
  campaign create, edit, archive, and restore controls
  Campaign Knowledge upload and template UI
  session notes workflow
  structured cards
  tool-call display
  session prep summary

ASP.NET Core API
  public HTTP boundary for the browser
  campaign, party snapshot, encounter planning, session, memory, continuity, and document endpoints
  rules search and local/admin ingestion proxy endpoints
  prompt suggestion, recap, and image-generation proxy endpoints
  campaign archive filtering and restore flow
  demo seed hydration per browser client owner
  document upload validation and filename normalization
  conversation/message/tool-call persistence
  request assembly for the AI worker

FastAPI AI Worker
  mock-first LLM behavior with Gemini API-key and Vertex AI real-chat modes
  guarded campaign response tone as style-only prompt context
  tabletop RPG scope guard and redirect suggestions
  upload sanitization before document chunking and embedding
  versioned SRD rules ingestion and retrieval
  homebrew and campaign memory retrieval
  continuity-aware chat context
  prompt suggestions and campaign recap generation
  session summary extraction
  context-toggle-aware deterministic tool execution
  structured output shaping
  optional NPC, character, and encounter image generation

PostgreSQL + pgvector
  campaign source of truth
  client-owned party member snapshots
  relational memory, continuity, encounter planning, and combat tables
  versioned global rules sources, documents, chunks, and rule entities
  knowledge documents and vector chunks
  conversation and tool-call audit trail
```

## Request Flow

1. The DM uses the Next.js command center to select context toggles, mode, and a prompt.
2. The frontend posts to the ASP.NET Core API.
3. The API loads campaign, party, session, and continuity context from PostgreSQL.
4. The API creates or reuses an AI conversation and stores the user message.
5. The API calls the FastAPI worker with the full request context.
6. The worker rejects clearly out-of-scope prompts before model generation, then plans tools based on the prompt intent, selected mode, and enabled context toggles.
7. The worker returns an answer, citations, tool calls, structured output, and suggested actions.
8. The API stores the assistant message and tool-call traces. Saved encounters also create campaign-memory documents for later retrieval. AI-created continuity suggestions remain proposed until the DM explicitly canonizes them.
9. The frontend renders normal text, citations, tool cards, and structured cards.

Encounter planning is a neighboring workflow rather than a VTT. The browser saves per-campaign, per-client encounter plans with environment, objective, target difficulty, lineup, hazards, treasure, tactics, hooks, notes, status, and a deterministic 5e difficulty estimate. Starting an encounter explicitly creates an active combat, snapshots current party members into combatants, expands the monster lineup into combatants, and links the combat back to the encounter.

Prompt suggestions, campaign recaps, and structured-card image generation use neighboring worker endpoints. They still flow through the API so the browser keeps one product boundary and the worker remains the only model-facing service.

## Campaign Memory vs Continuity

Campaign Memory is broad recall. NPCs, quests, locations, encounters, hooks, memory events, and campaign-memory documents help DNDMind remember useful table material and retrieve it through RAG. It can include summaries, structured cards, and saved prep that may be incomplete or table-facing rather than definitive.

Continuity is the curated truth layer. `continuity_records` are scoped by `campaign_id` and `client_owner_id` and separate established facts, timeline events, unresolved hooks, rumors, player theories, faction developments, retcons, and contradictions. Chat receives canon facts, recent timeline events, unresolved hooks, active rumors/theories, retcons, and warnings as a distinct context section. When answering factual campaign questions, canon continuity outranks ordinary campaign memory.

Continuity status is explicit:

- `proposed` records are suggestions or drafts. AI-generated records, session recap extraction, and chat suggestions must use this status.
- `canon` records are DM-approved campaign truth.
- `contradicted`, `resolved`, and `archived` records preserve history without presenting them as active facts.

Sessions and structured cards can point at continuity through `session_id`, `related_entity_type`, `related_entity_id`, `source_type`, and `source_ref`. Session recaps and structured NPC/location/quest/encounter saves may propose records, but they do not become canon without the explicit canonize action. The continuity checker is deterministic and conservative: it compares proposed text against scoped records using titles, keywords, timing markers, statuses, and simple contradiction cues, then explains the warning instead of pretending to prove narrative truth.

## Why ASP.NET Core + FastAPI

The ASP.NET Core API is the durable application backend. It owns validation, persistence, browser-facing routes, and stable product contracts.

The FastAPI worker owns AI-facing behavior. Python keeps RAG, embeddings, tool orchestration, and model-provider integrations close to the ecosystem where those tools are strongest.

This split is useful for a portfolio project because it demonstrates a realistic production boundary: the product API can remain stable while AI behavior evolves behind a worker contract.

## Trade-Offs

- Two backend services add Docker and networking overhead, but make AI iteration cleaner.
- Mock embeddings are not semantically equivalent to real embeddings, but they make local demos deterministic and free. Gemini embeddings can be enabled at 1536 dimensions to match the current pgvector schema.
- The current worker has a mock-first provider path plus Gemini API-key and Vertex AI chat modes; deterministic mock mode remains the safest portfolio demo path.
- Prompt suggestions and campaign recaps reuse the same mock/provider split as chat so local review stays deterministic.
- Structured-card image generation is disabled by default and returns deterministic placeholders unless explicitly enabled with Gemini API-key or Vertex image provider settings.
- Vertex AI mode uses Application Default Credentials through `google-auth`, so local Docker setups must mount ADC credentials into the worker container without committing them.
- The scope guard is intentionally lightweight and deterministic. It keeps obvious unrelated prompts out of the product path, but it is not a full safety classifier.
- Campaign response tone is a style hint only; the worker prompt explicitly keeps scope, grounding, citations, tool results, and structured-output requirements higher priority.
- Campaign archive is soft state (`archived_at`), so normal campaign lists stay tidy without deleting data.
- Demo memory is copied per browser client owner on first access to preserve local profile isolation while keeping the seeded walkthrough useful.
- Uploaded Campaign Knowledge is capped and sanitized as plain text before chunking so indexing remains bounded and safe for local demos.
- Versioned SRD rules retrieval is intentionally separate from Campaign Knowledge, so official rules can be cited globally while custom table mechanics only affect answers when Homebrew context is enabled.
- SRD ingestion also extracts common actions, bonus actions, reactions, conditions, concentration, death saves, cover, advantage/disadvantage, movement, and turn-economy concepts into global `rules_entities`. These are versioned by ruleset/version and link back to SRD chunks when the source heading is present.
- SRD ingestion also extracts first-class monster stat blocks into global `rules_monsters`. Monster records are versioned by ruleset/version, cite their SRD source chunk when available, and keep parsed stats, traits, actions, reactions, legendary actions, and raw stat-block metadata. Encounter Builder and Combat Command Center use these records as library sources, but planned encounter monsters and combatants are copied snapshots scoped by campaign and browser client owner.
- PostgreSQL + pgvector keeps the stack simple compared with a separate vector database, but large-scale retrieval would eventually need more tuning.
- The sample eval cases and unit tests cover the deterministic quality layer; a full automated eval runner is a clear next step.

## Data Model Highlights

- `campaigns`, `sessions`, and `party_characters` hold campaign setup, archive state, and client-owned party snapshots.
- Party snapshots are compact 5e table state, not a full character builder; combatants copied from party members are snapshots and do not silently sync HP back. Combat condition, concentration, and death-save controls are manually DM-managed state helpers rather than hidden automation.
- `rules_sources`, `rules_documents`, `rules_chunks`, `rules_entities`, and `rules_monsters` store global versioned SRD rules content, monster stat blocks, and citation metadata.
- `knowledge_documents` and `knowledge_chunks` store campaign uploads, homebrew, and memory RAG content.
- `ai_conversations`, `ai_messages`, and `ai_tool_calls` preserve AI interactions.
- `npcs`, `quests`, `locations`, `encounters`, `hooks`, and `memory_events` turn session notes and structured outputs into reusable campaign memory.
- `continuity_records` separate canon facts, timeline events, unresolved hooks, rumors, theories, faction developments, retcons, and contradictions from broader campaign memory. Records remain client-owner scoped and statused as proposed, canon, contradicted, resolved, or archived.
- `encounters` also stores Encounter Builder plans, including selected SRD monsters as `monsterSlug`/ruleset/version snapshots with quantity, HP override, notes, XP, CR, and copied action metadata. Structured encounter saves continue to create campaign-memory documents tagged with `memoryType: "encounter"`, while planner rows can be started as combat through `combats` and `combatants`.
- `combatants` can be created directly from SRD monsters. AC, HP, max HP, source monster identity, and traits/actions metadata are copied into the combatant at insertion time; combat HP never syncs back to `rules_monsters`.
