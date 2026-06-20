CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text NULL,
  system_tone text NOT NULL DEFAULT 'Helpful, cinematic, rules-aware, and concise.',
  current_session_id uuid NULL,
  archived_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
  visibility text NOT NULL DEFAULT 'private',
  session_number int NOT NULL,
  title text NOT NULL,
  raw_notes text NULL,
  summary text NULL,
  status text NOT NULL DEFAULT 'planned',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE campaigns
  ADD CONSTRAINT campaigns_current_session_fk
  FOREIGN KEY (current_session_id) REFERENCES sessions(id) ON DELETE SET NULL;

CREATE TABLE party_characters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
  name text NOT NULL,
  player_name text NULL,
  ancestry text NULL,
  class_summary text NULL,
  level int NOT NULL DEFAULT 1,
  hp_current int NULL,
  hp_max int NULL,
  temp_hp int NULL,
  armor_class int NULL,
  initiative_modifier int NULL,
  passive_perception int NULL,
  passive_insight int NULL,
  passive_investigation int NULL,
  saving_throw_proficiencies text[] NULL,
  skill_proficiencies text[] NULL,
  languages text[] NULL,
  senses text[] NULL,
  speed text NULL,
  spellcasting text NULL,
  limited_resources jsonb NOT NULL DEFAULT '{}'::jsonb,
  conditions text[] NULL,
  death_save_successes int NULL,
  death_save_failures int NULL,
  notes text NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz NULL,
  CONSTRAINT party_characters_death_saves_check CHECK (
    (death_save_successes IS NULL OR death_save_successes BETWEEN 0 AND 3)
    AND (death_save_failures IS NULL OR death_save_failures BETWEEN 0 AND 3)
  )
);

CREATE TABLE party_character_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
  character_id uuid NOT NULL REFERENCES party_characters(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  title text NULL,
  description text NULL,
  before_state jsonb NULL,
  after_state jsonb NULL,
  session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE knowledge_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  source_type text NOT NULL,
  title text NOT NULL,
  original_filename text NULL,
  content text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE knowledge_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
  campaign_id uuid NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  source_type text NOT NULL,
  chunk_index int NOT NULL,
  heading text NULL,
  content text NOT NULL,
  token_count int NULL,
  embedding vector(1536) NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rules_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ruleset text NOT NULL,
  version text NOT NULL,
  title text NOT NULL,
  license_name text NULL,
  license_url text NULL,
  source_url text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rules_sources_ruleset_version_key UNIQUE (ruleset, version)
);

CREATE TABLE rules_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES rules_sources(id) ON DELETE CASCADE,
  path text NOT NULL,
  title text NOT NULL,
  category text NULL,
  ordinal int NOT NULL DEFAULT 0,
  content_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rules_documents_source_path_key UNIQUE (source_id, path)
);

CREATE TABLE rules_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES rules_documents(id) ON DELETE CASCADE,
  chunk_index int NOT NULL,
  heading text NULL,
  content text NOT NULL,
  char_count int NULL,
  embedding vector(1536) NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rules_chunks_document_chunk_key UNIQUE (document_id, chunk_index)
);

CREATE TABLE rules_entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES rules_sources(id) ON DELETE CASCADE,
  ruleset text NOT NULL,
  version text NOT NULL,
  entity_type text NOT NULL,
  name text NOT NULL,
  slug text NOT NULL,
  summary text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  source_path text NULL,
  source_heading text NULL,
  source_chunk_id uuid NULL REFERENCES rules_chunks(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rules_entities_ruleset_version_type_slug_key UNIQUE (ruleset, version, entity_type, slug)
);

CREATE TABLE rules_monsters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES rules_sources(id) ON DELETE CASCADE,
  ruleset text NOT NULL,
  version text NOT NULL,
  slug text NOT NULL,
  name text NOT NULL,
  size text NULL,
  type text NULL,
  subtype text NULL,
  alignment text NULL,
  armor_class int NULL,
  hit_points int NULL,
  hit_dice text NULL,
  speed jsonb NOT NULL DEFAULT '{}'::jsonb,
  ability_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
  saving_throws jsonb NOT NULL DEFAULT '{}'::jsonb,
  skills jsonb NOT NULL DEFAULT '{}'::jsonb,
  damage_vulnerabilities jsonb NOT NULL DEFAULT '[]'::jsonb,
  damage_resistances jsonb NOT NULL DEFAULT '[]'::jsonb,
  damage_immunities jsonb NOT NULL DEFAULT '[]'::jsonb,
  condition_immunities jsonb NOT NULL DEFAULT '[]'::jsonb,
  senses jsonb NOT NULL DEFAULT '{}'::jsonb,
  languages text NULL,
  challenge_rating text NULL,
  xp int NULL,
  proficiency_bonus int NULL,
  traits jsonb NOT NULL DEFAULT '[]'::jsonb,
  actions jsonb NOT NULL DEFAULT '[]'::jsonb,
  reactions jsonb NOT NULL DEFAULT '[]'::jsonb,
  legendary_actions jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_path text NULL,
  source_chunk_id uuid NULL REFERENCES rules_chunks(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rules_monsters_ruleset_version_slug_key UNIQUE (ruleset, version, slug)
);

CREATE TABLE ai_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'New conversation',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('system', 'user', 'assistant', 'tool')),
  mode text NULL,
  content text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ai_tool_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  tool_name text NOT NULL,
  arguments jsonb NOT NULL DEFAULT '{}'::jsonb,
  result jsonb NULL,
  success boolean NOT NULL DEFAULT true,
  error text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE npcs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
  name text NOT NULL,
  role text NULL,
  description text NULL,
  disposition text NULL,
  last_seen_session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT npcs_campaign_client_owner_name_key UNIQUE (campaign_id, client_owner_id, name)
);

CREATE TABLE quests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
  title text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  description text NULL,
  last_seen_session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT quests_campaign_client_owner_title_key UNIQUE (campaign_id, client_owner_id, title)
);

CREATE TABLE locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
  name text NOT NULL,
  description text NULL,
  location_type text NULL,
  last_seen_session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT locations_campaign_client_owner_name_key UNIQUE (campaign_id, client_owner_id, name)
);

CREATE TABLE encounters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
  session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
  title text NOT NULL,
  description text NULL,
  environment text NULL,
  objective text NULL,
  difficulty_target text NULL,
  status text NOT NULL DEFAULT 'planned',
  summary text NULL,
  outcome text NULL,
  notes text NULL,
  monsters jsonb NOT NULL DEFAULT '[]'::jsonb,
  hazards jsonb NOT NULL DEFAULT '[]'::jsonb,
  treasure_notes text NULL,
  tactics text NULL,
  hooks jsonb NOT NULL DEFAULT '[]'::jsonb,
  difficulty_estimate jsonb NOT NULL DEFAULT '{}'::jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz NULL,
  CONSTRAINT encounters_status_check CHECK (status IN ('planned', 'active', 'completed')),
  CONSTRAINT encounters_monsters_array_check CHECK (jsonb_typeof(monsters) = 'array'),
  CONSTRAINT encounters_hazards_array_check CHECK (jsonb_typeof(hazards) = 'array'),
  CONSTRAINT encounters_hooks_array_check CHECK (jsonb_typeof(hooks) = 'array'),
  CONSTRAINT encounters_campaign_client_owner_title_key UNIQUE (campaign_id, client_owner_id, title)
);

CREATE TABLE combats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
  session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
  name text NOT NULL DEFAULT 'Active Combat',
  round_number int NOT NULL DEFAULT 1,
  current_turn_index int NOT NULL DEFAULT 0,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT combats_round_number_check CHECK (round_number >= 1),
  CONSTRAINT combats_current_turn_index_check CHECK (current_turn_index >= 0)
);

CREATE TABLE combatants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  combat_id uuid NOT NULL REFERENCES combats(id) ON DELETE CASCADE,
  combatant_type text NOT NULL DEFAULT 'monster',
  name text NOT NULL,
  initiative int NULL,
  turn_order int NOT NULL DEFAULT 0,
  hp_current int NULL,
  hp_max int NULL,
  temp_hp int NULL,
  armor_class int NULL,
  conditions jsonb NOT NULL DEFAULT '[]'::jsonb,
  concentrating boolean NOT NULL DEFAULT false,
  concentration_effect text NULL,
  concentration_status text NOT NULL DEFAULT 'none',
  concentration_ended_at timestamptz NULL,
  death_save_successes int NULL,
  death_save_failures int NULL,
  death_save_state text NULL,
  notes text NULL,
  source_type text NULL,
  source_id uuid NULL,
  source_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT combatants_type_check CHECK (combatant_type IN ('pc', 'npc', 'monster')),
  CONSTRAINT combatants_conditions_array_check CHECK (jsonb_typeof(conditions) = 'array'),
  CONSTRAINT combatants_concentration_status_check CHECK (concentration_status IN ('none', 'active', 'ended', 'broken')),
  CONSTRAINT combatants_death_saves_check CHECK (
    (death_save_successes IS NULL OR death_save_successes BETWEEN 0 AND 3)
    AND (death_save_failures IS NULL OR death_save_failures BETWEEN 0 AND 3)
    AND (death_save_state IS NULL OR death_save_state IN ('dying', 'stable', 'dead'))
  )
);

ALTER TABLE encounters
ADD COLUMN active_combat_id uuid NULL REFERENCES combats(id) ON DELETE SET NULL;

CREATE TABLE memory_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
  session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  title text NOT NULL,
  description text NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
  session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
  title text NOT NULL,
  description text NULL,
  status text NOT NULL DEFAULT 'open',
  resolution text NULL,
  related_entity_type text NULL,
  related_entity_name text NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hooks_status_check CHECK (status IN ('open', 'rumor', 'lead', 'active', 'resolved', 'dropped'))
);

CREATE TABLE continuity_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'proposed',
  occurred_at_text text NULL,
  session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
  related_entity_type text NULL,
  related_entity_id uuid NULL,
  source_type text NOT NULL DEFAULT 'manual',
  source_ref text NULL,
  confidence numeric NULL,
  tags text[] NOT NULL DEFAULT ARRAY[]::text[],
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz NULL,
  CONSTRAINT continuity_records_type_check CHECK (type IN ('fact', 'timeline_event', 'hook', 'rumor', 'theory', 'faction_development', 'retcon', 'contradiction')),
  CONSTRAINT continuity_records_status_check CHECK (status IN ('proposed', 'canon', 'contradicted', 'resolved', 'archived')),
  CONSTRAINT continuity_records_source_type_check CHECK (source_type IN ('manual', 'chat', 'session_summary', 'structured_card', 'import')),
  CONSTRAINT continuity_records_confidence_check CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1))
);

CREATE INDEX idx_sessions_campaign_id ON sessions(campaign_id);
CREATE INDEX idx_campaigns_archived_at ON campaigns(archived_at);
CREATE INDEX idx_sessions_campaign_client_owner ON sessions(campaign_id, client_owner_id);
CREATE INDEX idx_party_characters_campaign_id ON party_characters(campaign_id);
CREATE INDEX idx_party_characters_campaign_client_owner ON party_characters(campaign_id, client_owner_id, archived_at);
CREATE INDEX idx_party_character_events_campaign_id ON party_character_events(campaign_id);
CREATE INDEX idx_party_character_events_campaign_client_owner ON party_character_events(campaign_id, client_owner_id);
CREATE INDEX idx_party_character_events_character_id ON party_character_events(character_id);
CREATE INDEX idx_knowledge_documents_campaign_id ON knowledge_documents(campaign_id);
CREATE INDEX idx_knowledge_chunks_campaign_id ON knowledge_chunks(campaign_id);
CREATE INDEX idx_knowledge_chunks_document_id ON knowledge_chunks(document_id);
CREATE INDEX idx_knowledge_chunks_embedding_cosine
  ON knowledge_chunks USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 32)
  WHERE embedding IS NOT NULL;
CREATE INDEX idx_rules_sources_ruleset_version ON rules_sources(ruleset, version);
CREATE INDEX idx_rules_documents_source_id ON rules_documents(source_id);
CREATE INDEX idx_rules_documents_category ON rules_documents(category);
CREATE INDEX idx_rules_chunks_document_id ON rules_chunks(document_id);
CREATE INDEX idx_rules_chunks_embedding_cosine
  ON rules_chunks USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 32)
  WHERE embedding IS NOT NULL;
CREATE INDEX idx_rules_entities_source_id ON rules_entities(source_id);
CREATE INDEX idx_rules_entities_lookup ON rules_entities(ruleset, version, entity_type, slug);
CREATE INDEX idx_rules_entities_search ON rules_entities USING gin (to_tsvector('english', name || ' ' || summary || ' ' || body));
CREATE INDEX idx_rules_monsters_source_id ON rules_monsters(source_id);
CREATE INDEX idx_rules_monsters_lookup ON rules_monsters(ruleset, version, slug);
CREATE INDEX idx_rules_monsters_filters ON rules_monsters(ruleset, version, type, size, challenge_rating);
CREATE INDEX idx_rules_monsters_search ON rules_monsters USING gin (to_tsvector('english', name || ' ' || COALESCE(type, '') || ' ' || COALESCE(subtype, '')));
CREATE INDEX idx_ai_conversations_campaign_id ON ai_conversations(campaign_id);
CREATE INDEX idx_ai_messages_conversation_id ON ai_messages(conversation_id);
CREATE INDEX idx_ai_tool_calls_conversation_id ON ai_tool_calls(conversation_id);
CREATE INDEX idx_npcs_campaign_id ON npcs(campaign_id);
CREATE INDEX idx_quests_campaign_id ON quests(campaign_id);
CREATE INDEX idx_locations_campaign_id ON locations(campaign_id);
CREATE INDEX idx_encounters_campaign_id ON encounters(campaign_id);
CREATE INDEX idx_encounters_campaign_client_owner_status ON encounters(campaign_id, client_owner_id, status, archived_at);
CREATE INDEX idx_combats_campaign_client_owner ON combats(campaign_id, client_owner_id, session_id, ended_at);
CREATE UNIQUE INDEX idx_combats_one_active_per_scope
  ON combats (campaign_id, client_owner_id, COALESCE(session_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE ended_at IS NULL;
CREATE INDEX idx_combatants_combat_id ON combatants(combat_id);
CREATE INDEX idx_combatants_turn_order ON combatants(combat_id, initiative DESC NULLS LAST, turn_order ASC, created_at ASC);
CREATE INDEX idx_memory_events_campaign_id ON memory_events(campaign_id);
CREATE INDEX idx_hooks_campaign_id ON hooks(campaign_id);
CREATE INDEX idx_npcs_campaign_client_owner ON npcs(campaign_id, client_owner_id);
CREATE INDEX idx_quests_campaign_client_owner ON quests(campaign_id, client_owner_id);
CREATE INDEX idx_locations_campaign_client_owner ON locations(campaign_id, client_owner_id);
CREATE INDEX idx_encounters_campaign_client_owner ON encounters(campaign_id, client_owner_id);
CREATE INDEX idx_memory_events_campaign_client_owner ON memory_events(campaign_id, client_owner_id);
CREATE INDEX idx_hooks_campaign_client_owner ON hooks(campaign_id, client_owner_id, status);
CREATE INDEX idx_continuity_records_campaign_client_owner ON continuity_records(campaign_id, client_owner_id, status, type, archived_at);
CREATE INDEX idx_continuity_records_related_entity ON continuity_records(campaign_id, client_owner_id, related_entity_type, related_entity_id);

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION monster_cr_sort_key(cr text)
RETURNS double precision AS $$
DECLARE
  clean text := regexp_replace(COALESCE(cr, ''), '[^0-9/]', '', 'g');
  parts text[];
BEGIN
  IF clean = '' THEN
    RETURN 999;
  END IF;
  IF position('/' in clean) > 0 THEN
    parts := string_to_array(clean, '/');
    IF array_length(parts, 1) = 2 AND parts[2]::double precision <> 0 THEN
      RETURN parts[1]::double precision / parts[2]::double precision;
    END IF;
    RETURN 999;
  END IF;
  RETURN clean::double precision;
EXCEPTION WHEN others THEN
  RETURN 999;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

CREATE TRIGGER campaigns_updated_at
BEFORE UPDATE ON campaigns
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER sessions_updated_at
BEFORE UPDATE ON sessions
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER party_characters_updated_at
BEFORE UPDATE ON party_characters
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER npcs_updated_at
BEFORE UPDATE ON npcs
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER quests_updated_at
BEFORE UPDATE ON quests
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER locations_updated_at
BEFORE UPDATE ON locations
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER rules_entities_updated_at
BEFORE UPDATE ON rules_entities
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER rules_monsters_updated_at
BEFORE UPDATE ON rules_monsters
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER encounters_updated_at
BEFORE UPDATE ON encounters
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER combats_updated_at
BEFORE UPDATE ON combats
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER combatants_updated_at
BEFORE UPDATE ON combatants
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER hooks_updated_at
BEFORE UPDATE ON hooks
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER continuity_records_updated_at
BEFORE UPDATE ON continuity_records
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

INSERT INTO campaigns (id, name, description, system_tone)
VALUES (
  '11111111-1111-1111-1111-111111111111',
  'Shadows of Eldermire',
  'A demo campaign about a misty frontier town, a betrayed party, and old magic waking under Blackwater Mine.',
  'Cinematic, practical, and friendly to a busy Dungeon Master.'
);

INSERT INTO sessions (id, campaign_id, session_number, title, raw_notes, summary, status)
VALUES (
  '22222222-2222-2222-2222-222222222222',
  '11111111-1111-1111-1111-111111111111',
  1,
  'The Blackwater Betrayal',
  'Captain Vey betrayed the party at Blackwater Mine. He sold the old royal map to the Ashen Knives and escaped through the smuggler tunnel beneath the collapsed ore lift. Mira Thorn swore to track Vey down. Orren Vale recovered the Dawn Shard from the flooded chapel, but the relic pulsed when it came near the mine''s sealed bronze door.',
  'Captain Vey betrayed the party at Blackwater Mine, sold the royal map to the Ashen Knives, and escaped through an old smuggler tunnel. The party recovered the Dawn Shard and now needs to learn what the relic unlocks.',
  'active'
);

UPDATE campaigns
SET current_session_id = '22222222-2222-2222-2222-222222222222'
WHERE id = '11111111-1111-1111-1111-111111111111';

INSERT INTO party_characters (
  campaign_id, client_owner_id, name, ancestry, class_summary, level, hp_current, hp_max,
  armor_class, passive_perception, passive_insight, passive_investigation,
  saving_throw_proficiencies, skill_proficiencies, languages, senses, speed, spellcasting,
  limited_resources, notes
)
VALUES
  (
    '11111111-1111-1111-1111-111111111111', 'dndmind-demo-client', 'Mira Thorn', 'Human', 'Ranger 4',
    4, 31, 34, 15, 15, 12, 11,
    ARRAY['Strength', 'Dexterity'], ARRAY['Perception', 'Survival', 'Stealth'], ARRAY['Common', 'Elvish'],
    ARRAY['normal vision'], '30 ft.', NULL, '{}'::jsonb,
    'Tracks ash-marked creatures. Swore to find Captain Vey.'
  ),
  (
    '11111111-1111-1111-1111-111111111111', 'dndmind-demo-client', 'Orren Vale', 'Dwarf', 'Cleric 4',
    4, 35, 35, 18, 14, 14, 10,
    ARRAY['Wisdom', 'Charisma'], ARRAY['Insight', 'Medicine', 'Religion'], ARRAY['Common', 'Dwarvish'],
    ARRAY['darkvision 60 ft.'], '25 ft.', 'Prepared divine caster; healing and radiant support.', '{"channelDivinity":2}'::jsonb,
    'Keeper of the Dawn Bell. The Dawn Shard reacts near old ruins.'
  ),
  (
    '11111111-1111-1111-1111-111111111111', 'dndmind-demo-client', 'Nyx', 'Tiefling', 'Rogue 4',
    4, 24, 28, 14, 16, 11, 15,
    ARRAY['Dexterity', 'Intelligence'], ARRAY['Acrobatics', 'Investigation', 'Perception', 'Sleight of Hand', 'Stealth'], ARRAY['Common', 'Infernal'],
    ARRAY['darkvision 60 ft.'], '30 ft.', NULL, '{}'::jsonb,
    'Knows Eldermire smuggling routes and owes a debt to the Silver Lantern Inn.'
  );

INSERT INTO npcs (id, campaign_id, name, role, description, disposition, last_seen_session_id, metadata)
VALUES
  (
    '33333333-3333-3333-3333-333333333333',
    '11111111-1111-1111-1111-111111111111',
    'Captain Vey',
    'traitor and former guide',
    'Betrayed the party at Blackwater Mine, sold the old royal map to the Ashen Knives, and escaped through a smuggler tunnel.',
    'hostile',
    '22222222-2222-2222-2222-222222222222',
    '{"source":"demo_seed"}'
  ),
  (
    '33333333-3333-3333-3333-333333333334',
    '11111111-1111-1111-1111-111111111111',
    'Mayor Elowen',
    'Eldermire patron',
    'Asked the party to protect Eldermire before the next new moon.',
    'friendly',
    '22222222-2222-2222-2222-222222222222',
    '{"source":"demo_seed"}'
  );

INSERT INTO quests (campaign_id, title, status, description, last_seen_session_id, metadata)
VALUES
  (
    '11111111-1111-1111-1111-111111111111',
    'Hunt Captain Vey',
    'open',
    'Find Captain Vey and learn who paid him to sell the royal map.',
    '22222222-2222-2222-2222-222222222222',
    '{"source":"demo_seed"}'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    'Unlock the Dawn Shard',
    'open',
    'Discover why the Dawn Shard reacts to the sealed bronze door under Blackwater Mine.',
    '22222222-2222-2222-2222-222222222222',
    '{"source":"demo_seed"}'
  );

INSERT INTO locations (campaign_id, name, description, location_type, last_seen_session_id, metadata)
VALUES
  (
    '11111111-1111-1111-1111-111111111111',
    'Blackwater Mine',
    'A flooded mine with a sealed bronze door, collapsed ore lift, and old smuggler tunnels.',
    'dungeon',
    '22222222-2222-2222-2222-222222222222',
    '{"source":"demo_seed"}'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    'Silver Lantern Inn',
    'A busy Eldermire tavern where a masked agent left a black feather as a warning.',
    'tavern',
    '22222222-2222-2222-2222-222222222222',
    '{"source":"demo_seed"}'
  );

INSERT INTO memory_events (campaign_id, session_id, event_type, title, description, metadata)
VALUES
  (
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    'important_event',
    'Captain Vey betrayed the party',
    'Captain Vey sold the old royal map to the Ashen Knives and escaped through Blackwater Mine.',
    '{"source":"demo_seed"}'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    'unresolved_hook',
    'Who paid Captain Vey?',
    'The party knows Vey sold the map, but not who funded the betrayal.',
    '{"source":"demo_seed"}'
  );

INSERT INTO hooks (campaign_id, session_id, title, description, status, related_entity_type, related_entity_name, metadata)
VALUES
  (
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    'Who paid Captain Vey?',
    'The party knows Vey sold the map, but not who funded the betrayal.',
    'open',
    'quest',
    'Hunt Captain Vey',
    '{"source":"demo_seed"}'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    'What does the bronze door under Blackwater Mine unlock?',
    'The Dawn Shard pulsed near the sealed bronze door, but no one knows whether it opens a vault, prison, or old shrine.',
    'lead',
    'location',
    'Blackwater Mine',
    '{"source":"demo_seed"}'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    'Why did a masked agent leave a black feather at the Silver Lantern Inn?',
    'Nyx recognizes the inn as a smuggling stop, and the black feather points toward Ashen Knives watchers inside Eldermire.',
    'open',
    'location',
    'Silver Lantern Inn',
    '{"source":"demo_seed"}'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    'Can Mayor Elowen protect Eldermire before the next new moon?',
    'Mayor Elowen asked for help before the next new moon, but the town may already have Ashen Knives informants.',
    'rumor',
    'npc',
    'Mayor Elowen',
    '{"source":"demo_seed"}'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    'Track Captain Vey through the smuggler tunnel',
    'Mira swore to find Vey, and the collapsed ore lift hides the route he used to escape Blackwater Mine.',
    'active',
    'npc',
    'Captain Vey',
    '{"source":"demo_seed"}'
  );

INSERT INTO continuity_records (campaign_id, type, title, body, status, occurred_at_text, session_id, related_entity_type, source_type, source_ref, confidence, tags, metadata)
VALUES
  (
    '11111111-1111-1111-1111-111111111111',
    'timeline_event',
    'Captain Vey betrays the party',
    'Captain Vey sold the old royal map to the Ashen Knives and escaped through the smuggler tunnel beneath Blackwater Mine.',
    'canon',
    'Session 1',
    '22222222-2222-2222-2222-222222222222',
    'npc',
    'manual',
    'demo_seed',
    1.0,
    ARRAY['captain vey', 'ashen knives', 'blackwater mine'],
    '{"source":"demo_seed"}'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    'fact',
    'The Dawn Shard reacts to the bronze door',
    'Orren Vale recovered the Dawn Shard, and it pulsed when brought near the sealed bronze door under Blackwater Mine.',
    'canon',
    'Session 1',
    '22222222-2222-2222-2222-222222222222',
    'location',
    'manual',
    'demo_seed',
    1.0,
    ARRAY['dawn shard', 'blackwater mine'],
    '{"source":"demo_seed"}'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    'hook',
    'Who funded Captain Vey?',
    'The party knows Vey sold the map, but not who paid for the betrayal.',
    'proposed',
    'After Session 1',
    '22222222-2222-2222-2222-222222222222',
    'quest',
    'manual',
    'demo_seed',
    0.8,
    ARRAY['captain vey', 'betrayal'],
    '{"source":"demo_seed"}'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    'rumor',
    'Ashen Knives watchers are inside Eldermire',
    'A black feather at the Silver Lantern Inn points toward Ashen Knives observers, but no watcher has been confirmed.',
    'proposed',
    'After Session 1',
    '22222222-2222-2222-2222-222222222222',
    'faction',
    'manual',
    'demo_seed',
    0.55,
    ARRAY['ashen knives', 'silver lantern inn'],
    '{"source":"demo_seed"}'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    'theory',
    'The bronze door may seal an old shrine',
    'One possible explanation is that the bronze door opens an old shrine, but this has not been established.',
    'proposed',
    'After Session 1',
    '22222222-2222-2222-2222-222222222222',
    'location',
    'manual',
    'demo_seed',
    0.35,
    ARRAY['blackwater mine', 'bronze door'],
    '{"source":"demo_seed"}'
  );
