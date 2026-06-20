import { getClientId } from "./clientIdentity";

export type Campaign = {
  id: string;
  name: string;
  description: string | null;
  systemTone: string;
  currentSessionId: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CampaignInput = {
  name: string;
  description?: string | null;
  systemTone?: string | null;
};

export type PartyCharacter = {
  id: string;
  campaignId: string;
  name: string;
  playerName: string | null;
  ancestry: string | null;
  classSummary: string | null;
  level: number;
  armorClass: number | null;
  maxHp: number | null;
  currentHp: number | null;
  tempHp: number | null;
  initiativeModifier: number | null;
  passivePerception: number | null;
  passiveInsight: number | null;
  passiveInvestigation: number | null;
  savingThrowProficiencies: string[];
  skillProficiencies: string[];
  languages: string[];
  senses: string[];
  speed: string | null;
  spellcasting: string | null;
  limitedResources: Record<string, unknown>;
  conditions: string[];
  deathSaveSuccesses: number | null;
  deathSaveFailures: number | null;
  notes: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type PartyCharacterInput = {
  name: string;
  playerName?: string | null;
  ancestry?: string | null;
  classSummary?: string | null;
  level: number;
  armorClass?: number | null;
  maxHp?: number | null;
  currentHp?: number | null;
  tempHp?: number | null;
  initiativeModifier?: number | null;
  passivePerception?: number | null;
  passiveInsight?: number | null;
  passiveInvestigation?: number | null;
  savingThrowProficiencies?: string[];
  skillProficiencies?: string[];
  languages?: string[];
  senses?: string[];
  speed?: string | null;
  spellcasting?: string | null;
  limitedResources?: Record<string, unknown>;
  conditions?: string[];
  deathSaveSuccesses?: number | null;
  deathSaveFailures?: number | null;
  notes?: string | null;
  metadata?: Record<string, unknown>;
};

export type PartyCharacterEvent = {
  id: string;
  campaignId: string;
  characterId: string;
  eventType: string;
  title: string | null;
  description: string | null;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  sessionId: string | null;
  createdAt: string;
};

export type CombatantType = "pc" | "npc" | "monster";

export type CombatCondition = {
  slug: string;
  name: string;
  ruleset: string | null;
  version: string | null;
  duration: string | null;
  saveAbility: string | null;
  saveDc: number | null;
  notes: string | null;
};

export type Combatant = {
  id: string;
  combatId: string;
  combatantType: CombatantType;
  name: string;
  initiative: number | null;
  turnOrder: number;
  hpCurrent: number | null;
  hpMax: number | null;
  tempHp: number | null;
  armorClass: number | null;
  conditions: CombatCondition[];
  concentrating: boolean;
  concentrationEffect: string | null;
  concentrationStatus: "none" | "active" | "ended" | "broken" | string;
  concentrationEndedAt: string | null;
  deathSaveSuccesses: number | null;
  deathSaveFailures: number | null;
  deathSaveState: "dying" | "stable" | "dead" | null | string;
  notes: string | null;
  sourceType: string | null;
  sourceId: string | null;
  sourceMetadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type Combat = {
  id: string;
  campaignId: string;
  sessionId: string | null;
  name: string;
  roundNumber: number;
  currentTurnIndex: number;
  currentCombatantId: string | null;
  metadata: Record<string, unknown>;
  startedAt: string;
  endedAt: string | null;
  updatedAt: string;
  combatants: Combatant[];
};

export type CombatantInput = {
  name: string;
  combatantType?: CombatantType;
  initiative?: number | null;
  hpCurrent?: number | null;
  hpMax?: number | null;
  tempHp?: number | null;
  armorClass?: number | null;
  conditions?: CombatCondition[];
  concentrating?: boolean;
  concentrationEffect?: string | null;
  concentrationStatus?: "none" | "active" | "ended" | "broken" | string | null;
  deathSaveSuccesses?: number | null;
  deathSaveFailures?: number | null;
  deathSaveState?: "dying" | "stable" | "dead" | string | null;
  notes?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  sourceMetadata?: Record<string, unknown> | null;
};

export type EncounterStatus = "planned" | "active" | "completed";

export type EncounterDifficultyEstimate = {
  totalMonsterXp: number;
  monsterCount: number;
  multiplier: number;
  adjustedXp: number;
  partyThresholds: Record<string, number>;
  difficulty: string;
  warnings: string[];
  isComplete: boolean;
  explanation: string;
};

export type EncounterPlan = {
  id: string;
  campaignId: string;
  sessionId: string | null;
  title: string;
  description: string | null;
  environment: string | null;
  objective: string | null;
  difficultyTarget: string | null;
  status: EncounterStatus;
  summary: string | null;
  outcome: string | null;
  notes: string | null;
  monsters: Record<string, unknown>[];
  hazards: unknown[];
  treasureNotes: string | null;
  tactics: string | null;
  hooks: string[];
  difficultyEstimate: EncounterDifficultyEstimate;
  activeCombatId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
};

export type EncounterPlanInput = {
  title?: string;
  name?: string;
  description?: string | null;
  environment?: string | null;
  objective?: string | null;
  difficultyTarget?: string | null;
  difficulty?: string | null;
  status?: EncounterStatus;
  monsters?: Record<string, unknown>[];
  hazards?: unknown[];
  treasureNotes?: string | null;
  tactics?: string | null;
  notes?: string | null;
  hooks?: string[];
  campaignHooks?: string[];
  rewards?: string[];
  sessionId?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type Session = {
  id: string;
  campaignId: string;
  sessionNumber: number;
  title: string;
  rawNotes: string | null;
  summary: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
};

export type ChatContext = {
  useRules: boolean;
  useCampaignMemory: boolean;
  usePartyInfo: boolean;
  useHomebrew: boolean;
};

export type ChatResponse = {
  conversationId: string;
  answer: string;
  mode: string;
  citations: Citation[];
  toolCalls: ToolCall[];
  structuredOutput: StructuredOutput | null;
  suggestedActions: SuggestedAction[];
};

export type PromptSuggestionMode = "auto" | "rules" | "npc" | "character" | "encounter" | "recap" | "summarize";
export type ResolvedPromptSuggestionMode = Exclude<PromptSuggestionMode, "auto">;

export type PromptSuggestionRequest = {
  campaignId: string;
  sessionId?: string | null;
  mode: PromptSuggestionMode;
  currentInput?: string | null;
};

export type PromptSuggestionResponse = {
  prompt: string;
  mode: PromptSuggestionMode;
  resolvedMode?: ResolvedPromptSuggestionMode | null;
  reason?: string | null;
};

export type ToolCall = {
  toolName: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown> | null;
  success: boolean;
  error: string | null;
};

export type StructuredOutputType =
  | "npc"
  | "character"
  | "quest"
  | "location"
  | "encounter"
  | "continuity"
  | "session_summary"
  | "initiative_order"
  | "dice_roll";

export type StructuredOutput = {
  type: StructuredOutputType;
  data: Record<string, unknown>;
};

export type StructuredImageOutputType = "npc" | "character" | "encounter";
export type ImageStylePreset = "cinematic" | "parchment sketch" | "combat stance" | "anime";

export type ImageGenerationRequest = {
  campaignId: string;
  conversationId?: string | null;
  structuredOutputType: StructuredImageOutputType;
  structuredOutputData: Record<string, unknown>;
  stylePreset?: ImageStylePreset;
};

export type ImageGenerationResponse = {
  imageUrl?: string | null;
  imageData?: string | null;
  imagePrompt: string;
  provider: string;
  model: string;
  status: string;
  error?: string | null;
  imageGeneratedAt?: string | null;
  imageStylePreset?: ImageStylePreset | string | null;
};

export type SaveImageMetadata = {
  imageUrl?: string | null;
  imagePrompt?: string | null;
  imageProvider?: string | null;
  imageModel?: string | null;
  imageGeneratedAt?: string | null;
  imageStylePreset?: ImageStylePreset | string | null;
};

export type SuggestedAction = {
  label: string;
  action: string;
  payload: Record<string, unknown>;
};

export type Citation = {
  source?: string;
  title?: string;
  heading?: string | null;
  chunkId?: string;
  documentId?: string;
  ruleset?: string;
  version?: string;
  category?: string | null;
  path?: string;
  licenseName?: string | null;
  licenseUrl?: string | null;
  sourceUrl?: string | null;
  citationType?: string;
  score?: number;
  snippet?: string;
};

export type RulesSearchMatch = {
  chunkId: string;
  documentId: string;
  title: string;
  category: string | null;
  heading: string | null;
  excerpt: string;
  ruleset: string;
  version: string;
  path: string;
  score: number | null;
  citation: Citation;
};

export type RulesSearchResponse = {
  query: string;
  ruleset: string;
  version: string | null;
  matches: RulesSearchMatch[];
};

export type RuleEntity = {
  id: string;
  sourceId: string;
  ruleset: string;
  version: string;
  entityType: "action" | "bonus_action" | "reaction" | "condition" | "rule_concept" | string;
  name: string;
  slug: string;
  summary: string;
  body: string;
  sourcePath: string | null;
  sourceHeading: string | null;
  sourceChunkId: string | null;
  metadata: Record<string, unknown>;
  citation: Citation;
  createdAt: string;
  updatedAt: string;
};

export type RuleMonster = {
  id: string;
  sourceId: string;
  ruleset: string;
  version: string;
  slug: string;
  name: string;
  size: string | null;
  type: string | null;
  subtype: string | null;
  alignment: string | null;
  armorClass: number | null;
  hitPoints: number | null;
  hitDice: string | null;
  speed: Record<string, unknown>;
  abilityScores: Record<string, unknown>;
  savingThrows: Record<string, unknown>;
  skills: Record<string, unknown>;
  damageVulnerabilities: unknown[];
  damageResistances: unknown[];
  damageImmunities: unknown[];
  conditionImmunities: unknown[];
  senses: Record<string, unknown>;
  languages: string | null;
  challengeRating: string | null;
  xp: number | null;
  proficiencyBonus: number | null;
  traits: Array<{ name?: string; description?: string }>;
  actions: Array<{ name?: string; description?: string }>;
  reactions: Array<{ name?: string; description?: string }>;
  legendaryActions: Array<{ name?: string; description?: string }>;
  sourcePath: string | null;
  sourceChunkId: string | null;
  metadata: Record<string, unknown>;
  citation: Citation;
  createdAt: string;
  updatedAt: string;
};

export type RulesIngestResponse = {
  sourceId: string;
  ruleset: string;
  version: string;
  documentCount: number;
  chunkCount: number;
  changedDocumentCount: number;
  entityCount: number;
  monsterCount: number;
  embeddingModel: string;
  mockEmbeddings: boolean;
};

export type KnowledgeDocument = {
  id: string;
  campaignId: string | null;
  sourceType: string;
  title: string;
  originalFilename: string | null;
  metadata: {
    status?: string;
    chunkCount?: number;
    embeddingModel?: string;
    mockEmbeddings?: boolean;
    memoryType?: string;
    encounterId?: string;
    clientOwnerId?: string;
  };
  createdAt: string;
  chunkCount: number;
};

export type IngestDocumentResponse = {
  documentId: string;
  chunkCount: number;
  embeddingModel: string;
  mockEmbeddings: boolean;
};

export type MemoryNpc = {
  id: string;
  name: string;
  role: string | null;
  description: string | null;
  disposition: string | null;
  metadata: Record<string, unknown>;
};

export type MemoryQuest = {
  id: string;
  title: string;
  status: string;
  description: string | null;
};

export type MemoryLocation = {
  id: string;
  name: string;
  description: string | null;
  locationType: string | null;
};

export type MemoryEncounter = {
  id: string;
  campaignId: string;
  sessionId: string | null;
  title: string;
  summary: string | null;
  outcome: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
};

export type ExtractedEncounterSummary = {
  title: string;
  summary: string | null;
  outcome: string | null;
};

export type MemoryEvent = {
  id: string;
  eventType: string;
  title: string;
  description: string | null;
};

export type HookStatus = "open" | "rumor" | "lead" | "active" | "resolved" | "dropped";

export type MemoryHook = {
  id: string;
  campaignId: string;
  sessionId: string | null;
  title: string;
  description: string | null;
  status: HookStatus;
  resolution: string | null;
  relatedEntityType: string | null;
  relatedEntityName: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type CampaignMemory = {
  npcs: MemoryNpc[];
  quests: MemoryQuest[];
  locations: MemoryLocation[];
  encounters: MemoryEncounter[];
  events: MemoryEvent[];
  hooks: MemoryHook[];
};

export type ContinuityRecordType =
  | "fact"
  | "timeline_event"
  | "hook"
  | "rumor"
  | "theory"
  | "faction_development"
  | "retcon"
  | "contradiction";

export type ContinuityStatus = "proposed" | "canon" | "contradicted" | "resolved" | "archived";
export type ContinuitySourceType = "manual" | "chat" | "session_summary" | "structured_card" | "import";

export type ContinuityRecord = {
  id: string;
  campaignId: string;
  clientOwnerId: string;
  type: ContinuityRecordType;
  title: string;
  body: string;
  status: ContinuityStatus;
  occurredAtText: string | null;
  sessionId: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  sourceType: ContinuitySourceType;
  sourceRef: string | null;
  confidence: number | null;
  tags: string[];
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
};

export type ContinuityRecordInput = {
  type: ContinuityRecordType | string;
  title: string;
  body: string;
  status?: ContinuityStatus | string | null;
  occurredAtText?: string | null;
  sessionId?: string | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  sourceType?: ContinuitySourceType | string | null;
  sourceRef?: string | null;
  confidence?: number | null;
  tags?: string[];
  metadata?: Record<string, unknown> | null;
};

export type ContinuityWarning = {
  severity: "info" | "warning" | "conflict" | string;
  reason: string;
  matchedTerms: string[];
  matchedDates: string[];
  record: ContinuityRecord | null;
};

export type ContinuityCheckResponse = {
  text: string;
  warnings: ContinuityWarning[];
};

export type SessionSummaryResponse = {
  session: Session;
  summary: {
    summary: string;
    importantEvents: string[];
    npcs: MemoryNpc[];
    locations: MemoryLocation[];
    quests: MemoryQuest[];
    encounters: ExtractedEncounterSummary[];
    items: string[];
    unresolvedHooks: string[];
  };
  memoryDocumentId: string;
};

export type ClearSessionMemoryResponse = {
  session: Session | null;
  deletedMemoryEvents: number;
  deletedHooks: number;
  deletedNpcs: number;
  deletedQuests: number;
  deletedLocations: number;
  deletedEncounters: number;
  deletedMemoryDocuments: number;
};

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080";

async function apiFetch(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("X-Dndmind-Client-Id", getClientId());

  return fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers
  });
}

async function apiErrorMessage(response: Response, fallback: string) {
  const text = await response.text();
  if (!text) {
    return fallback;
  }

  try {
    const payload = JSON.parse(text) as { detail?: unknown; error?: unknown; title?: unknown; status?: unknown };
    const detail = typeof payload.detail === "string" ? payload.detail : typeof payload.error === "string" ? payload.error : "";
    if (detail) {
      return friendlyError(detail, fallback);
    }
    if (typeof payload.title === "string" && typeof payload.status === "number") {
      return friendlyError(`${payload.title} (${payload.status})`, fallback);
    }
  } catch {
    return friendlyError(text, fallback);
  }

  return friendlyError(text, fallback);
}

function friendlyError(message: string, fallback: string) {
  const lower = message.toLowerCase();
  if (lower.includes("temporarily busy") || lower.includes("temporarily overloaded") || lower.includes("high demand") || lower.includes("service unavailable")) {
    return "The AI is busy right now and could not finish. Please try again in a moment.";
  }
  if (lower.includes("api key") || lower.includes("api_key")) {
    return "The AI service is not connected correctly. Ask the app admin to check the setup.";
  }
  if (lower.includes("rate limit") || lower.includes("rate-limit") || lower.includes("quota")) {
    return "The AI is getting too many requests right now. Please wait a moment, then try again.";
  }
  if (lower.includes("image generation")) {
    return message;
  }
  if (lower.includes("embedding dimensions") || lower.includes("database expects") || lower.includes("pgvector schema")) {
    return "Campaign knowledge is not set up correctly. Ask the app admin to check the knowledge setup.";
  }
  if (lower.includes("bad gateway") || lower.includes("ai worker failed") || lower.includes("internal server error")) {
    return "DNDMind could not get an AI response just now. Please try again in a moment.";
  }
  if (lower.includes("bad request") || lower.includes("not found") || lower.includes("unauthorized") || lower.includes("forbidden")) {
    return fallback;
  }
  return message || fallback;
}

function normalizePartyCharacter(value: PartyCharacter): PartyCharacter {
  return {
    ...value,
    savingThrowProficiencies: Array.isArray(value.savingThrowProficiencies) ? value.savingThrowProficiencies : [],
    skillProficiencies: Array.isArray(value.skillProficiencies) ? value.skillProficiencies : [],
    languages: Array.isArray(value.languages) ? value.languages : [],
    senses: Array.isArray(value.senses) ? value.senses : [],
    limitedResources: value.limitedResources && typeof value.limitedResources === "object" && !Array.isArray(value.limitedResources) ? value.limitedResources : {},
    conditions: Array.isArray(value.conditions) ? value.conditions : [],
    metadata: value.metadata && typeof value.metadata === "object" && !Array.isArray(value.metadata) ? value.metadata : {}
  };
}

function normalizeCombatCondition(value: unknown): CombatCondition | null {
  if (typeof value === "string") {
    const name = value.trim();
    if (!name) return null;
    return { slug: slugify(name), name, ruleset: "dnd5e", version: "latest", duration: null, saveAbility: null, saveDc: null, notes: null };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const name = typeof item.name === "string" && item.name.trim() ? item.name.trim() : typeof item.slug === "string" ? item.slug.replace(/[-_]+/g, " ") : "";
  if (!name.trim()) return null;
  return {
    slug: typeof item.slug === "string" && item.slug.trim() ? slugify(item.slug) : slugify(name),
    name,
    ruleset: typeof item.ruleset === "string" ? item.ruleset : "dnd5e",
    version: typeof item.version === "string" ? item.version : "latest",
    duration: typeof item.duration === "string" && item.duration.trim() ? item.duration.trim() : null,
    saveAbility: typeof item.saveAbility === "string" && item.saveAbility.trim() ? item.saveAbility.trim() : null,
    saveDc: typeof item.saveDc === "number" ? item.saveDc : null,
    notes: typeof item.notes === "string" && item.notes.trim() ? item.notes.trim() : null
  };
}

function normalizeCombat(value: Combat): Combat {
  return {
    ...value,
    combatants: Array.isArray(value.combatants)
      ? value.combatants.map((combatant) => ({
          ...combatant,
          conditions: Array.isArray(combatant.conditions) ? combatant.conditions.map(normalizeCombatCondition).filter((condition): condition is CombatCondition => Boolean(condition)) : [],
          concentrationStatus: combatant.concentrationStatus ?? (combatant.concentrating ? "active" : "none"),
          concentrationEffect: combatant.concentrationEffect ?? null,
          concentrationEndedAt: combatant.concentrationEndedAt ?? null,
          deathSaveSuccesses: combatant.deathSaveSuccesses ?? null,
          deathSaveFailures: combatant.deathSaveFailures ?? null,
          deathSaveState: combatant.deathSaveState ?? null
        }))
      : []
  };
}

function slugify(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "condition";
}

export async function getCampaigns(): Promise<Campaign[]> {
  const response = await apiFetch("/api/campaigns", { cache: "no-store" });
  if (!response.ok) {
    throw new Error("DNDMind could not load your campaigns. Refresh the page and try again.");
  }
  return response.json();
}

export async function getArchivedCampaigns(): Promise<Campaign[]> {
  const response = await apiFetch("/api/campaigns/archived", { cache: "no-store" });
  if (response.status === 204) {
    return [];
  }
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not load archived campaigns. Refresh the page and try again."));
  }
  const campaigns = await response.json();
  return Array.isArray(campaigns) ? campaigns : [];
}

export async function createCampaign(input: CampaignInput): Promise<Campaign> {
  const response = await apiFetch("/api/campaigns", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not create that campaign. Please try again."));
  }

  return response.json();
}

export async function archiveCampaign(campaignId: string): Promise<Campaign> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/archive`, {
    method: "POST"
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not archive that campaign. Please try again."));
  }

  return response.json();
}

export async function restoreCampaign(campaignId: string): Promise<Campaign> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/restore`, {
    method: "POST"
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not restore that campaign. Please try again."));
  }

  return response.json();
}

export async function updateCampaign(campaignId: string, input: CampaignInput): Promise<Campaign> {
  const response = await apiFetch(`/api/campaigns/${campaignId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not save that campaign. Please try again."));
  }

  return response.json();
}

export async function getParty(campaignId: string): Promise<PartyCharacter[]> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/party`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("DNDMind could not load the party. Refresh the page and try again.");
  }
  const value = await response.json();
  return Array.isArray(value) ? value.map(normalizePartyCharacter) : [];
}

export async function createPartyCharacter(campaignId: string, input: PartyCharacterInput): Promise<PartyCharacter> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/party`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not add that character. Please try again."));
  }
  return normalizePartyCharacter(await response.json());
}

export async function updatePartyCharacter(campaignId: string, characterId: string, input: PartyCharacterInput): Promise<PartyCharacter> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/party/${characterId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not save that character. Please try again."));
  }
  return normalizePartyCharacter(await response.json());
}

export async function deletePartyCharacter(campaignId: string, characterId: string): Promise<void> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/party/${characterId}`, { method: "DELETE" });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not remove that character. Please try again."));
  }
}

export async function updatePartyCharacterHp(input: {
  campaignId: string;
  characterId: string;
  currentHp: number | null;
  tempHp: number | null;
  conditions?: string[];
  note?: string;
}): Promise<PartyCharacter> {
  const response = await apiFetch(`/api/campaigns/${input.campaignId}/party/${input.characterId}/hp`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ currentHp: input.currentHp, tempHp: input.tempHp, conditions: input.conditions ?? null, note: input.note ?? null })
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not update HP. Please try again."));
  }
  return normalizePartyCharacter(await response.json());
}

export async function updatePartyCharacterLevel(input: {
  campaignId: string;
  characterId: string;
  level: number;
  note?: string;
}): Promise<PartyCharacter> {
  const response = await apiFetch(`/api/campaigns/${input.campaignId}/party/${input.characterId}/level`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ level: input.level, note: input.note ?? null })
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not update the level. Please try again."));
  }
  return normalizePartyCharacter(await response.json());
}

export async function createPartyCharacterEvent(input: {
  campaignId: string;
  characterId: string;
  eventType: string;
  title?: string;
  description?: string;
  sessionId?: string | null;
}): Promise<PartyCharacterEvent> {
  const response = await apiFetch(`/api/campaigns/${input.campaignId}/party/${input.characterId}/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not save that character note. Please try again."));
  }
  return response.json();
}

export async function getPartyCharacterEvents(campaignId: string, characterId: string): Promise<PartyCharacterEvent[]> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/party/${characterId}/events`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("DNDMind could not load that character's history. Refresh the page and try again.");
  }
  return response.json();
}

export async function getRecentPartyEvents(campaignId: string): Promise<PartyCharacterEvent[]> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/party/events`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("DNDMind could not load the party history. Refresh the page and try again.");
  }
  return response.json();
}

export async function getActiveCombat(campaignId: string, sessionId?: string | null): Promise<Combat | null> {
  const query = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
  const response = await apiFetch(`/api/campaigns/${campaignId}/combat/active${query}`, { cache: "no-store" });
  if (response.status === 204) {
    return null;
  }
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not load active combat. Please try again."));
  }
  return normalizeCombat(await response.json());
}

export async function startCombat(campaignId: string, input: { sessionId?: string | null; name?: string | null }): Promise<Combat> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/combat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId: input.sessionId ?? null, name: input.name ?? null })
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not start combat. Please try again."));
  }
  return normalizeCombat(await response.json());
}

export async function addCombatant(combatId: string, input: CombatantInput): Promise<Combat> {
  const response = await apiFetch(`/api/combats/${combatId}/combatants`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not add that combatant. Please try again."));
  }
  return normalizeCombat(await response.json());
}

export async function updateCombatant(combatantId: string, input: CombatantInput): Promise<Combat> {
  const response = await apiFetch(`/api/combatants/${combatantId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not update that combatant. Please try again."));
  }
  return normalizeCombat(await response.json());
}

export async function nextCombatTurn(combatId: string): Promise<Combat> {
  const response = await apiFetch(`/api/combats/${combatId}/next-turn`, { method: "POST" });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not advance combat. Please try again."));
  }
  return normalizeCombat(await response.json());
}

export async function previousCombatTurn(combatId: string): Promise<Combat> {
  const response = await apiFetch(`/api/combats/${combatId}/previous-turn`, { method: "POST" });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not rewind combat. Please try again."));
  }
  return normalizeCombat(await response.json());
}

export async function endCombat(combatId: string): Promise<Combat> {
  const response = await apiFetch(`/api/combats/${combatId}/end`, { method: "POST" });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not end combat. Please try again."));
  }
  return normalizeCombat(await response.json());
}

export async function getEncounters(campaignId: string): Promise<EncounterPlan[]> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/encounters`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not load encounters. Please try again."));
  }
  return response.json();
}

export async function getEncounter(campaignId: string, encounterId: string): Promise<EncounterPlan> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/encounters/${encounterId}`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not load that encounter. Please try again."));
  }
  return response.json();
}

export async function createEncounter(campaignId: string, input: EncounterPlanInput): Promise<{ id: string; encounter: EncounterPlan; memoryDocumentId: string }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/encounters`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not save that encounter. Please try again."));
  }
  return response.json();
}

export async function updateEncounter(campaignId: string, encounterId: string, input: EncounterPlanInput): Promise<{ id: string; encounter: EncounterPlan; memoryDocumentId: string }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/encounters/${encounterId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not update that encounter. Please try again."));
  }
  return response.json();
}

export async function startEncounterCombat(campaignId: string, encounterId: string, input: { sessionId?: string | null; includeParty?: boolean } = {}): Promise<Combat> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/encounters/${encounterId}/start-combat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId: input.sessionId ?? null, includeParty: input.includeParty ?? true })
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not start combat from that encounter. Please try again."));
  }
  return response.json();
}

export async function getSessions(campaignId: string): Promise<Session[]> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/sessions`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("DNDMind could not load your sessions. Refresh the page and try again.");
  }
  return response.json();
}

export async function createSession(input: {
  campaignId: string;
  sessionNumber?: number;
  title: string;
  rawNotes: string;
}): Promise<Session> {
  const response = await apiFetch(`/api/campaigns/${input.campaignId}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sessionNumber: input.sessionNumber ?? 0,
      title: input.title,
      rawNotes: input.rawNotes,
      status: "active"
    })
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not create that session. Please try again."));
  }

  return response.json();
}

export async function updateSession(input: {
  sessionId: string;
  sessionNumber: number;
  title: string;
  rawNotes: string;
  summary?: string | null;
  status?: string;
}): Promise<Session> {
  const response = await apiFetch(`/api/sessions/${input.sessionId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sessionNumber: input.sessionNumber,
      title: input.title,
      rawNotes: input.rawNotes,
      summary: input.summary ?? null,
      status: input.status ?? "active"
    })
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not save that session. Please try again."));
  }

  return response.json();
}

export async function deleteSession(sessionId: string): Promise<void> {
  const response = await apiFetch(`/api/sessions/${sessionId}`, {
    method: "DELETE"
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not delete that session. Please try again."));
  }
}

export async function summarizeSession(sessionId: string): Promise<SessionSummaryResponse> {
  const response = await apiFetch(`/api/sessions/${sessionId}/summarize`, {
    method: "POST"
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not summarize that session. Please try again."));
  }

  return response.json();
}

export async function clearSessionMemory(sessionId: string): Promise<ClearSessionMemoryResponse> {
  const response = await apiFetch(`/api/sessions/${sessionId}/clear-memory`, {
    method: "POST"
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not clear that session memory. Please try again."));
  }

  return response.json();
}

export async function getCampaignMemory(campaignId: string): Promise<CampaignMemory> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/memory`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("DNDMind could not load campaign memory. Refresh the page and try again.");
  }
  return normalizeCampaignMemory(await response.json());
}

function normalizeCampaignMemory(value: unknown): CampaignMemory {
  const memory = value && typeof value === "object" ? (value as Partial<CampaignMemory>) : {};
  return {
    npcs: Array.isArray(memory.npcs) ? memory.npcs : [],
    quests: Array.isArray(memory.quests) ? memory.quests : [],
    locations: Array.isArray(memory.locations) ? memory.locations : [],
    encounters: Array.isArray(memory.encounters) ? memory.encounters : [],
    events: Array.isArray(memory.events) ? memory.events : [],
    hooks: Array.isArray(memory.hooks) ? memory.hooks : []
  };
}

export async function getContinuityRecords(campaignId: string): Promise<ContinuityRecord[]> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/continuity`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("DNDMind could not load campaign continuity. Refresh the page and try again.");
  }
  const value = await response.json();
  return Array.isArray(value) ? value : [];
}

export async function createContinuityRecord(campaignId: string, input: ContinuityRecordInput): Promise<{ id: string; record: ContinuityRecord }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/continuity`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not save that continuity record. Please try again."));
  }
  return response.json();
}

export async function updateContinuityRecord(campaignId: string, recordId: string, input: ContinuityRecordInput): Promise<{ id: string; record: ContinuityRecord }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/continuity/${recordId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not update that continuity record. Please try again."));
  }
  return response.json();
}

export async function canonizeContinuityRecord(campaignId: string, recordId: string): Promise<{ id: string; record: ContinuityRecord }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/continuity/${recordId}/canonize`, { method: "POST" });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not canonize that continuity record. Please try again."));
  }
  return response.json();
}

export async function resolveContinuityRecord(campaignId: string, recordId: string, note?: string): Promise<{ id: string; record: ContinuityRecord }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/continuity/${recordId}/resolve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ note: note ?? null })
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not resolve that continuity record. Please try again."));
  }
  return response.json();
}

export async function archiveContinuityRecord(campaignId: string, recordId: string): Promise<{ id: string; record: ContinuityRecord }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/continuity/${recordId}/archive`, { method: "POST" });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not archive that continuity record. Please try again."));
  }
  return response.json();
}

export async function checkContinuity(campaignId: string, input: { text?: string | null; recordIds?: string[] }): Promise<ContinuityCheckResponse> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/continuity/check`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not check continuity. Please try again."));
  }
  return response.json();
}

export async function getDocuments(campaignId: string): Promise<KnowledgeDocument[]> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/documents`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("DNDMind could not load campaign knowledge. Refresh the page and try again.");
  }
  return response.json();
}

export async function uploadDocument(input: {
  campaignId: string;
  title: string;
  content: string;
  sourceType?: string;
  originalFilename?: string | null;
}): Promise<KnowledgeDocument> {
  const response = await apiFetch(`/api/campaigns/${input.campaignId}/documents/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: input.title,
      content: input.content,
      sourceType: input.sourceType ?? "rules",
      originalFilename: input.originalFilename ?? null,
      metadata: {}
    })
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not add that campaign knowledge. Please try again."));
  }

  return response.json();
}

export async function ingestDocument(documentId: string): Promise<IngestDocumentResponse> {
  const response = await apiFetch(`/api/documents/${documentId}/ingest`, {
    method: "POST"
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not prepare that campaign knowledge. Please try again."));
  }

  return response.json();
}

export async function deleteDocument(documentId: string): Promise<void> {
  const response = await apiFetch(`/api/documents/${documentId}`, { method: "DELETE" });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not remove that campaign knowledge. Please try again."));
  }
}

export async function sendChat(input: {
  campaignId: string;
  conversationId: string | null;
  sessionId?: string | null;
  message: string;
  mode: string;
  context: ChatContext;
}): Promise<ChatResponse> {
  const response = await apiFetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not send that message. Please try again."));
  }

  return response.json();
}

export async function generatePromptSuggestion(input: PromptSuggestionRequest): Promise<PromptSuggestionResponse> {
  const response = await apiFetch("/api/prompt-suggestions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not draft a prompt suggestion. Please try again."));
  }

  return response.json();
}

export async function generateImage(input: ImageGenerationRequest): Promise<ImageGenerationResponse> {
  const response = await apiFetch("/api/images/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not generate an image. Please try again."));
  }

  const image = (await response.json()) as ImageGenerationResponse;
  if (image.status === "failed") {
    throw new Error(image.error || "DNDMind could not generate an image. Please try again.");
  }
  return image;
}

export async function searchRules(input: {
  query: string;
  ruleset?: string | null;
  version?: string | null;
  limit?: number;
}): Promise<RulesSearchResponse> {
  const response = await apiFetch("/api/rules/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not search the SRD rules. Please try again."));
  }

  return response.json();
}

export async function getRuleEntities(input: {
  ruleset?: string | null;
  version?: string | null;
  entityType?: string | null;
  q?: string | null;
} = {}): Promise<RuleEntity[]> {
  const params = new URLSearchParams();
  if (input.ruleset) params.set("ruleset", input.ruleset);
  if (input.version) params.set("version", input.version);
  if (input.entityType) params.set("entityType", input.entityType);
  if (input.q) params.set("q", input.q);
  const query = params.toString();
  const response = await apiFetch(`/api/rules/entities${query ? `?${query}` : ""}`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not load rule references. Please try again."));
  }
  const value = await response.json();
  return Array.isArray(value) ? value : [];
}

export async function getRuleConditions(): Promise<RuleEntity[]> {
  const response = await apiFetch("/api/rules/conditions", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not load rule conditions. Please try again."));
  }
  const value = await response.json();
  return Array.isArray(value) ? value : [];
}

export async function getRuleActions(): Promise<RuleEntity[]> {
  const response = await apiFetch("/api/rules/actions", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not load rule actions. Please try again."));
  }
  const value = await response.json();
  return Array.isArray(value) ? value : [];
}

export async function searchMonsters(input: {
  q?: string | null;
  challengeRatingMin?: string | null;
  challengeRatingMax?: string | null;
  type?: string | null;
  size?: string | null;
  ruleset?: string | null;
  version?: string | null;
} = {}): Promise<RuleMonster[]> {
  const params = new URLSearchParams();
  if (input.q) params.set("q", input.q);
  if (input.challengeRatingMin) params.set("challengeRatingMin", input.challengeRatingMin);
  if (input.challengeRatingMax) params.set("challengeRatingMax", input.challengeRatingMax);
  if (input.type) params.set("type", input.type);
  if (input.size) params.set("size", input.size);
  if (input.ruleset) params.set("ruleset", input.ruleset);
  if (input.version) params.set("version", input.version);
  const query = params.toString();
  const response = await apiFetch(`/api/rules/monsters${query ? `?${query}` : ""}`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not search SRD monsters. Please try again."));
  }
  const value = await response.json();
  return Array.isArray(value) ? value : [];
}

export async function getMonster(slug: string, input: { ruleset?: string | null; version?: string | null } = {}): Promise<RuleMonster> {
  const params = new URLSearchParams();
  if (input.ruleset) params.set("ruleset", input.ruleset);
  if (input.version) params.set("version", input.version);
  const query = params.toString();
  const response = await apiFetch(`/api/rules/monsters/${encodeURIComponent(slug)}${query ? `?${query}` : ""}`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not load that SRD monster. Please try again."));
  }
  return response.json();
}

export async function addMonsterToEncounter(campaignId: string, encounterId: string, input: {
  monsterSlug: string;
  ruleset?: string | null;
  version?: string | null;
  quantity?: number | null;
  hpOverride?: number | null;
  notes?: string | null;
}): Promise<EncounterPlan> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/encounters/${encounterId}/monsters`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not add that monster to the encounter. Please try again."));
  }
  return response.json();
}

export async function addMonsterToCombat(campaignId: string, combatId: string, input: {
  monsterSlug: string;
  ruleset?: string | null;
  version?: string | null;
  quantity?: number | null;
  hpOverride?: number | null;
  initiative?: number | null;
  notes?: string | null;
}): Promise<Combat> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/combats/${combatId}/monsters`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not add that monster to combat. Please try again."));
  }
  return normalizeCombat(await response.json());
}

export async function ingestRules(input: {
  importPath?: string | null;
  ruleset?: string | null;
  version?: string | null;
  title?: string | null;
  licenseName?: string | null;
  licenseUrl?: string | null;
  sourceUrl?: string | null;
} = {}): Promise<RulesIngestResponse> {
  const response = await apiFetch("/api/rules/ingest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not import the SRD rules corpus. Please check the mounted markdown path."));
  }

  return response.json();
}

export async function executeTool(input: {
  campaignId: string | null;
  conversationId: string | null;
  toolName: string;
  arguments: Record<string, unknown>;
}): Promise<ToolCall> {
  const response = await apiFetch("/api/tools/execute", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });

  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not complete that action. Please try again."));
  }

  return response.json();
}

export async function saveNpc(campaignId: string, payload: Record<string, unknown>): Promise<{ id: string; npc: MemoryNpc }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/npcs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not save that NPC. Please try again."));
  }
  return response.json();
}

export async function saveQuest(campaignId: string, payload: Record<string, unknown>): Promise<{ id: string; quest: MemoryQuest }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/quests`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not save that quest. Please try again."));
  }
  return response.json();
}

export async function saveLocation(campaignId: string, payload: Record<string, unknown>): Promise<{ id: string; location: MemoryLocation }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/locations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not save that location. Please try again."));
  }
  return response.json();
}

export async function saveMemoryEvent(campaignId: string, payload: Record<string, unknown>): Promise<{ id: string; memoryEvent: MemoryEvent }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/memory-events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not save that hook. Please try again."));
  }
  return response.json();
}

export async function saveHook(campaignId: string, payload: Record<string, unknown>): Promise<{ id: string; hook: MemoryHook }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/hooks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not save that hook. Please try again."));
  }
  return response.json();
}

export async function updateHook(campaignId: string, hookId: string, payload: Record<string, unknown>): Promise<{ id: string; hook: MemoryHook }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/hooks/${hookId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not update that hook. Please try again."));
  }
  return response.json();
}

export async function resolveHook(campaignId: string, hookId: string, resolution?: string): Promise<{ id: string; hook: MemoryHook }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/hooks/${hookId}/resolve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resolution: resolution ?? null })
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not resolve that hook. Please try again."));
  }
  return response.json();
}

export async function dropHook(campaignId: string, hookId: string): Promise<{ id: string; hook: MemoryHook }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/hooks/${hookId}/drop`, {
    method: "POST"
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not drop that hook. Please try again."));
  }
  return response.json();
}

export async function saveEncounter(campaignId: string, payload: Record<string, unknown>): Promise<{ id: string; encounter: MemoryEncounter; memoryDocumentId: string }> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/encounters`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not save that encounter. Please try again."));
  }
  return response.json();
}

export async function deleteNpc(campaignId: string, npcId: string): Promise<void> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/npcs/${npcId}`, {
    method: "DELETE"
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not delete that NPC. Please try again."));
  }
}

export async function deleteQuest(campaignId: string, questId: string): Promise<void> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/quests/${questId}`, {
    method: "DELETE"
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not delete that quest. Please try again."));
  }
}

export async function deleteLocation(campaignId: string, locationId: string): Promise<void> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/locations/${locationId}`, {
    method: "DELETE"
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not delete that location. Please try again."));
  }
}

export async function deleteMemoryEvent(campaignId: string, eventId: string): Promise<void> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/memory-events/${eventId}`, {
    method: "DELETE"
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not delete that hook. Please try again."));
  }
}

export async function deleteHook(campaignId: string, hookId: string): Promise<void> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/hooks/${hookId}`, {
    method: "DELETE"
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not delete that hook. Please try again."));
  }
}

export async function deleteEncounter(campaignId: string, encounterId: string): Promise<void> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/encounters/${encounterId}`, {
    method: "DELETE"
  });
  if (!response.ok) {
    throw new Error(await apiErrorMessage(response, "DNDMind could not delete that encounter. Please try again."));
  }
}
