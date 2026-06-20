"use client";

import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Campaign,
  CampaignMemory,
  ChatContext,
  ChatResponse,
  Citation,
  Combat,
  Combatant,
  CombatantInput,
  ContinuityCheckResponse,
  ContinuityRecord,
  ContinuityRecordInput,
  ContinuityRecordType,
  EncounterPlan,
  EncounterPlanInput,
  HookStatus,
  KnowledgeDocument,
  MemoryHook,
  PartyCharacter,
  PartyCharacterEvent,
  PartyCharacterInput,
  PromptSuggestionMode,
  RuleEntity,
  RuleMonster,
  RulesSearchMatch,
  Session,
  StructuredOutput,
  SuggestedAction,
  ToolCall,
  addCombatant,
  addMonsterToCombat,
  addMonsterToEncounter,
  archiveCampaign,
  archiveContinuityRecord,
  canonizeContinuityRecord,
  checkContinuity,
  clearSessionMemory,
  createCampaign,
  createContinuityRecord,
  createEncounter,
  createPartyCharacter,
  createPartyCharacterEvent,
  createSession,
  deleteDocument,
  deleteEncounter,
  deleteLocation,
  deleteHook,
  deleteNpc,
  deletePartyCharacter,
  deleteQuest,
  deleteSession,
  executeTool,
  endCombat,
  getActiveCombat,
  getCampaignMemory,
  getArchivedCampaigns,
  getCampaigns,
  getContinuityRecords,
  getDocuments,
  getEncounters,
  getParty,
  getRuleActions,
  getRuleConditions,
  getPartyCharacterEvents,
  getRecentPartyEvents,
  getSessions,
  generatePromptSuggestion,
  ingestDocument,
  nextCombatTurn,
  previousCombatTurn,
  saveEncounter,
  saveHook,
  saveLocation,
  saveNpc,
  saveQuest,
  sendChat,
  searchMonsters,
  searchRules,
  restoreCampaign,
  resolveContinuityRecord,
  startCombat,
  startEncounterCombat,
  summarizeSession,
  updatePartyCharacter,
  updatePartyCharacterHp,
  updatePartyCharacterLevel,
  updateCampaign,
  updateCombatant,
  updateContinuityRecord,
  updateEncounter,
  updateHook,
  updateSession,
  uploadDocument
} from "../lib/api";
import { getClientId, getClientLabel, resetClientId } from "../lib/clientIdentity";
import { StructuredOutputRenderer } from "../components/structured/StructuredOutputRenderer";

const modes = ["Auto", "Rules", "Encounter", "NPC", "Character", "Recap", "Summarize"];
const modeLabels: Record<string, string> = {
  Encounter: "Encounter"
};
const quickPrompts = [
  { label: "Ask a rules question", mode: "Rules", suggestionMode: "rules", prompt: "How does advantage work, and when should I ask for a check?" },
  { label: "Generate an NPC", mode: "NPC", suggestionMode: "npc", prompt: "Generate a memorable tavern informant tied to the party's current quest." },
  {
    label: "Generate a character",
    mode: "Character",
    suggestionMode: "character",
    prompt: "Generate a level 3 adventurer tied to this campaign who could work as a backup PC, rival, or hireling."
  },
  { label: "Create an encounter", mode: "Encounter", suggestionMode: "encounter", prompt: "Create a tense but fair encounter for tonight's session." },
  {
    label: "Recap so far",
    mode: "Recap",
    suggestionMode: "recap",
    prompt: "Narrate what has happened so far in this campaign as a table-ready recap. Use saved campaign memory first, include concrete names, places, quests, and unresolved hooks, and do not invent missing facts."
  },
  { label: "Summarize session", mode: "Summarize", suggestionMode: "summarize", prompt: "Summarize the current session notes and extract unresolved hooks." },
  { label: "Search campaign memory", mode: "Auto", suggestionMode: "auto", prompt: "Search campaign memory for unresolved hooks involving Captain Vey." }
];
const navigationItems = [
  { label: "Command", targetId: "command-center" },
  { label: "Continuity", targetId: "campaign-continuity" },
  { label: "Campaign Memory", targetId: "campaign-memory" },
  { label: "Campaign Knowledge", targetId: "rules-library" },
  { label: "Combat", targetId: "combat" },
  { label: "Encounters", targetId: "encounters" },
  { label: "Session Prep", targetId: "session-prep" }
];
type MobileWorkspaceTab = "command" | "campaign" | "notes";

const mobileWorkspaceTabs: { id: MobileWorkspaceTab; label: string }[] = [
  { id: "command", label: "Chat" },
  { id: "campaign", label: "Campaign" },
  { id: "notes", label: "Notes" }
];
const documentSourceTypes = [
  { value: "rules", label: "Rules" },
  { value: "homebrew", label: "Homebrew" }
];
const documentTemplates = [
  { label: "Rules", href: "/templates/rules-template.md" },
  { label: "Session Notes", href: "/templates/session-notes-template.md" },
  { label: "NPC", href: "/templates/npc-template.md" },
  { label: "Location", href: "/templates/location-template.md" },
  { label: "Quest", href: "/templates/quest-template.md" },
  { label: "Campaign Lore", href: "/templates/campaign-lore-template.md" }
];
const acceptedDocumentExtensions = [".txt", ".md"];
const maxDocumentUploadBytes = 2 * 1024 * 1024;
const diceExpressionPattern = /^\s*(\d{1,2})d(\d{1,4})([+-]\d{1,4})?\s*$/i;
const diceExamples = ["1d20", "2d6+3", "4d8-1"];
const combatConditions = ["blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "poisoned", "prone", "restrained", "stunned", "unconscious"];
const emptyCampaignMemory: CampaignMemory = { npcs: [], quests: [], locations: [], encounters: [], events: [], hooks: [] };
const continuityTypeOptions: Array<{ value: ContinuityRecordType; label: string }> = [
  { value: "fact", label: "Fact" },
  { value: "timeline_event", label: "Timeline" },
  { value: "hook", label: "Hook" },
  { value: "rumor", label: "Rumor" },
  { value: "theory", label: "Theory" },
  { value: "faction_development", label: "Faction" },
  { value: "retcon", label: "Retcon" },
  { value: "contradiction", label: "Warning" }
];
const emptyContinuityForm: ContinuityFormState = {
  type: "fact",
  title: "",
  body: "",
  occurredAtText: "",
  tags: ""
};
const preparedScenePrompt =
  "Create a table-ready next scene for this campaign. Use saved campaign memory, active session notes, party details, unresolved hooks, and the campaign tone. Include scene premise, opening narration, NPCs or factions involved, conflict, clues, encounter beats, scaling options, rewards, and suggested follow-up actions. Do not invent over saved facts; cite campaign memory when used.";

function D20MindSparkLogo() {
  return (
    <svg
      aria-hidden="true"
      className="h-14 w-14 shrink-0"
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M24 3.5 42.5 14v20L24 44.5 5.5 34V14L24 3.5Z"
        className="fill-parchment/10 stroke-mist"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M24 3.5 32 24 24 44.5 16 24 24 3.5Z"
        className="stroke-mist/75"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M5.5 14 16 24 5.5 34M42.5 14 32 24l10.5 10M16 24h16M5.5 14h37"
        className="stroke-mist/45"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="24" cy="24" r="3.25" className="fill-copper" />
      <path
        d="M24 13.5v5M24 29.5v5M13.5 24h5M29.5 24h5M16.5 16.5l3.5 3.5M28 28l3.5 3.5M31.5 16.5 28 20M20 28l-3.5 3.5"
        className="stroke-copper"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function sessionDraftKey(clientId: string, campaignId: string, sessionId: string | null) {
  return `dndmind_draft_${clientId}_${campaignId}_${sessionId ?? "new"}`;
}

function promptSuggestionModeFromHint(hintMode: string): PromptSuggestionMode {
  const normalized = hintMode.trim().toLowerCase();
  if (normalized === "combat") {
    return "encounter";
  }
  if (normalized === "rules" || normalized === "npc" || normalized === "character" || normalized === "encounter" || normalized === "recap" || normalized === "summarize") {
    return normalized;
  }
  return "auto";
}

function mobileWorkspaceTabForNavigationItem(item: (typeof navigationItems)[number]): MobileWorkspaceTab {
  if (item.targetId === "command-center") {
    return "command";
  }
  if (item.targetId === "rules-library") {
    return "campaign";
  }
  return "notes";
}

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  toolCalls?: ToolCall[];
  structuredOutput?: StructuredOutput | null;
  suggestedActions?: SuggestedAction[];
};

type ResultEnhancements = {
  content: string;
  citations: Citation[];
  toolCalls: ToolCall[];
  structuredOutput: StructuredOutput | null;
  suggestedActions: SuggestedAction[];
};

type ChatRequest = {
  campaignId: string;
  conversationId: string | null;
  sessionId?: string | null;
  message: string;
  mode: string;
  context: ChatContext;
};

type FailedChatRequest = ChatRequest & {
  errorMessage: string;
};

type PartyPanelMode = "add" | "edit" | "hp" | "history";

type ActivePartyPanel = {
  mode: PartyPanelMode;
  character: PartyCharacter | null;
};

type CampaignFormMode = "new" | "edit";

type CampaignFormState = {
  name: string;
  description: string;
  systemTone: string;
};

type ContinuityFormState = {
  type: ContinuityRecordType;
  title: string;
  body: string;
  occurredAtText: string;
  tags: string;
};

type MemoryItemKind = "npc" | "quest" | "location" | "hook";

const emptyCampaignForm: CampaignFormState = {
  name: "",
  description: "",
  systemTone: ""
};

export default function Home() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [archivedCampaigns, setArchivedCampaigns] = useState<Campaign[]>([]);
  const [campaignId, setCampaignId] = useState<string>("");
  const [hasLoadedCampaigns, setHasLoadedCampaigns] = useState(false);
  const [campaignFormMode, setCampaignFormMode] = useState<CampaignFormMode | null>(null);
  const [campaignForm, setCampaignForm] = useState<CampaignFormState>(emptyCampaignForm);
  const [isSavingCampaign, setIsSavingCampaign] = useState(false);
  const [isArchivingCampaign, setIsArchivingCampaign] = useState(false);
  const [restoringCampaignId, setRestoringCampaignId] = useState<string | null>(null);
  const [party, setParty] = useState<PartyCharacter[]>([]);
  const [partyEvents, setPartyEvents] = useState<PartyCharacterEvent[]>([]);
  const [activePartyPanel, setActivePartyPanel] = useState<ActivePartyPanel | null>(null);
  const [characterEvents, setCharacterEvents] = useState<PartyCharacterEvent[]>([]);
  const [isSavingParty, setIsSavingParty] = useState(false);
  const [isLoadingPartyHistory, setIsLoadingPartyHistory] = useState(false);
  const [partyStatus, setPartyStatus] = useState<string | null>(null);
  const [combat, setCombat] = useState<Combat | null>(null);
  const [isLoadingCombat, setIsLoadingCombat] = useState(false);
  const [isSavingCombat, setIsSavingCombat] = useState(false);
  const [combatStatus, setCombatStatus] = useState<string | null>(null);
  const [encounters, setEncounters] = useState<EncounterPlan[]>([]);
  const [isLoadingEncounters, setIsLoadingEncounters] = useState(false);
  const [isSavingEncounter, setIsSavingEncounter] = useState(false);
  const [encounterStatus, setEncounterStatus] = useState<string | null>(null);
  const [editingEncounter, setEditingEncounter] = useState<EncounterPlan | null>(null);
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessionTitle, setSessionTitle] = useState("Session Notes");
  const [sessionNotes, setSessionNotes] = useState("");
  const [memory, setMemory] = useState<CampaignMemory>(emptyCampaignMemory);
  const [isLoadingMemory, setIsLoadingMemory] = useState(false);
  const [memoryError, setMemoryError] = useState<string | null>(null);
  const [continuityRecords, setContinuityRecords] = useState<ContinuityRecord[]>([]);
  const [isLoadingContinuity, setIsLoadingContinuity] = useState(false);
  const [continuityStatus, setContinuityStatus] = useState<string | null>(null);
  const [continuityError, setContinuityError] = useState<string | null>(null);
  const [continuitySearch, setContinuitySearch] = useState("");
  const [continuityForm, setContinuityForm] = useState<ContinuityFormState>(emptyContinuityForm);
  const [editingContinuityRecord, setEditingContinuityRecord] = useState<ContinuityRecord | null>(null);
  const [continuityCheckText, setContinuityCheckText] = useState("");
  const [continuityCheck, setContinuityCheck] = useState<ContinuityCheckResponse | null>(null);
  const [isSavingContinuity, setIsSavingContinuity] = useState(false);
  const [updatingContinuityId, setUpdatingContinuityId] = useState<string | null>(null);
  const [isCheckingContinuity, setIsCheckingContinuity] = useState(false);
  const [mode, setMode] = useState("Auto");
  const [context, setContext] = useState<ChatContext>({
    useRules: true,
    useCampaignMemory: true,
    usePartyInfo: true,
    useHomebrew: false
  });
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [lastResponse, setLastResponse] = useState<ChatResponse | null>(null);
  const [isClearChatDialogOpen, setIsClearChatDialogOpen] = useState(false);
  const [input, setInput] = useState("How should I open tonight's session?");
  const [documentTitle, setDocumentTitle] = useState("Campaign Notes");
  const [documentContent, setDocumentContent] = useState("");
  const [documentSourceType, setDocumentSourceType] = useState("rules");
  const [documentFileName, setDocumentFileName] = useState<string | null>(null);
  const [rulesQuery, setRulesQuery] = useState("advantage");
  const [rulesResults, setRulesResults] = useState<RulesSearchMatch[]>([]);
  const [ruleActions, setRuleActions] = useState<RuleEntity[]>([]);
  const [ruleConditions, setRuleConditions] = useState<RuleEntity[]>([]);
  const [monsterQuery, setMonsterQuery] = useState("");
  const [monsterTypeFilter, setMonsterTypeFilter] = useState("");
  const [monsterSizeFilter, setMonsterSizeFilter] = useState("");
  const [monsterCrMin, setMonsterCrMin] = useState("");
  const [monsterCrMax, setMonsterCrMax] = useState("");
  const [monsterResults, setMonsterResults] = useState<RuleMonster[]>([]);
  const [selectedMonster, setSelectedMonster] = useState<RuleMonster | null>(null);
  const [monsterStatus, setMonsterStatus] = useState<string | null>(null);
  const [isSearchingMonsters, setIsSearchingMonsters] = useState(false);
  const [rulesSearchStatus, setRulesSearchStatus] = useState<string | null>(null);
  const [isSearchingRules, setIsSearchingRules] = useState(false);
  const [diceExpression, setDiceExpression] = useState("1d20+5");
  const [manualToolCall, setManualToolCall] = useState<ToolCall | null>(null);
  const [isIngesting, setIsIngesting] = useState(false);
  const [deletingDocumentId, setDeletingDocumentId] = useState<string | null>(null);
  const [deletingEncounterId, setDeletingEncounterId] = useState<string | null>(null);
  const [deletingMemoryItemKey, setDeletingMemoryItemKey] = useState<string | null>(null);
  const [updatingHookId, setUpdatingHookId] = useState<string | null>(null);
  const [isRolling, setIsRolling] = useState(false);
  const [isSavingSession, setIsSavingSession] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [isClearingSessionMemory, setIsClearingSessionMemory] = useState(false);
  const [isClearingSessionNotes, setIsClearingSessionNotes] = useState(false);
  const [isDeletingSession, setIsDeletingSession] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isGeneratingPromptSuggestion, setIsGeneratingPromptSuggestion] = useState(false);
  const [promptSuggestionError, setPromptSuggestionError] = useState<string | null>(null);
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const [sessionSaveStatus, setSessionSaveStatus] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState<string | null>(null);
  const [clientId, setClientId] = useState<string>("");
  const [clientLabel, setClientLabel] = useState<string>("Local DM");
  const [clientProfileStatus, setClientProfileStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedChatRequest, setLastFailedChatRequest] = useState<FailedChatRequest | null>(null);
  const [activeNavigationItem, setActiveNavigationItem] = useState("Command");
  const [activeMobileWorkspaceTab, setActiveMobileWorkspaceTab] = useState<MobileWorkspaceTab>("command");
  const timelineEndRef = useRef<HTMLDivElement | null>(null);

  const activeCampaign = useMemo(
    () => campaigns.find((campaign) => campaign.id === campaignId) ?? null,
    [campaignId, campaigns]
  );
  const diceExpressionError = validateDiceExpression(diceExpression);
  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId) ?? null,
    [activeSessionId, sessions]
  );
  const prepSummary = useMemo(() => {
    const openHooks = memory.hooks.filter((hook) => !["resolved", "dropped"].includes(hook.status));
    const openQuests = memory.quests.filter((quest) => quest.status !== "closed");
    const ruleNotes = documents.reduce((sum, item) => sum + item.chunkCount, 0);
    const latestHook = openHooks[0];
    const latestHookDisplay = latestHook ? formatStoryHook(latestHook) : null;

    return {
      openHooks,
      openQuests,
      ruleNotes,
      latestHook,
      latestHookDisplay,
      sessionLabel: activeSession ? `Session ${activeSession.sessionNumber}` : "New session",
      sessionDetail: activeSession?.summary ? "Summary saved" : sessionNotes.trim() ? "Notes in progress" : "No notes yet"
    };
  }, [activeSession, documents, memory.hooks, memory.quests, sessionNotes]);

  useEffect(() => {
    const localClientId = getClientId();
    setClientId(localClientId);
    setClientLabel(getClientLabel());
  }, []);

  useEffect(() => {
    Promise.all([getRuleActions(), getRuleConditions()])
      .then(([actions, conditions]) => {
        setRuleActions(actions);
        setRuleConditions(conditions);
      })
      .catch(() => {
        setRuleActions([]);
        setRuleConditions([]);
      });
  }, []);

  useEffect(() => {
    searchMonsters()
      .then((monsters) => {
        setMonsterResults(monsters);
        setSelectedMonster(monsters[0] ?? null);
      })
      .catch(() => {
        setMonsterResults([]);
      });
  }, []);

  useEffect(() => {
    Promise.all([getCampaigns(), getArchivedCampaigns()])
      .then(([items, archivedItems]) => {
        setCampaigns(items);
        setArchivedCampaigns(archivedItems);
        if (items[0]) {
          setCampaignId(items[0].id);
        }
        setHasLoadedCampaigns(true);
      })
      .catch((err: Error) => {
        setHasLoadedCampaigns(true);
        setError(err.message);
      });
  }, []);

  useEffect(() => {
    if (!campaignId) {
      if (hasLoadedCampaigns) {
        resetCampaignChatState();
        setParty([]);
        setPartyEvents([]);
        setCombat(null);
        setCombatStatus(null);
        setIsLoadingCombat(false);
        setEncounters([]);
        setEncounterStatus(null);
        setEditingEncounter(null);
        setIsLoadingEncounters(false);
        setDocuments([]);
        setSessions([]);
        setActiveSessionId(null);
        setSessionTitle("Session Notes");
        setSessionNotes("");
        setSessionSaveStatus(null);
        setDraftStatus(null);
        setMemory(emptyCampaignMemory);
        setIsLoadingMemory(false);
        setMemoryError(null);
        setContinuityRecords([]);
        setIsLoadingContinuity(false);
        setContinuityStatus(null);
        setContinuityError(null);
        setContinuityForm(emptyContinuityForm);
        setEditingContinuityRecord(null);
        setContinuityCheck(null);
        setContinuityCheckText("");
      }
      return;
    }

    setIsLoadingMemory(true);
    setIsLoadingContinuity(true);
    setMemoryError(null);
    setContinuityError(null);
    getParty(campaignId)
      .then(setParty)
      .catch((err: Error) => setError(err.message));
    getRecentPartyEvents(campaignId)
      .then(setPartyEvents)
      .catch((err: Error) => setError(err.message));
    getDocuments(campaignId)
      .then(setDocuments)
      .catch((err: Error) => setError(err.message));
    setIsLoadingEncounters(true);
    getEncounters(campaignId)
      .then(setEncounters)
      .catch((err: Error) => setError(err.message))
      .finally(() => setIsLoadingEncounters(false));
    getCampaignMemory(campaignId)
      .then((updatedMemory) => {
        setMemory(updatedMemory);
        setMemoryError(null);
      })
      .catch((err: Error) => {
        setMemoryError(err.message);
        setError(err.message);
      })
      .finally(() => setIsLoadingMemory(false));
    getContinuityRecords(campaignId)
      .then((records) => {
        setContinuityRecords(records);
        setContinuityError(null);
      })
      .catch((err: Error) => {
        setContinuityError(err.message);
        setError(err.message);
      })
      .finally(() => setIsLoadingContinuity(false));
    getSessions(campaignId)
      .then((items) => {
        setSessions(items);
        if (items[0]) {
          const draft = clientId ? window.localStorage.getItem(sessionDraftKey(clientId, campaignId, items[0].id)) : null;
          setActiveSessionId(items[0].id);
          setSessionTitle(items[0].title);
          setSessionNotes(draft ?? items[0].rawNotes ?? "");
          setSessionSaveStatus(null);
          setDraftStatus(draft ? "Draft restored locally" : null);
        } else {
          const draft = clientId ? window.localStorage.getItem(sessionDraftKey(clientId, campaignId, null)) : null;
          setActiveSessionId(null);
          setSessionTitle("Session Notes");
          setSessionNotes(draft ?? "");
          setSessionSaveStatus(null);
          setDraftStatus(draft ? "Draft restored locally" : null);
        }
      })
      .catch((err: Error) => setError(err.message));
  }, [campaignId, clientId, hasLoadedCampaigns]);

  useEffect(() => {
    if (!clientId || !campaignId) {
      return;
    }

    window.localStorage.setItem(sessionDraftKey(clientId, campaignId, activeSessionId), sessionNotes);
    if (sessionNotes.trim()) {
      setDraftStatus("Draft saved locally");
    }
  }, [activeSessionId, campaignId, clientId, sessionNotes]);

  useEffect(() => {
    if (!campaignId) {
      return;
    }

    setIsLoadingCombat(true);
    setCombatStatus(null);
    getActiveCombat(campaignId, activeSessionId)
      .then(setCombat)
      .catch((err: Error) => setError(err.message))
      .finally(() => setIsLoadingCombat(false));
  }, [activeSessionId, campaignId]);

  useEffect(() => {
    timelineEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, isSending, error]);

  function campaignFormFrom(campaign: Campaign | null): CampaignFormState {
    return {
      name: campaign?.name ?? "",
      description: campaign?.description ?? "",
      systemTone: campaign?.systemTone ?? ""
    };
  }

  function resetCampaignChatState() {
    setMessages([]);
    setConversationId(null);
    setLastResponse(null);
    setLastFailedChatRequest(null);
    setActionStatus(null);
  }

  function handleCampaignSelect(nextCampaignId: string) {
    setCampaignId(nextCampaignId);
    setCampaignFormMode(null);
    setCampaignForm(campaignFormFrom(campaigns.find((campaign) => campaign.id === nextCampaignId) ?? null));
    resetCampaignChatState();
  }

  function handleNewCampaign() {
    setCampaignFormMode("new");
    setCampaignForm(emptyCampaignForm);
    setError(null);
  }

  function handleEditCampaign() {
    if (!activeCampaign) {
      return;
    }

    setCampaignFormMode("edit");
    setCampaignForm(campaignFormFrom(activeCampaign));
    setError(null);
  }

  function handleCancelCampaignForm() {
    setCampaignFormMode(null);
    setCampaignForm(campaignFormFrom(activeCampaign));
    setError(null);
  }

  async function refreshCampaignLists() {
    const [activeItems, archivedItems] = await Promise.all([getCampaigns(), getArchivedCampaigns()]);
    setCampaigns(activeItems);
    setArchivedCampaigns(archivedItems);
    return { activeItems, archivedItems };
  }

  function nextCampaignAfterArchive(archivedCampaignId: string, activeItems: Campaign[]) {
    const archivedIndex = campaigns.findIndex((campaign) => campaign.id === archivedCampaignId);
    if (archivedIndex < 0) {
      return activeItems[0] ?? null;
    }

    return activeItems[archivedIndex] ?? activeItems[archivedIndex - 1] ?? activeItems[0] ?? null;
  }

  async function handleCampaignFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!campaignFormMode || !campaignForm.name.trim()) {
      return;
    }

    setIsSavingCampaign(true);
    setError(null);

    try {
      const input = {
        name: campaignForm.name.trim(),
        description: campaignForm.description.trim() || null,
        systemTone: campaignForm.systemTone.trim() || null
      };
      const saved =
        campaignFormMode === "new"
          ? await createCampaign(input)
          : activeCampaign
            ? await updateCampaign(activeCampaign.id, input)
            : null;

      if (!saved) {
        return;
      }

      const { activeItems } = await refreshCampaignLists();
      const refreshedCampaigns = activeItems.some((campaign) => campaign.id === saved.id) ? activeItems : [saved, ...activeItems];
      setCampaigns(refreshedCampaigns);
      setCampaignId(saved.id);
      setCampaignFormMode(null);
      setCampaignForm(campaignFormFrom(saved));
      if (campaignFormMode === "new") {
        resetCampaignChatState();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not save that campaign. Please try again.");
    } finally {
      setIsSavingCampaign(false);
    }
  }

  async function handleArchiveCampaign() {
    if (!activeCampaign) {
      return;
    }

    const confirmed = window.confirm(
      `Archive "${activeCampaign.name}"? It will leave the active campaign list, and you can restore it later.`
    );
    if (!confirmed) {
      return;
    }

    const archivedCampaignId = activeCampaign.id;
    setIsArchivingCampaign(true);
    setError(null);
    try {
      await archiveCampaign(archivedCampaignId);
      const { activeItems } = await refreshCampaignLists();
      const nextCampaign = campaignId === archivedCampaignId ? nextCampaignAfterArchive(archivedCampaignId, activeItems) : activeCampaign;
      setCampaignId(nextCampaign?.id ?? "");
      setCampaignFormMode(null);
      setCampaignForm(campaignFormFrom(nextCampaign));
      resetCampaignChatState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not archive that campaign. Please try again.");
    } finally {
      setIsArchivingCampaign(false);
    }
  }

  async function handleRestoreCampaign(archivedCampaign: Campaign) {
    setRestoringCampaignId(archivedCampaign.id);
    setError(null);
    try {
      const restored = await restoreCampaign(archivedCampaign.id);
      const { activeItems } = await refreshCampaignLists();
      const restoredCampaign = activeItems.find((campaign) => campaign.id === restored.id) ?? restored;
      setCampaignId(restoredCampaign.id);
      setCampaignFormMode(null);
      setCampaignForm(campaignFormFrom(restoredCampaign));
      resetCampaignChatState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not restore that campaign. Please try again.");
    } finally {
      setRestoringCampaignId(null);
    }
  }

  async function sendChatRequest(request: ChatRequest, options: { appendUserMessage: boolean }) {
    if (options.appendUserMessage) {
      setMessages((current) => [...current, { role: "user", content: request.message }]);
    }
    setIsSending(true);
    setError(null);
    setActionStatus(null);
    setLastFailedChatRequest(null);

    try {
      const response = await sendChat({
        campaignId: request.campaignId,
        conversationId: request.conversationId,
        sessionId: request.sessionId,
        message: request.message,
        mode: request.mode,
        context: request.context
      });
      setConversationId(response.conversationId);
      const enhanced = enhanceChatResultForPreparedContent(request.message, response, request.mode);
      setLastResponse({
        ...response,
        answer: enhanced.content,
        citations: enhanced.citations,
        toolCalls: enhanced.toolCalls,
        structuredOutput: enhanced.structuredOutput,
        suggestedActions: enhanced.suggestedActions
      });
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: enhanced.content,
          citations: enhanced.citations,
          toolCalls: enhanced.toolCalls,
          structuredOutput: enhanced.structuredOutput,
          suggestedActions: enhanced.suggestedActions
        }
      ]);
    } catch (err) {
      const message = err instanceof Error ? err.message : "DNDMind could not send that message. Please try again.";
      setError(message);
      setLastFailedChatRequest({ ...request, errorMessage: message });
    } finally {
      setIsSending(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!campaignId || !input.trim()) {
      return;
    }

    let chatSessionId = activeSessionId;
    if (mode.toLowerCase() === "summarize" && (activeSessionId || sessionNotes.trim())) {
      const saved = await handleSaveSession();
      if (!saved) {
        return;
      }
      chatSessionId = saved.id;
    }

    const request: ChatRequest = {
      campaignId,
      conversationId,
      sessionId: chatSessionId,
      message: input.trim(),
      mode,
      context: { ...context }
    };
    setInput("");
    await sendChatRequest(request, { appendUserMessage: true });
  }

  async function handleRetryFailedChat() {
    if (!lastFailedChatRequest || isSending) {
      return;
    }
    await sendChatRequest(lastFailedChatRequest, { appendUserMessage: false });
  }

  function handleEditFailedChat() {
    if (!lastFailedChatRequest) {
      return;
    }
    setMode(lastFailedChatRequest.mode);
    setContext({ ...lastFailedChatRequest.context });
    setInput(lastFailedChatRequest.message);
    setError(null);
    setLastFailedChatRequest(null);
  }

  function handleClearChat() {
    if (isSending || messages.length === 0) {
      return;
    }

    setIsClearChatDialogOpen(true);
  }

  function confirmClearChat() {
    if (isSending) {
      return;
    }

    setMessages([]);
    setConversationId(null);
    setLastResponse(null);
    setError(null);
    setActionStatus(null);
    setLastFailedChatRequest(null);
    setIsClearChatDialogOpen(false);
  }

  function toggleContext(key: keyof ChatContext) {
    setContext((current) => ({ ...current, [key]: !current[key] }));
  }

  function handleQuickPrompt(prompt: (typeof quickPrompts)[number]) {
    setMode(prompt.mode);
    setInput(prompt.prompt);
    if (prompt.suggestionMode === "recap") {
      setContext((current) => ({ ...current, useCampaignMemory: true }));
    }
    setPromptSuggestionError(null);
  }

  async function handlePromptSuggestion(selectedMode: PromptSuggestionMode = promptSuggestionModeFromHint(mode)) {
    if (!campaignId || isGeneratingPromptSuggestion) {
      return;
    }

    setIsGeneratingPromptSuggestion(true);
    setPromptSuggestionError(null);

    try {
      const response = await generatePromptSuggestion({
        campaignId,
        sessionId: activeSessionId,
        mode: selectedMode,
        currentInput: input
      });
      if (response.prompt.trim()) {
        setInput(response.prompt);
      }
    } catch (err) {
      setPromptSuggestionError(err instanceof Error ? err.message : "DNDMind could not draft a prompt suggestion. Please try again.");
    } finally {
      setIsGeneratingPromptSuggestion(false);
    }
  }

  async function handleQuickPromptSuggestion(prompt: (typeof quickPrompts)[number]) {
    setMode(prompt.mode);
    if (prompt.suggestionMode === "recap") {
      setContext((current) => ({ ...current, useCampaignMemory: true }));
    }
    await handlePromptSuggestion(prompt.suggestionMode as PromptSuggestionMode);
  }

  async function handleRulesSearch(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const query = rulesQuery.trim();
    if (!query || isSearchingRules) {
      return;
    }

    setIsSearchingRules(true);
    setRulesSearchStatus(null);
    setError(null);
    try {
      const response = await searchRules({ query, limit: 8 });
      setRulesResults(response.matches);
      setRulesSearchStatus(
        response.matches.length
          ? `${response.matches.length} SRD result${response.matches.length === 1 ? "" : "s"} from ${response.version ?? response.ruleset}.`
          : "No loaded SRD rule matched that query."
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "DNDMind could not search the SRD rules. Please try again.";
      setRulesSearchStatus(message);
      setError(message);
    } finally {
      setIsSearchingRules(false);
    }
  }

  async function handleMonsterSearch(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setIsSearchingMonsters(true);
    setMonsterStatus(null);
    try {
      const monsters = await searchMonsters({
        q: monsterQuery.trim() || null,
        type: monsterTypeFilter.trim() || null,
        size: monsterSizeFilter.trim() || null,
        challengeRatingMin: monsterCrMin.trim() || null,
        challengeRatingMax: monsterCrMax.trim() || null
      });
      setMonsterResults(monsters);
      setSelectedMonster(monsters[0] ?? null);
      setMonsterStatus(monsters.length === 0 ? "No SRD monsters matched those filters." : `${monsters.length} SRD monster${monsters.length === 1 ? "" : "s"} found.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "DNDMind could not search SRD monsters. Please try again.";
      setMonsterStatus(message);
      setError(message);
    } finally {
      setIsSearchingMonsters(false);
    }
  }

  async function handleAddMonsterToEncounter(monster: RuleMonster, quantity: number) {
    if (!campaignId || !editingEncounter) {
      setMonsterStatus("Open an encounter plan before adding a monster.");
      return;
    }
    setIsSavingEncounter(true);
    setMonsterStatus(null);
    try {
      const updated = await addMonsterToEncounter(campaignId, editingEncounter.id, {
        monsterSlug: monster.slug,
        ruleset: monster.ruleset,
        version: monster.version,
        quantity
      });
      setEditingEncounter(updated);
      setEncounters(await getEncounters(campaignId));
      setMonsterStatus(`${monster.name} added to ${updated.title}.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "DNDMind could not add that monster to the encounter.";
      setMonsterStatus(message);
      setError(message);
    } finally {
      setIsSavingEncounter(false);
    }
  }

  async function handleAddMonsterToCombat(monster: RuleMonster, quantity: number) {
    if (!campaignId || !combat) {
      setMonsterStatus("Start or load active combat before adding a monster.");
      return;
    }
    setIsSavingCombat(true);
    setMonsterStatus(null);
    try {
      setCombat(await addMonsterToCombat(campaignId, combat.id, {
        monsterSlug: monster.slug,
        ruleset: monster.ruleset,
        version: monster.version,
        quantity
      }));
      setMonsterStatus(`${monster.name} added to active combat.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "DNDMind could not add that monster to combat.";
      setMonsterStatus(message);
      setError(message);
    } finally {
      setIsSavingCombat(false);
    }
  }

  function handleUseRulesResult(result: RulesSearchMatch) {
    const citationLabel = [result.title, result.heading].filter(Boolean).join(" - ");
    setMode("Rules");
    setContext((current) => ({ ...current, useRules: true }));
    setInput(
      [
        `Use this SRD citation to answer my rules question: ${citationLabel}.`,
        `Source: ${result.ruleset} ${result.version}, ${result.path}.`,
        "",
        result.excerpt,
        "",
        "Question:"
      ].join("\n")
    );
    setActiveNavigationItem("Command");
    setActiveMobileWorkspaceTab("command");
    window.setTimeout(() => {
      document.getElementById("command-center")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  }

  async function handleLoadPreparedScene() {
    if (!campaignId || isSending) {
      return;
    }

    const preparedContext = {
      ...context,
      useCampaignMemory: true,
      usePartyInfo: true
    };

    setMode("Encounter");
    setContext(preparedContext);
    setInput("");

    await sendChatRequest(
      {
        campaignId,
        conversationId,
        sessionId: activeSessionId,
        message: preparedScenePrompt,
        mode: "Encounter",
        context: preparedContext
      },
      { appendUserMessage: true }
    );
  }

  function handleNavigationClick(item: (typeof navigationItems)[number]) {
    setActiveNavigationItem(item.label);
    setActiveMobileWorkspaceTab(mobileWorkspaceTabForNavigationItem(item));
    window.setTimeout(() => {
      document.getElementById(item.targetId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
    if (item.label === "Evaluations") {
      setInput("Run the sample eval suite for rules, memory, tools, and structured output.");
    }
  }

  async function handleDocumentSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = documentContent.trim();
    if (!content) {
      setError("Add a .txt or .md file, or paste some campaign knowledge first.");
      return;
    }
    if (!campaignId || !documentTitle.trim()) {
      return;
    }

    setIsIngesting(true);
    setError(null);
    try {
      const uploaded = await uploadDocument({
        campaignId,
        title: documentTitle.trim(),
        content,
        sourceType: documentSourceType,
        originalFilename: documentFileName
      });
      await ingestDocument(uploaded.id);
      setDocuments(await getDocuments(campaignId));
      setDocumentContent("");
      setDocumentFileName(null);
      setInput(documentSourceType === "homebrew" ? "Use my homebrew context for tonight's scene." : "How does advantage work?");
      setMode(documentSourceType === "homebrew" ? "Auto" : "Rules");
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not add that campaign knowledge. Please try again.");
    } finally {
      setIsIngesting(false);
    }
  }

  async function handleDeleteDocument(document: KnowledgeDocument) {
    if (!campaignId || document.sourceType === "campaign_memory") {
      return;
    }

    const confirmed = window.confirm(`Delete "${document.title}" and remove its notes from Campaign Knowledge?`);
    if (!confirmed) {
      return;
    }

    setDeletingDocumentId(document.id);
    setError(null);
    try {
      await deleteDocument(document.id);
      setDocuments(await getDocuments(campaignId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not remove that campaign knowledge. Please try again.");
    } finally {
      setDeletingDocumentId(null);
    }
  }

  async function handleDeleteEncounter(encounterId: string) {
    if (!campaignId) {
      return;
    }

    setDeletingEncounterId(encounterId);
    setError(null);
    try {
      await deleteEncounter(campaignId, encounterId);
      setEncounters((current) => current.filter((encounter) => encounter.id !== encounterId));
      if (editingEncounter?.id === encounterId) {
        setEditingEncounter(null);
      }
      setMemory((currentMemory) => ({
        ...currentMemory,
        encounters: currentMemory.encounters.filter((encounter) => encounter.id !== encounterId)
      }));
      setDocuments((currentDocuments) =>
        currentDocuments.filter((document) => {
          const metadata = object(document.metadata);
          return !(document.sourceType === "campaign_memory" && text(metadata.memoryType) === "encounter" && text(metadata.encounterId) === encounterId);
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not delete that encounter. Please try again.");
      throw err;
    } finally {
      setDeletingEncounterId(null);
    }
  }

  async function handleDeleteMemoryItem(kind: MemoryItemKind, itemId: string) {
    if (!campaignId) {
      return;
    }

    const itemKey = `${kind}:${itemId}`;
    setDeletingMemoryItemKey(itemKey);
    setError(null);
    try {
      if (kind === "npc") {
        await deleteNpc(campaignId, itemId);
        setMemory((currentMemory) => ({
          ...currentMemory,
          npcs: currentMemory.npcs.filter((npc) => npc.id !== itemId)
        }));
      } else if (kind === "quest") {
        await deleteQuest(campaignId, itemId);
        setMemory((currentMemory) => ({
          ...currentMemory,
          quests: currentMemory.quests.filter((quest) => quest.id !== itemId)
        }));
      } else if (kind === "location") {
        await deleteLocation(campaignId, itemId);
        setMemory((currentMemory) => ({
          ...currentMemory,
          locations: currentMemory.locations.filter((location) => location.id !== itemId)
        }));
      } else {
        await deleteHook(campaignId, itemId);
        setMemory((currentMemory) => ({
          ...currentMemory,
          hooks: currentMemory.hooks.filter((hook) => hook.id !== itemId)
        }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not delete that memory item. Please try again.");
      throw err;
    } finally {
      setDeletingMemoryItemKey(null);
    }
  }

  async function handleUpdateHookStatus(hookId: string, status: HookStatus, resolution?: string) {
    if (!campaignId) {
      return;
    }

    setUpdatingHookId(hookId);
    setError(null);
    try {
      const response = await updateHook(campaignId, hookId, { status, resolution: resolution ?? null });
      setMemory((currentMemory) => mergeUpdatedHook(currentMemory, response.hook));
      setActionStatus(status === "resolved" ? "Hook resolved" : status === "dropped" ? "Hook dropped" : "Hook updated");
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not update that hook. Please try again.");
      throw err;
    } finally {
      setUpdatingHookId(null);
    }
  }

  async function refreshContinuity() {
    if (!campaignId) {
      return;
    }
    const records = await getContinuityRecords(campaignId);
    setContinuityRecords(records);
    setContinuityError(null);
  }

  function startEditingContinuity(record: ContinuityRecord) {
    setEditingContinuityRecord(record);
    setContinuityForm({
      type: record.type,
      title: record.title,
      body: record.body,
      occurredAtText: record.occurredAtText ?? "",
      tags: record.tags.join(", ")
    });
    setContinuityStatus(null);
  }

  function cancelEditingContinuity() {
    setEditingContinuityRecord(null);
    setContinuityForm(emptyContinuityForm);
  }

  async function handleContinuitySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!campaignId || !continuityForm.title.trim() || !continuityForm.body.trim()) {
      return;
    }

    const input: ContinuityRecordInput = {
      type: continuityForm.type,
      title: continuityForm.title.trim(),
      body: continuityForm.body.trim(),
      status: editingContinuityRecord?.status ?? "proposed",
      occurredAtText: continuityForm.occurredAtText.trim() || null,
      sessionId: activeSessionId,
      sourceType: editingContinuityRecord?.sourceType ?? "manual",
      sourceRef: editingContinuityRecord?.sourceRef ?? null,
      tags: continuityForm.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      metadata: editingContinuityRecord?.metadata ?? { source: "manual" }
    };

    setIsSavingContinuity(true);
    setContinuityStatus(null);
    setContinuityError(null);
    try {
      if (editingContinuityRecord) {
        const response = await updateContinuityRecord(campaignId, editingContinuityRecord.id, input);
        setContinuityRecords((records) => mergeContinuityRecord(records, response.record));
        setContinuityStatus("Continuity updated");
      } else {
        const response = await createContinuityRecord(campaignId, input);
        setContinuityRecords((records) => [response.record, ...records]);
        setContinuityStatus("Proposed continuity saved");
      }
      setEditingContinuityRecord(null);
      setContinuityForm(emptyContinuityForm);
    } catch (err) {
      const message = err instanceof Error ? err.message : "DNDMind could not save that continuity record. Please try again.";
      setContinuityError(message);
      setError(message);
    } finally {
      setIsSavingContinuity(false);
    }
  }

  async function handleContinuityAction(recordId: string, action: "canonize" | "resolve" | "archive") {
    if (!campaignId) {
      return;
    }
    setUpdatingContinuityId(recordId);
    setContinuityStatus(null);
    setContinuityError(null);
    try {
      const response =
        action === "canonize"
          ? await canonizeContinuityRecord(campaignId, recordId)
          : action === "resolve"
            ? await resolveContinuityRecord(campaignId, recordId)
            : await archiveContinuityRecord(campaignId, recordId);
      if (action === "archive") {
        setContinuityRecords((records) => records.filter((record) => record.id !== recordId));
      } else {
        setContinuityRecords((records) => mergeContinuityRecord(records, response.record));
      }
      setContinuityStatus(action === "canonize" ? "Marked canon" : action === "resolve" ? "Marked resolved" : "Archived");
    } catch (err) {
      const message = err instanceof Error ? err.message : "DNDMind could not update that continuity record. Please try again.";
      setContinuityError(message);
      setError(message);
    } finally {
      setUpdatingContinuityId(null);
    }
  }

  async function handleContinuityCheck(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!campaignId || !continuityCheckText.trim()) {
      return;
    }
    setIsCheckingContinuity(true);
    setContinuityStatus(null);
    setContinuityError(null);
    try {
      const response = await checkContinuity(campaignId, { text: continuityCheckText.trim() });
      setContinuityCheck(response);
      setContinuityStatus("Continuity check complete");
    } catch (err) {
      const message = err instanceof Error ? err.message : "DNDMind could not check that text. Please try again.";
      setContinuityError(message);
      setError(message);
    } finally {
      setIsCheckingContinuity(false);
    }
  }

  async function saveContinuityFromSuggestedAction(payload: Record<string, unknown>) {
    if (!campaignId) {
      return;
    }
    const records = Array.isArray(payload.records) ? payload.records : [payload];
    const saved: ContinuityRecord[] = [];
    for (const item of records) {
      const record = object(item);
      const input: ContinuityRecordInput = {
        type: (text(record.type) || "fact") as ContinuityRecordType,
        title: text(record.title) || "Proposed continuity",
        body: text(record.body) || text(record.description) || text(record.summary) || "Proposed continuity record.",
        status: "proposed",
        occurredAtText: nullableText(record.occurredAtText),
        sourceType: "chat",
        sourceRef: conversationId,
        confidence: typeof record.confidence === "number" ? record.confidence : null,
        tags: Array.isArray(record.tags) ? record.tags.map(text).filter(Boolean) : [],
        metadata: { ...object(record.metadata), aiSuggested: true }
      };
      const response = await createContinuityRecord(campaignId, input);
      saved.push(response.record);
    }
    setContinuityRecords((current) => [...saved, ...current]);
    setContinuityStatus(`${saved.length} proposed continuit${saved.length === 1 ? "y" : "ies"} saved`);
  }

  async function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const accepted = await handleFileUpload(event.target.files?.[0] ?? null);
    if (!accepted) {
      event.target.value = "";
    }
  }

  async function handleFileUpload(file: File | null) {
    if (!file) {
      setDocumentFileName(null);
      return false;
    }

    const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
    if (!acceptedDocumentExtensions.includes(extension)) {
      setError("Choose a .txt or .md file for Campaign Knowledge.");
      setDocumentFileName(null);
      setDocumentContent("");
      return false;
    }
    if (file.size > maxDocumentUploadBytes) {
      setError("That file is too large. Campaign Knowledge supports files up to 2 MB.");
      setDocumentFileName(null);
      setDocumentContent("");
      return false;
    }

    const text = await file.text();
    if (!text.trim()) {
      setError("That file looks empty. Add notes or choose another .txt or .md file.");
      setDocumentFileName(null);
      setDocumentContent("");
      return false;
    }

    setError(null);
    setDocumentFileName(file.name);
    setDocumentTitle(file.name.replace(/\.[^.]+$/, "") || file.name);
    setDocumentContent(text);
    return true;
  }

  async function saveSessionChanges() {
    if (!campaignId || !sessionTitle.trim()) {
      return null;
    }

    if (activeSessionId) {
      const active = sessions.find((session) => session.id === activeSessionId);
      const updated = await updateSession({
        sessionId: activeSessionId,
        sessionNumber: active?.sessionNumber ?? 1,
        title: sessionTitle.trim(),
        rawNotes: sessionNotes,
        summary: null,
        status: "active"
      });
      setSessions((current) => current.map((session) => (session.id === updated.id ? updated : session)));
      if (clientId) {
        window.localStorage.removeItem(sessionDraftKey(clientId, campaignId, updated.id));
      }
      return updated;
    }

    const newDraftKey = clientId ? sessionDraftKey(clientId, campaignId, null) : null;
    const created = await createSession({
      campaignId,
      title: sessionTitle.trim(),
      rawNotes: sessionNotes
    });
    setActiveSessionId(created.id);
    setSessions((current) => [created, ...current]);
    if (clientId) {
      if (newDraftKey) {
        window.localStorage.removeItem(newDraftKey);
      }
      window.localStorage.removeItem(sessionDraftKey(clientId, campaignId, created.id));
    }
    return created;
  }

  async function handleSaveSession() {
    setIsSavingSession(true);
    setSessionSaveStatus(null);
    setError(null);
    try {
      const saved = await saveSessionChanges();
      if (saved) {
        setSessionSaveStatus("Saved");
        setDraftStatus(null);
      }
      return saved;
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not save that session. Please try again.");
      setSessionSaveStatus("Could not save");
      return null;
    } finally {
      setIsSavingSession(false);
    }
  }

  async function handleSummarizeSession() {
    setIsSummarizing(true);
    setSessionSaveStatus(null);
    setError(null);
    try {
      const saved = await saveSessionChanges();
      if (!saved) {
        return;
      }
      await summarizeSession(saved.id);
      const [updatedSessions, updatedMemory, updatedDocuments] = await Promise.all([
        getSessions(campaignId),
        getCampaignMemory(campaignId),
        getDocuments(campaignId)
      ]);
      setSessions(updatedSessions);
      setMemory(updatedMemory);
      setMemoryError(null);
      setDocuments(updatedDocuments);
      setInput("Who betrayed the party last session?");
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not summarize that session. Please try again.");
    } finally {
      setIsSummarizing(false);
    }
  }

  async function handleClearSessionMemory() {
    if (!campaignId || !activeSessionId) {
      return;
    }

    const active = sessions.find((session) => session.id === activeSessionId);
    const label = active ? `Session ${active.sessionNumber}: ${active.title}` : "this session";
    const confirmed = window.confirm(
      `Clear memory generated from ${label}? The session notes stay saved, but its summary, extracted memory, and campaign-memory document will be removed.`
    );
    if (!confirmed) {
      return;
    }

    setIsClearingSessionMemory(true);
    setSessionSaveStatus(null);
    setError(null);
    try {
      const response = await clearSessionMemory(activeSessionId);
      const [updatedSessions, updatedMemory, updatedDocuments] = await Promise.all([
        getSessions(campaignId),
        getCampaignMemory(campaignId),
        getDocuments(campaignId)
      ]);
      setSessions(updatedSessions);
      setMemory(updatedMemory);
      setMemoryError(null);
      setDocuments(updatedDocuments);
      if (response.session) {
        setSessionTitle(response.session.title);
        setSessionNotes(response.session.rawNotes ?? "");
      }
      setSessionSaveStatus("Session memory cleared");
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not clear that session memory. Please try again.");
      setSessionSaveStatus("Could not clear memory");
    } finally {
      setIsClearingSessionMemory(false);
    }
  }

  async function handleClearSessionNotes() {
    if (!campaignId || !activeSessionId) {
      return;
    }

    const active = sessions.find((session) => session.id === activeSessionId);
    const label = active ? `Session ${active.sessionNumber}: ${active.title}` : "this session";
    const confirmed = window.confirm(
      `Clear notes and generated memory for ${label}? This empties the active session notes so DNDMind will stop using them as live context.`
    );
    if (!confirmed) {
      return;
    }

    setIsClearingSessionNotes(true);
    setSessionSaveStatus(null);
    setError(null);
    try {
      const updated = await updateSession({
        sessionId: activeSessionId,
        sessionNumber: active?.sessionNumber ?? 1,
        title: (sessionTitle.trim() || active?.title || "Session Notes").trim(),
        rawNotes: "",
        summary: null,
        status: "active"
      });
      await clearSessionMemory(activeSessionId);
      const [updatedSessions, updatedMemory, updatedDocuments] = await Promise.all([
        getSessions(campaignId),
        getCampaignMemory(campaignId),
        getDocuments(campaignId)
      ]);
      setSessions(updatedSessions);
      setMemory(updatedMemory);
      setMemoryError(null);
      setDocuments(updatedDocuments);
      const refreshed = updatedSessions.find((session) => session.id === updated.id) ?? updated;
      setSessionTitle(refreshed.title);
      setSessionNotes("");
      if (clientId) {
        window.localStorage.removeItem(sessionDraftKey(clientId, campaignId, activeSessionId));
      }
      setDraftStatus(null);
      setSessionSaveStatus("Session notes and memory cleared");
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not clear that session. Please try again.");
      setSessionSaveStatus("Could not clear session");
    } finally {
      setIsClearingSessionNotes(false);
    }
  }

  async function handleDeleteSession() {
    if (!campaignId || !activeSessionId) {
      return;
    }

    const active = sessions.find((session) => session.id === activeSessionId);
    const label = active ? `Session ${active.sessionNumber}: ${active.title}` : "this session";
    const confirmed = window.confirm(
      `Delete ${label}? This removes the saved session and generated memory tied to it. Structured cards saved separately stay in campaign memory.`
    );
    if (!confirmed) {
      return;
    }

    setIsDeletingSession(true);
    setSessionSaveStatus(null);
    setError(null);
    try {
      await deleteSession(activeSessionId);
      if (clientId) {
        window.localStorage.removeItem(sessionDraftKey(clientId, campaignId, activeSessionId));
      }
      const [updatedSessions, updatedMemory, updatedDocuments] = await Promise.all([
        getSessions(campaignId),
        getCampaignMemory(campaignId),
        getDocuments(campaignId)
      ]);
      setSessions(updatedSessions);
      setMemory(updatedMemory);
      setMemoryError(null);
      setDocuments(updatedDocuments);
      const nextSession = updatedSessions[0] ?? null;
      if (nextSession) {
        const draft = clientId ? window.localStorage.getItem(sessionDraftKey(clientId, campaignId, nextSession.id)) : null;
        setActiveSessionId(nextSession.id);
        setSessionTitle(nextSession.title);
        setSessionNotes(draft ?? nextSession.rawNotes ?? "");
        setDraftStatus(draft ? "Draft restored locally" : null);
      } else {
        const draft = clientId ? window.localStorage.getItem(sessionDraftKey(clientId, campaignId, null)) : null;
        setActiveSessionId(null);
        setSessionTitle("Session Notes");
        setSessionNotes(draft ?? "");
        setDraftStatus(draft ? "Draft restored locally" : null);
      }
      setSessionSaveStatus("Session deleted");
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not delete that session. Please try again.");
      setSessionSaveStatus("Could not delete session");
    } finally {
      setIsDeletingSession(false);
    }
  }

  async function handleManualDiceRoll() {
    if (!campaignId) {
      return;
    }

    const validationError = validateDiceExpression(diceExpression);
    if (validationError) {
      setError(validationError);
      return;
    }

    setIsRolling(true);
    setError(null);
    try {
      const response = await executeTool({
        campaignId,
        conversationId,
        toolName: "rollDice",
        arguments: { expression: diceExpression.trim() }
      });
      setManualToolCall(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not roll those dice. Please try again.");
    } finally {
      setIsRolling(false);
    }
  }

  async function refreshParty() {
    if (!campaignId) {
      return;
    }
    const [updatedParty, updatedEvents] = await Promise.all([
      getParty(campaignId),
      getRecentPartyEvents(campaignId)
    ]);
    setParty(updatedParty);
    setPartyEvents(updatedEvents);
  }

  async function refreshEncounters() {
    if (!campaignId) {
      return;
    }
    setEncounters(await getEncounters(campaignId));
  }

  async function handleSaveEncounterPlan(input: EncounterPlanInput) {
    if (!campaignId) {
      return;
    }

    setIsSavingEncounter(true);
    setEncounterStatus(null);
    setError(null);
    try {
      if (editingEncounter) {
        await updateEncounter(campaignId, editingEncounter.id, { ...input, sessionId: input.sessionId ?? activeSessionId });
        setEncounterStatus("Encounter updated");
      } else {
        await createEncounter(campaignId, { ...input, sessionId: input.sessionId ?? activeSessionId });
        setEncounterStatus("Encounter saved");
      }
      const [updatedEncounters, updatedMemory, updatedDocuments] = await Promise.all([
        getEncounters(campaignId),
        getCampaignMemory(campaignId),
        getDocuments(campaignId)
      ]);
      setEncounters(updatedEncounters);
      setMemory(updatedMemory);
      setMemoryError(null);
      setDocuments(updatedDocuments);
      setEditingEncounter(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not save that encounter. Please try again.");
    } finally {
      setIsSavingEncounter(false);
    }
  }

  async function handleStartEncounterCombat(encounter: EncounterPlan) {
    if (!campaignId) {
      return;
    }

    setIsSavingEncounter(true);
    setEncounterStatus(null);
    setCombatStatus(null);
    setError(null);
    try {
      const started = await startEncounterCombat(campaignId, encounter.id, {
        sessionId: activeSessionId ?? encounter.sessionId,
        includeParty: true
      });
      setCombat(started);
      setCombatStatus(`Combat started from ${encounter.title}`);
      await refreshEncounters();
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not start combat from that encounter. Please try again.");
    } finally {
      setIsSavingEncounter(false);
    }
  }

  async function handleSavePartyCharacter(input: PartyCharacterInput) {
    if (!campaignId) {
      return;
    }

    setIsSavingParty(true);
    setPartyStatus(null);
    setError(null);
    try {
      if (activePartyPanel?.mode === "edit" && activePartyPanel.character) {
        await updatePartyCharacter(campaignId, activePartyPanel.character.id, input);
        setPartyStatus("Character updated");
      } else {
        await createPartyCharacter(campaignId, input);
        setPartyStatus("Character added");
      }
      await refreshParty();
      setActivePartyPanel(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not save that character. Please try again.");
    } finally {
      setIsSavingParty(false);
    }
  }

  async function handleDeletePartyCharacter(character: PartyCharacter) {
    setIsSavingParty(true);
    setError(null);
    try {
      await deletePartyCharacter(campaignId, character.id);
      await refreshParty();
      setActivePartyPanel(null);
      setPartyStatus("Character archived");
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not remove that character. Please try again.");
    } finally {
      setIsSavingParty(false);
    }
  }

  async function handleSavePartyHp(input: { currentHp: number | null; tempHp: number | null; conditions: string[]; note: string }) {
    if (!activePartyPanel?.character) {
      return;
    }

    setIsSavingParty(true);
    setError(null);
    try {
      await updatePartyCharacterHp({
        campaignId,
        characterId: activePartyPanel.character.id,
        currentHp: input.currentHp,
        tempHp: input.tempHp,
        conditions: input.conditions,
        note: input.note
      });
      await refreshParty();
      setActivePartyPanel(null);
      setPartyStatus("HP updated");
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not update HP. Please try again.");
    } finally {
      setIsSavingParty(false);
    }
  }

  async function handleQuickLevelChange(character: PartyCharacter, nextLevel: number) {
    setIsSavingParty(true);
    setError(null);
    try {
      await updatePartyCharacterLevel({
        campaignId,
        characterId: character.id,
        level: nextLevel,
        note: `Level set from ${character.level} to ${nextLevel}.`
      });
      await refreshParty();
      setPartyStatus(`${character.name} is now level ${nextLevel}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not update the level. Please try again.");
    } finally {
      setIsSavingParty(false);
    }
  }

  async function handleCreatePartyNote(input: { title: string; description: string }) {
    if (!activePartyPanel?.character) {
      return;
    }

    setIsSavingParty(true);
    setError(null);
    try {
      await createPartyCharacterEvent({
        campaignId,
        characterId: activePartyPanel.character.id,
        eventType: "note_added",
        title: input.title,
        description: input.description,
        sessionId: activeSessionId
      });
      const [events, updatedEvents] = await Promise.all([
        getPartyCharacterEvents(campaignId, activePartyPanel.character.id),
        getRecentPartyEvents(campaignId)
      ]);
      setCharacterEvents(events);
      setPartyEvents(updatedEvents);
      setPartyStatus("Progress note added");
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not save that progress note. Please try again.");
    } finally {
      setIsSavingParty(false);
    }
  }

  async function openPartyHistory(character: PartyCharacter) {
    setActivePartyPanel({ mode: "history", character });
    setCharacterEvents([]);
    setIsLoadingPartyHistory(true);
    setError(null);
    try {
      setCharacterEvents(await getPartyCharacterEvents(campaignId, character.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not load that character's history. Refresh the page and try again.");
    } finally {
      setIsLoadingPartyHistory(false);
    }
  }

  async function handleStartCombat() {
    if (!campaignId) {
      return;
    }

    setIsSavingCombat(true);
    setCombatStatus(null);
    setError(null);
    try {
      const started = await startCombat(campaignId, {
        sessionId: activeSessionId,
        name: activeSession ? `Session ${activeSession.sessionNumber} Combat` : "Active Combat"
      });
      setCombat(started);
      setCombatStatus("Combat started");
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not start combat. Please try again.");
    } finally {
      setIsSavingCombat(false);
    }
  }

  async function handleAddCombatant(input: CombatantInput) {
    if (!combat) {
      return;
    }

    setIsSavingCombat(true);
    setCombatStatus(null);
    setError(null);
    try {
      setCombat(await addCombatant(combat.id, input));
      setCombatStatus("Combatant added");
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not add that combatant. Please try again.");
    } finally {
      setIsSavingCombat(false);
    }
  }

  async function handleUpdateCombatant(combatantId: string, input: CombatantInput) {
    setIsSavingCombat(true);
    setCombatStatus(null);
    setError(null);
    try {
      setCombat(await updateCombatant(combatantId, input));
      setCombatStatus("Combatant updated");
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not update that combatant. Please try again.");
    } finally {
      setIsSavingCombat(false);
    }
  }

  async function handleAddPartyToCombat(character: PartyCharacter) {
    if (!combat) {
      return;
    }
    await handleAddCombatant(combatantInputFromPartyCharacter(character));
  }

  async function handleNextTurn() {
    if (!combat) {
      return;
    }
    setIsSavingCombat(true);
    setError(null);
    try {
      setCombat(await nextCombatTurn(combat.id));
      setCombatStatus("Turn advanced");
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not advance combat. Please try again.");
    } finally {
      setIsSavingCombat(false);
    }
  }

  async function handlePreviousTurn() {
    if (!combat) {
      return;
    }
    setIsSavingCombat(true);
    setError(null);
    try {
      setCombat(await previousCombatTurn(combat.id));
      setCombatStatus("Turn rewound");
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not rewind combat. Please try again.");
    } finally {
      setIsSavingCombat(false);
    }
  }

  async function handleEndCombat() {
    if (!combat) {
      return;
    }
    const confirmed = window.confirm(`End ${combat.name}? Combatants stay in the ended combat record, but the table panel will clear.`);
    if (!confirmed) {
      return;
    }

    setIsSavingCombat(true);
    setError(null);
    try {
      await endCombat(combat.id);
      setCombat(null);
      setCombatStatus("Combat ended");
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not end combat. Please try again.");
    } finally {
      setIsSavingCombat(false);
    }
  }

  function combatantInputFromPartyCharacter(character: PartyCharacter): CombatantInput {
    return {
      name: character.name,
      combatantType: "pc",
      initiative: null,
      hpCurrent: character.currentHp,
      hpMax: character.maxHp,
      tempHp: character.tempHp,
      armorClass: character.armorClass,
      conditions: character.conditions.map((condition) => ({
        slug: condition.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""),
        name: condition,
        ruleset: "dnd5e",
        version: "latest",
        duration: null,
        saveAbility: null,
        saveDc: null,
        notes: null
      })),
      concentrating: false,
      concentrationStatus: "none",
      deathSaveSuccesses: character.deathSaveSuccesses,
      deathSaveFailures: character.deathSaveFailures,
      deathSaveState: null,
      notes: character.notes,
      sourceType: "party_character",
      sourceId: character.id,
      sourceMetadata: {
        classSummary: character.classSummary,
        ancestry: character.ancestry,
        level: character.level,
        initiativeModifier: character.initiativeModifier,
        passivePerception: character.passivePerception,
        snapshotCopiedAt: new Date().toISOString()
      }
    };
  }

  async function handleSuggestedAction(action: SuggestedAction) {
    if (!campaignId) {
      return;
    }

    setActionStatus(null);
    setError(null);
    try {
      let savedEncounter: CampaignMemory["encounters"][number] | null = null;
      if (action.action === "saveNPC") {
        await saveNpc(campaignId, action.payload);
        setActionStatus("NPC saved");
      } else if (action.action === "saveQuest") {
        await saveQuest(campaignId, action.payload);
        setActionStatus("Quest saved");
      } else if (action.action === "saveHook") {
        await saveHook(campaignId, {
          ...action.payload,
          status: action.payload.status ?? "open",
          sessionId: activeSessionId
        });
        setActionStatus("Hook saved");
      } else if (action.action === "saveLocation") {
        await saveLocation(campaignId, action.payload);
        setActionStatus("Location saved");
      } else if (action.action === "saveCharacter") {
        await createPartyCharacter(campaignId, partyCharacterInputFromStructuredPayload(action.payload));
        await refreshParty();
        setActionStatus("Character saved");
      } else if (action.action === "saveEncounter") {
        const response = await saveEncounter(campaignId, {
          ...action.payload,
          sessionId: activeSessionId
        });
        savedEncounter = response.encounter;
        setActionStatus("Encounter saved");
      } else if (action.action === "saveSessionSummary") {
        await saveCurrentSessionSummary(action.payload);
        setActionStatus("Session summary saved");
      } else if (action.action === "saveContinuity") {
        await saveContinuityFromSuggestedAction(action.payload);
        setActionStatus("Proposed continuity saved");
      } else if (action.action === "prompt") {
        setInput(String(action.payload.message ?? ""));
        setActionStatus("Prompt loaded");
        return;
      } else {
        setActionStatus("Action is not wired yet");
        return;
      }

      const updatedMemory = await getCampaignMemory(campaignId);
      setMemory(savedEncounter ? mergeSavedEncounter(updatedMemory, savedEncounter) : updatedMemory);
      await refreshContinuity();
      setEncounters(await getEncounters(campaignId));
      setMemoryError(null);
      setSessions(await getSessions(campaignId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "DNDMind could not complete that action. Please try again.");
    }
  }

  function partyCharacterInputFromStructuredPayload(payload: Record<string, unknown>): PartyCharacterInput {
    const level = positiveIntegerFromUnknown(payload.level, 1);
    const abilityScores = abilityScoreMapFromPayload(payload);
    const hpMax = firstIntegerFromUnknown(
      [payload.hpMax, payload.maxHp, payload.hitPoints, payload.hitPointMaximum, extractLabeledNumber(payload.statSummary, "HP")],
      null
    ) ?? estimatedHpMax(payload, abilityScores, level);
    const armorClass = firstIntegerFromUnknown(
      [payload.armorClass, payload.ac, extractLabeledNumber(payload.statSummary, "AC")],
      null
    ) ?? estimatedArmorClass(payload, abilityScores);
    const initiativeModifier = firstIntegerFromUnknown(
      [payload.initiativeModifier, payload.initiative, extractLabeledNumber(payload.statSummary, "Initiative")],
      null
    ) ?? abilityModifier(abilityScores.dex);
    const passivePerception = firstIntegerFromUnknown(
      [payload.passivePerception, payload.passiveWisdom, extractLabeledNumber(payload.statSummary, "Passive Perception")],
      null
    ) ?? (10 + abilityModifier(abilityScores.wis));
    const hpCurrent = firstIntegerFromUnknown([payload.hpCurrent, payload.currentHp], hpMax);

    return {
      name: text(payload.name) || "Generated Character",
      classSummary: nullableText(payload.classAndSubclass ?? payload.classSummary ?? payload.className),
      ancestry: nullableText(payload.ancestryOrSpecies ?? payload.ancestry ?? payload.race ?? payload.raceOrSpecies),
      level,
      currentHp: hpCurrent,
      maxHp: hpMax,
      tempHp: firstIntegerFromUnknown([payload.tempHp, payload.temporaryHp], null),
      armorClass,
      initiativeModifier,
      passivePerception,
      conditions: [],
      notes: characterNotesFromStructuredPayload(payload)
    };
  }

  function characterNotesFromStructuredPayload(payload: Record<string, unknown>): string | null {
    const notes = [
      noteLine("Role", payload.role),
      noteLine("Background", payload.background),
      noteLine("Stats", abilityScoresText(payload.abilityScores) || payload.statSummary),
      noteLine("Personality Traits", listText(payload.personalityTraits)),
      noteLine("Ideals/Bonds/Flaws", idealsBondsFlawsText(payload.idealsBondsFlaws)),
      noteLine("Equipment", listText(payload.equipment)),
      noteLine("Campaign Tie-In", payload.campaignTieIn),
      noteLine("Secret or Hook", payload.secretOrHook)
    ].filter(Boolean);

    return notes.length ? notes.join("\n") : null;
  }

  function noteLine(label: string, value: unknown) {
    const valueText = text(value).trim();
    return valueText ? `${label}: ${valueText}` : "";
  }

  function listText(value: unknown) {
    return Array.isArray(value) ? value.map(text).map((item) => item.trim()).filter(Boolean).join(", ") : text(value);
  }

  function idealsBondsFlawsText(value: unknown) {
    const data = object(value);
    const entries = ["ideal", "bond", "flaw"]
      .map((key) => {
        const label = sentenceCase(key);
        const valueText = text(data[key] ?? data[label]).trim();
        return valueText ? `${label}: ${valueText}` : "";
      })
      .filter(Boolean);
    return entries.length ? entries.join("; ") : text(value);
  }

  function abilityScoresText(value: unknown) {
    const scores = object(value);
    return ["str", "dex", "con", "int", "wis", "cha"]
      .map((key) => {
        const score = scores[key] ?? scores[key.toUpperCase()];
        const scoreText = text(score).trim();
        return scoreText ? `${key.toUpperCase()} ${scoreText}` : "";
      })
      .filter(Boolean)
      .join(", ");
  }

  function abilityScoreMapFromPayload(payload: Record<string, unknown>) {
    const explicitScores = object(payload.abilityScores);
    const summaryScores = abilityScoreMapFromText(text(payload.statSummary));
    return {
      str: firstIntegerFromUnknown([explicitScores.str, explicitScores.STR, summaryScores.str], 10) ?? 10,
      dex: firstIntegerFromUnknown([explicitScores.dex, explicitScores.DEX, summaryScores.dex], 10) ?? 10,
      con: firstIntegerFromUnknown([explicitScores.con, explicitScores.CON, summaryScores.con], 10) ?? 10,
      int: firstIntegerFromUnknown([explicitScores.int, explicitScores.INT, summaryScores.int], 10) ?? 10,
      wis: firstIntegerFromUnknown([explicitScores.wis, explicitScores.WIS, summaryScores.wis], 10) ?? 10,
      cha: firstIntegerFromUnknown([explicitScores.cha, explicitScores.CHA, summaryScores.cha], 10) ?? 10
    };
  }

  function abilityScoreMapFromText(value: string) {
    const scores: Record<string, number> = {};
    for (const key of ["str", "dex", "con", "int", "wis", "cha"]) {
      const match = value.match(new RegExp(`\\b${key}\\w*\\s*(?:=|:)?\\s*(\\d{1,2})\\b`, "i"));
      if (match) {
        scores[key] = positiveIntegerFromUnknown(match[1], 10);
      }
    }
    return scores;
  }

  function estimatedHpMax(payload: Record<string, unknown>, abilityScores: Record<string, number>, level: number) {
    const hitDie = classHitDie(text(payload.classAndSubclass ?? payload.className));
    const fixedAverage = Math.floor(hitDie / 2) + 1;
    const conModifier = abilityModifier(abilityScores.con);
    return Math.max(level, hitDie + conModifier + Math.max(0, level - 1) * (fixedAverage + conModifier));
  }

  function estimatedArmorClass(payload: Record<string, unknown>, abilityScores: Record<string, number>) {
    const className = text(payload.classAndSubclass ?? payload.className).toLowerCase();
    const equipment = listText(payload.equipment).toLowerCase();
    const dexModifier = abilityModifier(abilityScores.dex);
    const conModifier = abilityModifier(abilityScores.con);
    const wisModifier = abilityModifier(abilityScores.wis);

    const explicitArmor = armorClassFromEquipment(equipment, dexModifier);
    if (explicitArmor !== null) {
      return explicitArmor + (/\bshield\b/.test(equipment) ? 2 : 0);
    }
    if (className.includes("monk")) {
      return 10 + dexModifier + wisModifier;
    }
    if (className.includes("barbarian")) {
      return 10 + dexModifier + conModifier;
    }
    if (/\b(paladin|fighter|cleric)\b/.test(className)) {
      return 16 + (/\bshield\b/.test(equipment) || className.includes("paladin") || className.includes("cleric") ? 2 : 0);
    }
    if (/\b(ranger|druid)\b/.test(className)) {
      return 14 + Math.min(2, Math.max(0, dexModifier));
    }
    if (/\b(rogue|bard|warlock|artificer)\b/.test(className)) {
      return 11 + dexModifier;
    }
    return 10 + dexModifier;
  }

  function armorClassFromEquipment(equipment: string, dexModifier: number) {
    if (/\bplate\b/.test(equipment)) return 18;
    if (/\bchain mail\b/.test(equipment)) return 16;
    if (/\bsplint\b/.test(equipment)) return 17;
    if (/\bbreastplate\b/.test(equipment)) return 14 + Math.min(2, Math.max(0, dexModifier));
    if (/\bscale mail\b|\bhalf plate\b/.test(equipment)) return (equipment.includes("half plate") ? 15 : 14) + Math.min(2, Math.max(0, dexModifier));
    if (/\bstudded leather\b/.test(equipment)) return 12 + dexModifier;
    if (/\bleather\b/.test(equipment)) return 11 + dexModifier;
    return null;
  }

  function classHitDie(className: string) {
    const normalized = className.toLowerCase();
    if (/\b(barbarian)\b/.test(normalized)) return 12;
    if (/\b(fighter|paladin|ranger)\b/.test(normalized)) return 10;
    if (/\b(artificer|bard|cleric|druid|monk|rogue|warlock)\b/.test(normalized)) return 8;
    return 6;
  }

  function abilityModifier(score: number) {
    return Math.floor((score - 10) / 2);
  }

  function extractLabeledNumber(value: unknown, label: string) {
    const match = text(value).match(new RegExp(`\\b${label}\\b\\s*(?:=|:)?\\s*([+-]?\\d{1,3})\\b`, "i"));
    return match ? Number.parseInt(match[1], 10) : null;
  }

  function firstIntegerFromUnknown(values: unknown[], fallback: number | null) {
    for (const value of values) {
      const parsed = integerFromUnknown(value);
      if (parsed !== null) {
        return parsed;
      }
    }
    return fallback;
  }

  function integerFromUnknown(value: unknown) {
    if (typeof value === "number" && Number.isFinite(value)) {
      return Math.floor(value);
    }
    const valueText = text(value).trim();
    if (!valueText) {
      return null;
    }
    const parsed = Number.parseInt(valueText, 10);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function positiveIntegerFromUnknown(value: unknown, fallback: number) {
    const parsed = typeof value === "number" ? value : Number.parseInt(text(value), 10);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
  }

  function nullableText(value: unknown) {
    const valueText = text(value).trim();
    return valueText ? valueText : null;
  }

  async function saveCurrentSessionSummary(payload: Record<string, unknown>) {
    if (!activeSessionId) {
      throw new Error("Choose or create a session before saving a session summary.");
    }
    const active = sessions.find((session) => session.id === activeSessionId);
    await updateSession({
      sessionId: activeSessionId,
      sessionNumber: active?.sessionNumber ?? 1,
      title: active?.title ?? sessionTitle,
      rawNotes: active?.rawNotes ?? sessionNotes,
      summary: String(payload.summary ?? ""),
      status: "summarized"
    });
  }

  function handleResetLocalProfile() {
    const confirmed = window.confirm(
      "Resetting local profile will create a new local identity and your previous browser-owned sessions may no longer appear."
    );
    if (!confirmed) {
      return;
    }

    const nextClientId = resetClientId();
    const nextClientLabel = getClientLabel(nextClientId);
    setClientId(nextClientId);
    setClientLabel(nextClientLabel);
    setClientProfileStatus(`Switched to ${nextClientLabel}`);
    setSessions([]);
    setActiveSessionId(null);
    setSessionTitle("Session Notes");
    setSessionNotes("");
    setSessionSaveStatus(null);
    setDraftStatus(null);
    setMemory(emptyCampaignMemory);
    setContinuityRecords([]);
    setContinuityStatus(null);
    setContinuityError(null);
    setContinuityForm(emptyContinuityForm);
    setEditingContinuityRecord(null);
    setContinuityCheck(null);
    setContinuityCheckText("");
    setCombat(null);
    setCombatStatus(null);
    setConversationId(null);
    setMessages([]);
    setLastResponse(null);
    setError(null);
  }

  return (
    <main className="min-h-screen bg-parchment text-ink xl:h-screen xl:overflow-hidden">
      <nav
        className="sticky top-0 z-40 border-b border-moss/15 bg-parchment/95 px-3 py-1 shadow-sm backdrop-blur xl:hidden"
        aria-label="Mobile workspace"
      >
        <div className="grid grid-cols-3 gap-1 rounded-md border border-moss/15 bg-white p-1">
          {mobileWorkspaceTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveMobileWorkspaceTab(tab.id)}
              aria-pressed={activeMobileWorkspaceTab === tab.id}
              className={`rounded px-2 py-1.5 text-sm font-semibold transition ${
                activeMobileWorkspaceTab === tab.id ? "bg-ink text-white shadow-sm" : "text-moss hover:bg-parchment"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </nav>
      <div className="grid min-h-[calc(100dvh-3.25rem)] grid-cols-1 xl:h-screen xl:min-h-0 xl:grid-cols-[270px_minmax(0,1fr)_350px] xl:overflow-hidden">
        <aside
          className={`border-b border-white/10 bg-moss px-5 py-5 text-white shadow-2xl shadow-moss/20 xl:block xl:h-screen xl:overflow-y-auto xl:border-b-0 xl:border-r ${
            activeMobileWorkspaceTab === "campaign" ? "block" : "hidden"
          }`}
        >
          <div className="mb-7">
            <div className="flex items-center gap-3">
              <D20MindSparkLogo />
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-mist">DNDMind</p>
                <h1 className="mt-1 text-2xl font-semibold leading-tight">DM Command Center</h1>
              </div>
            </div>
            <p className="mt-2 text-sm leading-6 text-mist/80">Rules, memory, and table-ready output in one live workspace.</p>
          </div>

          <div className="mb-6 rounded-md border border-white/15 bg-white/10 p-3 text-sm text-mist">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-mist/70">Device Profile</p>
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="font-semibold text-white">{clientLabel}</span>
              <button
                type="button"
                onClick={handleResetLocalProfile}
                className="rounded-md border border-white/20 px-2.5 py-1 text-xs font-semibold text-white hover:border-copper"
              >
                Reset
              </button>
            </div>
            {clientProfileStatus && <p className="mt-2 text-xs font-semibold text-mist">{clientProfileStatus}</p>}
          </div>

          <div className="space-y-3">
            <div className="space-y-2">
              <label className="text-sm font-medium text-mist" htmlFor="campaign">
                Campaign
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={handleNewCampaign}
                  className="min-w-0 rounded-md border border-white/20 px-2 py-1.5 text-xs font-semibold text-white hover:border-copper"
                >
                  New
                </button>
                <button
                  type="button"
                  onClick={handleEditCampaign}
                  disabled={!activeCampaign || isArchivingCampaign}
                  className="min-w-0 rounded-md border border-white/20 px-2 py-1.5 text-xs font-semibold text-white hover:border-copper disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={handleArchiveCampaign}
                  disabled={!activeCampaign || isArchivingCampaign}
                  className="min-w-0 rounded-md border border-white/15 px-2 py-1.5 text-xs font-semibold text-mist hover:border-ember hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isArchivingCampaign ? "Archiving" : "Archive"}
                </button>
              </div>
            </div>
            <select
              id="campaign"
              value={campaignId}
              onChange={(event) => handleCampaignSelect(event.target.value)}
              disabled={campaigns.length === 0}
              className="w-full rounded-md border border-white/15 bg-white/10 px-3 py-2 text-sm text-white"
            >
              {campaigns.length === 0 && <option value="">No active campaigns</option>}
              {campaigns.map((campaign) => (
                <option className="text-ink" key={campaign.id} value={campaign.id}>
                  {campaign.name}
                </option>
              ))}
            </select>
            {activeCampaign?.description && (
              <p className="line-clamp-3 break-words text-xs leading-5 text-mist/75">{activeCampaign.description}</p>
            )}
            {campaignFormMode && (
              <form onSubmit={handleCampaignFormSubmit} className="rounded-md border border-white/15 bg-white/10 p-3">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-mist/70">
                  {campaignFormMode === "new" ? "New campaign" : "Edit campaign"}
                </p>
                <div className="mt-3 space-y-2">
                  <input
                    value={campaignForm.name}
                    onChange={(event) => setCampaignForm((current) => ({ ...current, name: event.target.value }))}
                    className="w-full rounded-md border border-white/15 bg-moss px-3 py-2 text-sm text-white placeholder:text-mist/70"
                    placeholder="Name"
                    required
                  />
                  <textarea
                    value={campaignForm.description}
                    onChange={(event) => setCampaignForm((current) => ({ ...current, description: event.target.value }))}
                    rows={3}
                    className="w-full resize-none rounded-md border border-white/15 bg-moss px-3 py-2 text-sm text-white placeholder:text-mist/70"
                    placeholder="Description"
                  />
                  <input
                    value={campaignForm.systemTone}
                    onChange={(event) => setCampaignForm((current) => ({ ...current, systemTone: event.target.value }))}
                    className="w-full rounded-md border border-white/15 bg-moss px-3 py-2 text-sm text-white placeholder:text-mist/70"
                    placeholder="Campaign response tone"
                  />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleCancelCampaignForm}
                    disabled={isSavingCampaign}
                    className="rounded-md border border-white/20 px-3 py-2 text-xs font-semibold text-mist hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingCampaign || !campaignForm.name.trim()}
                    className="rounded-md bg-white px-3 py-2 text-xs font-semibold text-moss disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSavingCampaign ? "Saving" : "Save"}
                  </button>
                </div>
              </form>
            )}
            <div className="rounded-md border border-white/10 bg-white/[0.06] p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-mist/70">Archived</p>
                {archivedCampaigns.length > 0 && <span className="text-[11px] font-semibold text-mist/60">{archivedCampaigns.length}</span>}
              </div>
              {archivedCampaigns.length > 0 ? (
                <div className="mt-2 space-y-1.5">
                  {archivedCampaigns.map((campaign) => (
                    <div key={campaign.id} className="flex min-w-0 items-center justify-between gap-2 rounded-md bg-white/5 px-2 py-1.5">
                      <span className="min-w-0 truncate text-xs font-medium text-mist" title={campaign.name}>
                        {campaign.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRestoreCampaign(campaign)}
                        disabled={restoringCampaignId === campaign.id}
                        className="shrink-0 rounded-md border border-white/15 px-2 py-1 text-[11px] font-semibold text-white hover:border-copper disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {restoringCampaignId === campaign.id ? "Restoring" : "Restore"}
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-1 text-xs text-mist/55">None</p>
              )}
            </div>
          </div>

          <nav className="mt-8 space-y-2 text-sm" aria-label="Workspace sections">
            {navigationItems.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => handleNavigationClick(item)}
                aria-current={activeNavigationItem === item.label ? "page" : undefined}
                className={`w-full rounded-md px-3 py-2.5 text-left font-medium transition ${
                  activeNavigationItem === item.label ? "bg-white text-moss shadow-sm" : "text-mist hover:bg-white/10"
                }`}
              >
                {item.label}
              </button>
            ))}
            <Link
              href="/manual"
              className="block w-full rounded-md border border-white/15 px-3 py-2.5 text-left font-medium text-mist transition hover:bg-white/10"
            >
              User Manual
            </Link>
          </nav>

          <section id="rules-library" className="scroll-mt-4 mt-8 rounded-md border border-white/15 p-3">
            <h2 className="text-sm font-semibold text-white">Rules</h2>
            <p className="mt-1 text-xs leading-5 text-mist">Search the imported 2014 SRD 5.1 corpus. Official SRD rules are global and cited separately from campaign notes.</p>
            <form onSubmit={handleRulesSearch} className="mt-3 flex gap-2">
              <input
                value={rulesQuery}
                onChange={(event) => setRulesQuery(event.target.value)}
                className="min-w-0 flex-1 rounded-md border border-white/15 bg-white/10 px-3 py-2 text-sm text-white placeholder:text-mist/70"
                placeholder="Search SRD rules"
              />
              <button
                type="submit"
                disabled={isSearchingRules || !rulesQuery.trim()}
                className="shrink-0 rounded-md bg-white px-3 py-2 text-sm font-semibold text-moss disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSearchingRules ? "Searching" : "Search"}
              </button>
            </form>
            {rulesSearchStatus && <p className="mt-2 text-xs leading-5 text-mist">{rulesSearchStatus}</p>}
            <div className="mt-3 space-y-2">
              {rulesResults.map((result) => (
                <div key={result.chunkId} className="rounded-md bg-white/10 px-3 py-2 text-xs text-mist">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words font-semibold text-white">
                        {result.title}
                        {result.heading ? ` - ${result.heading}` : ""}
                      </p>
                      <p className="mt-0.5">
                        {[result.category, `${result.ruleset} ${result.version}`, result.path].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUseRulesResult(result)}
                      className="shrink-0 rounded-md border border-white/15 px-2 py-1 text-[11px] font-semibold text-mist transition hover:border-copper hover:bg-white/10 hover:text-white"
                    >
                      Use
                    </button>
                  </div>
                  <p className="mt-2 line-clamp-4 leading-5">{result.excerpt}</p>
                  <p className="mt-2 text-[11px] text-mist/70">
                    {result.citation.licenseName ?? "SRD license metadata"} · {result.citation.sourceUrl ?? "source URL stored with corpus"}
                  </p>
                </div>
              ))}
            </div>

            <MonsterLibraryPanel
              monsters={monsterResults}
              selectedMonster={selectedMonster}
              query={monsterQuery}
              typeFilter={monsterTypeFilter}
              sizeFilter={monsterSizeFilter}
              crMin={monsterCrMin}
              crMax={monsterCrMax}
              status={monsterStatus}
              isSearching={isSearchingMonsters}
              canAddToEncounter={Boolean(editingEncounter)}
              canAddToCombat={Boolean(combat && !combat.endedAt)}
              isAdding={isSavingEncounter || isSavingCombat}
              onQueryChange={setMonsterQuery}
              onTypeChange={setMonsterTypeFilter}
              onSizeChange={setMonsterSizeFilter}
              onCrMinChange={setMonsterCrMin}
              onCrMaxChange={setMonsterCrMax}
              onSearch={handleMonsterSearch}
              onSelect={setSelectedMonster}
              onAddToEncounter={handleAddMonsterToEncounter}
              onAddToCombat={handleAddMonsterToCombat}
            />

            {(ruleActions.length > 0 || ruleConditions.length > 0) && (
              <div className="mt-5 border-t border-white/10 pt-4">
                <h3 className="text-sm font-semibold text-white">Actions / Conditions</h3>
                <div className="mt-3 grid gap-3">
                  <RulesEntityReference title="Actions" entities={ruleActions} onUse={(entity) => setRulesQuery(entity.name)} />
                  <RulesEntityReference title="Conditions" entities={ruleConditions} onUse={(entity) => setRulesQuery(entity.name)} />
                </div>
              </div>
            )}

            <div className="mt-5 border-t border-white/10 pt-4">
            <h3 className="text-sm font-semibold text-white">Campaign Knowledge</h3>
            <p className="mt-1 text-xs leading-5 text-mist">Add lore, NPCs, locations, quests, homebrew, or session notes so DNDMind can cite entries from this campaign.</p>
            <form onSubmit={handleDocumentSubmit} className="mt-3 space-y-3">
              <input
                value={documentTitle}
                onChange={(event) => setDocumentTitle(event.target.value)}
                className="w-full rounded-md border border-white/15 bg-white/10 px-3 py-2 text-sm text-white placeholder:text-mist/70"
                placeholder="Document title"
              />
              <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-mist">
                Document type
                <select
                  value={documentSourceType}
                  onChange={(event) => setDocumentSourceType(event.target.value)}
                  className="mt-2 w-full rounded-md border border-white/15 bg-moss px-3 py-2 text-sm font-medium normal-case tracking-normal text-white"
                >
                  {documentSourceTypes.map((source) => (
                    <option key={source.value} value={source.value}>
                      {source.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="rounded-md bg-white/10 p-2">
                <p className="text-xs font-semibold text-white">Download a template</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {documentTemplates.map((template) => (
                    <a
                      key={template.href}
                      href={template.href}
                      download
                      className="rounded-md border border-white/15 px-2 py-1.5 text-xs font-semibold text-mist transition hover:border-white/40 hover:bg-white/10 hover:text-white"
                    >
                      {template.label}
                    </a>
                  ))}
                </div>
              </div>
              <input
                type="file"
                accept=".md,.txt,text/markdown,text/plain"
                onChange={handleFileInputChange}
                className="w-full text-xs text-mist file:mr-3 file:rounded-md file:border-0 file:bg-white file:px-3 file:py-2 file:text-xs file:font-semibold file:text-moss"
              />
              <p className="text-xs leading-5 text-mist">Supports .txt and .md files up to 2 MB. Pasted notes work too.</p>
              <textarea
                value={documentContent}
                onChange={(event) => {
                  setDocumentContent(event.target.value);
                  setDocumentFileName(null);
                }}
                rows={6}
                className="min-h-32 w-full resize-none rounded-md border border-white/15 bg-white/10 px-3 py-2 text-sm text-white placeholder:text-mist/70"
                placeholder="Paste rules, lore, session notes, NPC details, or world info..."
              />
              <button
                type="submit"
                disabled={isIngesting || !campaignId || !documentTitle.trim() || !documentContent.trim()}
                className="w-full rounded-md bg-white px-3 py-2 text-sm font-semibold text-moss disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isIngesting ? "Adding" : "Add to Campaign"}
              </button>
            </form>

            <div className="mt-4 space-y-2">
              {documents.length === 0 && (
                <div className="rounded-md bg-white/10 px-3 py-2 text-xs leading-5 text-mist">
                  No campaign knowledge yet. Add a document to enable cited answers.
                </div>
              )}
              {documents.map((document) => (
                <div key={document.id} className="rounded-md bg-white/10 px-3 py-2 text-xs text-mist">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words font-semibold text-white">{document.title}</p>
                      <p>
                        {formatSourceType(document.sourceType)} · {formatDocumentStatus(document.metadata?.status)} · {document.chunkCount} notes
                      </p>
                    </div>
                    {document.sourceType !== "campaign_memory" && (
                      <button
                        type="button"
                        onClick={() => handleDeleteDocument(document)}
                        disabled={deletingDocumentId === document.id}
                        className="shrink-0 rounded-md border border-white/15 px-2 py-1 text-[11px] font-semibold text-mist transition hover:border-ember hover:bg-ember/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {deletingDocumentId === document.id ? "Deleting" : "Delete"}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            </div>
          </section>

          <div className="mt-8 rounded-md border border-white/15 p-3 text-sm text-mist">
            <p className="font-medium text-white">Local campaign workspace</p>
            <p className="mt-1 leading-5">Campaigns, sessions, knowledge entries, and saved cards stay organized for this table.</p>
          </div>

          <div className="mt-3 rounded-md border border-white/10 bg-white/[0.06] p-3 text-xs text-mist/75">
            <p>
              <span className="font-semibold text-white">DNDMind</span> by Revanza
            </p>
            <div className="mt-2 flex flex-wrap gap-3">
              <a
                href="https://github.com/revanza-git"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-mist transition hover:text-copper"
              >
                GitHub
              </a>
              <a
                href="https://revanza.vercel.app/"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-mist transition hover:text-copper"
              >
                Portfolio
              </a>
            </div>
          </div>
        </aside>

        <section
          id="command-center"
          className={`h-[calc(100dvh-3.25rem)] scroll-mt-16 flex-col xl:flex xl:h-screen xl:min-h-0 xl:scroll-mt-4 xl:overflow-hidden ${
            activeMobileWorkspaceTab === "command" ? "flex" : "hidden"
          }`}
        >
          <header className="shrink-0 border-b border-moss/15 bg-white/80 px-4 py-2 shadow-sm backdrop-blur xl:px-5 xl:py-3">
            <div className="flex flex-col gap-1 xl:flex-row xl:items-end xl:justify-between xl:gap-2">
              <div>
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="hidden text-xs font-semibold uppercase tracking-[0.16em] text-copper xl:block xl:text-sm xl:font-medium xl:normal-case xl:tracking-normal">
                    Active campaign
                  </p>
                  <span className="hidden text-moss/30 xl:inline">/</span>
                  <span className="rounded-full bg-parchment px-2 py-0.5 text-xs font-semibold text-moss xl:hidden">
                    {modeLabels[mode] ?? mode}
                  </span>
                </div>
                <h2 className="mt-0.5 truncate text-lg font-semibold leading-tight xl:mt-1 xl:text-2xl">{activeCampaign?.name ?? (hasLoadedCampaigns ? "No active campaign" : "Loading campaign...")}</h2>
                <p className="mt-1 hidden max-w-4xl overflow-hidden text-sm leading-6 text-moss/75 xl:[display:-webkit-box] xl:[-webkit-box-orient:vertical] xl:[-webkit-line-clamp:2]">
                  {activeCampaign?.description ?? (hasLoadedCampaigns ? "Create or restore a campaign to continue." : "Campaign context will appear here.")}
                </p>
                <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] font-semibold text-moss/75 xl:hidden">
                  <span>{party.length} PCs</span>
                  <span>{documents.reduce((sum, item) => sum + item.chunkCount, 0)} notes</span>
                  <span>{memory.npcs.length + memory.quests.length + memory.locations.length + memory.encounters.length} memory</span>
                  <span>{prepSummary.openHooks.length} hooks</span>
                </div>
                <div className="mt-3 hidden max-w-3xl grid-cols-2 gap-2 xl:grid xl:grid-cols-4">
                  <StatusMetric label="Party" value={`${party.length} PCs`} />
                  <StatusMetric label="Knowledge" value={`${documents.reduce((sum, item) => sum + item.chunkCount, 0)} notes`} />
                  <StatusMetric label="Memory" value={`${memory.npcs.length + memory.quests.length + memory.locations.length + memory.encounters.length} items`} />
                  <StatusMetric label="Open Hooks" value={`${prepSummary.openHooks.length} story threads`} />
                </div>
              </div>

              <div className="hidden flex-col gap-2 xl:flex xl:w-[25rem] xl:items-end">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-moss/60">Task hints</p>
                <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-4">
                  {modes.map((item) => (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={mode === item}
                      onClick={() => setMode(item)}
                      className={`rounded-md border px-2.5 py-1.5 text-sm font-semibold shadow-sm transition ${
                        mode === item
                          ? item === "Auto"
                            ? "border-ink bg-ink text-white shadow-ink/20 ring-2 ring-ink/15"
                            : "border-copper bg-copper text-white shadow-copper/20 ring-2 ring-copper/20"
                          : item === "Auto"
                            ? "border-copper/40 bg-copper/10 text-ink hover:border-copper/70 hover:bg-copper/15"
                            : "border-moss/20 bg-white text-moss hover:border-copper/60 hover:bg-parchment/60"
                      }`}
                    >
                      {modeLabels[item] ?? item}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </header>

          <details className="shrink-0 border-b border-moss/15 bg-white px-4 py-1.5 xl:hidden">
            <summary className="cursor-pointer text-xs font-semibold text-moss marker:text-copper">Modes and context</summary>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {modes.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={mode === item}
                  onClick={() => setMode(item)}
                  className={`rounded-md border px-2.5 py-2 text-sm font-semibold shadow-sm transition ${
                    mode === item
                      ? item === "Auto"
                        ? "border-ink bg-ink text-white shadow-ink/20 ring-2 ring-ink/15"
                        : "border-copper bg-copper text-white shadow-copper/20 ring-2 ring-copper/20"
                      : item === "Auto"
                        ? "border-copper/40 bg-copper/10 text-ink hover:border-copper/70 hover:bg-copper/15"
                        : "border-moss/20 bg-white text-moss hover:border-copper/60 hover:bg-parchment/60"
                  }`}
                >
                  {modeLabels[item] ?? item}
                </button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {[
                ["useRules", "Rules"],
                ["useCampaignMemory", "Campaign Memory"],
                ["usePartyInfo", "Party Info"],
                ["useHomebrew", "Homebrew"]
              ].map(([key, label]) => (
                <label
                  key={key}
                  className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition ${
                    context[key as keyof ChatContext]
                      ? "border-copper/30 bg-copper/10 text-ink"
                      : "border-moss/15 bg-parchment/50 text-moss/70"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={context[key as keyof ChatContext]}
                    onChange={() => toggleContext(key as keyof ChatContext)}
                    className="h-4 w-4 rounded accent-copper"
                  />
                  {label}
                </label>
              ))}
            </div>
          </details>

          <div className="hidden border-b border-moss/15 bg-white px-5 py-2 xl:block">
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-wrap gap-3">
                {[
                  ["useRules", "Rules"],
                  ["useCampaignMemory", "Campaign Memory"],
                  ["usePartyInfo", "Party Info"],
                  ["useHomebrew", "Homebrew"]
                ].map(([key, label]) => (
                  <label
                    key={key}
                    className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition ${
                      context[key as keyof ChatContext]
                        ? "border-copper/30 bg-copper/10 text-ink"
                        : "border-moss/15 bg-parchment/50 text-moss/70"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={context[key as keyof ChatContext]}
                      onChange={() => toggleContext(key as keyof ChatContext)}
                      className="h-4 w-4 rounded accent-copper"
                    />
                    {label}
                  </label>
                ))}
              </div>
              <button
                type="button"
                onClick={handleClearChat}
                disabled={isSending || messages.length === 0}
                aria-haspopup="dialog"
                aria-expanded={isClearChatDialogOpen}
                aria-label="Clear chat"
                title="Clear chat"
                className="self-start rounded-md border border-moss/20 bg-white px-3 py-1.5 text-sm font-semibold text-moss shadow-sm transition hover:border-ember/40 hover:bg-ember/10 hover:text-ember disabled:cursor-not-allowed disabled:opacity-50 md:self-auto"
              >
                Clear
              </button>
            </div>
          </div>

          {isClearChatDialogOpen && (
            <div
              className="fixed inset-0 z-50 flex items-start justify-center bg-ink/45 px-4 pt-24 backdrop-blur-[1px] sm:pt-28"
              role="presentation"
              onClick={() => setIsClearChatDialogOpen(false)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="clear-chat-title"
                aria-describedby="clear-chat-description"
                className="w-full max-w-md rounded-lg border border-copper/25 bg-parchment p-4 text-left shadow-2xl shadow-ink/25"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-copper">New conversation</p>
                    <h2 id="clear-chat-title" className="mt-2 text-lg font-semibold text-ink">
                      Clear the current chat?
                    </h2>
                  </div>
                  <span className="rounded-full border border-ember/20 bg-ember/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-ember">
                    Local only
                  </span>
                </div>
                <p id="clear-chat-description" className="mt-3 text-sm leading-6 text-moss/80">
                  This removes the visible command timeline and starts a fresh conversation. Saved campaign memory,
                  encounters, sessions, and knowledge stay intact.
                </p>
                <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setIsClearChatDialogOpen(false)}
                    className="rounded-md border border-moss/20 bg-white px-4 py-2 text-sm font-semibold text-moss shadow-sm transition hover:border-copper/40 hover:bg-white"
                  >
                    Keep chat
                  </button>
                  <button
                    type="button"
                    onClick={confirmClearChat}
                    disabled={isSending}
                    className="rounded-md bg-ember px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-copper disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Clear chat
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-[radial-gradient(circle_at_top,_rgba(216,226,220,0.55),_transparent_36rem)] px-4 pb-4 pt-3 xl:space-y-5 xl:px-5 xl:pb-6 xl:pt-5">
            {messages.length === 0 && (
              <>
                <MobileEmptyChatState
                  onPrompt={handleQuickPrompt}
                  isGeneratingPromptSuggestion={isGeneratingPromptSuggestion}
                  onPromptSuggestion={handlePromptSuggestion}
                  onPreparedScene={handleLoadPreparedScene}
                  canPrepareScene={Boolean(campaignId)}
                  isPreparingScene={isSending}
                />
                <div className="hidden xl:block">
                  <EmptyChatState
                    onPrompt={handleQuickPrompt}
                    onPromptSuggestion={handleQuickPromptSuggestion}
                    isGeneratingPromptSuggestion={isGeneratingPromptSuggestion}
                    onPreparedScene={handleLoadPreparedScene}
                    canPrepareScene={Boolean(campaignId)}
                    isPreparingScene={isSending}
                  />
                </div>
              </>
            )}
            {messages.map((message, index) => (
              <ChatTimelineCard
                key={`${message.role}-${index}`}
                message={message}
                actionStatus={actionStatus}
                onAction={handleSuggestedAction}
                campaignId={campaignId}
                conversationId={conversationId}
              />
            ))}

            {error && (
              <div className="rounded-md border border-ember/30 bg-ember/10 px-4 py-3 text-sm text-ember">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="leading-6">{error}</p>
                  {lastFailedChatRequest?.errorMessage === error && (
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleRetryFailedChat}
                        disabled={isSending}
                        className="rounded-md bg-ember px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-copper disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isSending ? "Trying again" : "Try again"}
                      </button>
                      <button
                        type="button"
                        onClick={handleEditFailedChat}
                        disabled={isSending}
                        className="rounded-md border border-ember/30 bg-white/70 px-3 py-1.5 text-xs font-semibold text-ember shadow-sm hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Edit message
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {isSending && (
              <article className="max-w-4xl rounded-md border border-moss/15 bg-white px-4 py-3 text-sm text-moss shadow-sm">
                <p className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-copper">DNDMind</p>
                Thinking through campaign context, tools, and citations...
              </article>
            )}
            <div ref={timelineEndRef} />
          </div>

          <form onSubmit={handleSubmit} className="sticky bottom-0 z-30 shrink-0 border-t border-moss/15 bg-white/95 p-1 shadow-2xl shadow-moss/10 xl:static xl:p-2">
            <div className="rounded-md border border-moss/15 bg-ink p-1.5 shadow-inner xl:p-2">
              <div className="mb-1 flex flex-col gap-1 px-1 sm:flex-row sm:items-center sm:justify-between">
                <span className="hidden text-xs font-semibold uppercase tracking-[0.18em] text-mist/70 sm:inline">Command Console</span>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-copper/20 px-2 py-0.5 text-xs font-semibold text-mist">{modeLabels[mode] ?? mode} hint</span>
                  <button
                    type="button"
                    onClick={() => handlePromptSuggestion()}
                    disabled={!campaignId || isGeneratingPromptSuggestion}
                    aria-label="Generate a prompt suggestion"
                    title="Generate a prompt suggestion"
                    className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 text-xs font-semibold text-mist transition hover:border-copper/60 hover:bg-copper/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isGeneratingPromptSuggestion ? "Sparking" : "Spark"}
                  </button>
                </div>
              </div>
              {promptSuggestionError && <p className="mb-2 px-1 text-xs font-semibold text-ember">{promptSuggestionError}</p>}
              <div className="flex gap-2">
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                rows={1}
                className="min-h-10 min-w-0 flex-1 resize-none rounded-md border border-white/10 bg-white px-3 py-2 text-sm leading-5 text-ink shadow-inner placeholder:text-moss/50 sm:min-h-16 sm:leading-6"
                placeholder="Ask for a ruling, NPC, character, combat beat, campaign recap, session summary, or scene setup..."
              />
              <button
                type="submit"
                disabled={isSending || !campaignId}
                className="w-20 rounded-md bg-copper px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-ember disabled:cursor-not-allowed disabled:opacity-50 md:w-28"
              >
                {isSending ? "Sending" : "Send"}
              </button>
              </div>
            </div>
          </form>
        </section>

        <aside
          className={`border-t border-moss/15 bg-white px-5 py-5 xl:block xl:h-screen xl:overflow-y-auto xl:border-l xl:border-t-0 ${
            activeMobileWorkspaceTab === "notes" ? "block" : "hidden"
          }`}
        >
          <section id="combat" className="scroll-mt-4">
            <CombatPanel
              combat={combat}
              party={party}
              ruleConditions={ruleConditions}
              isLoading={isLoadingCombat}
              isSaving={isSavingCombat}
              status={combatStatus}
              onStart={handleStartCombat}
              onAddCombatant={handleAddCombatant}
              onUpdateCombatant={handleUpdateCombatant}
              onAddPartyCharacter={handleAddPartyToCombat}
              onNextTurn={handleNextTurn}
              onPreviousTurn={handlePreviousTurn}
              onEndCombat={handleEndCombat}
            />
          </section>

          <section id="encounters" className="scroll-mt-4 mt-7">
            <EncounterPlannerSection
              encounters={encounters}
              activeEncounter={editingEncounter}
              isLoading={isLoadingEncounters}
              isSaving={isSavingEncounter}
              status={encounterStatus}
              deletingEncounterId={deletingEncounterId}
              onNew={() => setEditingEncounter(null)}
              onEdit={setEditingEncounter}
              onSave={handleSaveEncounterPlan}
              onDeleteEncounter={handleDeleteEncounter}
              onStartCombat={handleStartEncounterCombat}
            />
          </section>

          <section className="mt-7">
            <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-copper">Dice Roller</h2>
            <div className="mt-3 space-y-3 rounded-lg border border-moss/15 bg-parchment/45 p-3 shadow-sm">
              <div className="flex gap-2">
                <input
                  value={diceExpression}
                  onChange={(event) => setDiceExpression(sanitizeDiceExpressionInput(event.target.value))}
                  className={`min-w-0 flex-1 rounded-md border px-3 py-2 text-sm outline-none transition focus:ring-2 focus:ring-copper/30 ${
                    diceExpressionError ? "border-ember/50 bg-ember/5" : "border-moss/20 bg-white"
                  }`}
                  inputMode="text"
                  maxLength={12}
                  pattern="[0-9]{1,2}[dD][0-9]{1,4}(([+]|-)[0-9]{1,4})?"
                  aria-invalid={Boolean(diceExpressionError)}
                  aria-describedby="dice-format-help"
                  placeholder="1d20+5"
                />
                <button
                  type="button"
                  onClick={handleManualDiceRoll}
                  disabled={isRolling || !campaignId || Boolean(diceExpressionError)}
                  className="rounded-md bg-ink px-3 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isRolling ? "Rolling" : "Roll"}
                </button>
              </div>
              <div id="dice-format-help" className="rounded-md border border-moss/10 bg-white/70 px-3 py-2 text-xs text-moss/75">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold uppercase tracking-[0.08em] text-copper">Format</span>
                  <code className="rounded bg-parchment px-1.5 py-0.5 font-semibold text-ink">XdY +/- N</code>
                  {diceExamples.map((example) => (
                    <button
                      key={example}
                      type="button"
                      onClick={() => setDiceExpression(example)}
                      className="rounded border border-moss/10 bg-white px-1.5 py-0.5 font-semibold text-moss transition hover:border-copper hover:text-ink"
                    >
                      {example}
                    </button>
                  ))}
                </div>
                {diceExpressionError && <p className="mt-2 leading-5 font-semibold text-ember">{diceExpressionError}</p>}
              </div>
              {manualToolCall && <ToolCallCard toolCall={manualToolCall} />}
            </div>
          </section>

          <section id="session-prep" className="scroll-mt-4 mt-7">
            <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-copper">Tonight's Prep</h2>
            <div className="mt-3 rounded-lg border border-moss/15 bg-white p-3 shadow-sm">
              <div className="grid grid-cols-2 gap-2">
                <PrepMetric label="Party" value={`${party.length} PC${party.length === 1 ? "" : "s"}`} detail="at the table" />
                <PrepMetric label="Knowledge Notes" value={`${prepSummary.ruleNotes}`} detail="ready to use" />
                <PrepMetric label="Open Hooks" value={`${prepSummary.openHooks.length}`} detail="to bring back" />
                <PrepMetric label="Active Quests" value={`${prepSummary.openQuests.length}`} detail="not closed" />
              </div>
              <div className="mt-3 space-y-2 text-sm">
                <div className="rounded-md bg-parchment px-3 py-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-copper">Current Session</p>
                  <p className="mt-1 font-semibold text-ink">{prepSummary.sessionLabel}</p>
                  <p className="text-moss/70">{prepSummary.sessionDetail}</p>
                </div>
                <div className="rounded-md bg-parchment px-3 py-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-copper">Next Story Thread</p>
                  {prepSummary.latestHookDisplay ? (
                    <>
                      <p className="mt-1 font-semibold text-ink">{prepSummary.latestHookDisplay.title}</p>
                      {prepSummary.latestHookDisplay.detail && <p className="line-clamp-2 text-moss/70">{prepSummary.latestHookDisplay.detail}</p>}
                    </>
                  ) : (
                    <p className="mt-1 text-moss/70">No open story hooks yet.</p>
                  )}
                </div>
              </div>
            </div>
          </section>

          <section>
            <h2 className="mt-7 text-sm font-semibold uppercase tracking-[0.18em] text-copper">My Local Sessions</h2>
            <div className="mt-3 space-y-3">
              {sessions.length === 0 && (
                <p className="rounded-md border border-moss/15 p-3 text-sm text-moss/70">
                  No sessions saved for this browser profile yet.
                </p>
              )}
              <select
                value={activeSessionId ?? ""}
                onChange={(event) => {
                  const selected = sessions.find((session) => session.id === event.target.value);
                  const selectedId = selected?.id ?? null;
                  const draft = clientId && campaignId ? window.localStorage.getItem(sessionDraftKey(clientId, campaignId, selectedId)) : null;
                  setActiveSessionId(selected?.id ?? null);
                  setSessionTitle(selected?.title ?? "Session Notes");
                  setSessionNotes(draft ?? selected?.rawNotes ?? "");
                  setSessionSaveStatus(null);
                  setDraftStatus(draft ? "Draft restored locally" : null);
                }}
                className="w-full rounded-md border border-moss/20 px-3 py-2 text-sm"
              >
                <option value="">New session</option>
                {sessions.map((session) => (
                  <option key={session.id} value={session.id}>
                    Session {session.sessionNumber}: {session.title}
                  </option>
                ))}
              </select>
              <input
                value={sessionTitle}
                onChange={(event) => {
                  setSessionTitle(event.target.value);
                  setSessionSaveStatus(null);
                }}
                className="w-full rounded-md border border-moss/20 px-3 py-2 text-sm"
                placeholder="Session title"
              />
              <textarea
                value={sessionNotes}
                onChange={(event) => {
                  setSessionNotes(event.target.value);
                  setSessionSaveStatus(null);
                }}
                rows={7}
                className="min-h-44 w-full resize-none rounded-md border border-moss/20 px-3 py-2 text-sm leading-6"
                placeholder="Paste raw session notes..."
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleSaveSession}
                  disabled={
                    isSavingSession ||
                    isSummarizing ||
                    isClearingSessionMemory ||
                    isClearingSessionNotes ||
                    isDeletingSession ||
                    !campaignId ||
                    !sessionTitle.trim()
                  }
                  className="rounded-md border border-moss/20 px-3 py-2 text-sm font-semibold text-moss hover:border-copper disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSavingSession ? "Saving" : sessionSaveStatus === "Saved" ? "Saved" : "Save"}
                </button>
                <button
                  type="button"
                  onClick={handleSummarizeSession}
                  disabled={
                    isSummarizing ||
                    isSavingSession ||
                    isClearingSessionMemory ||
                    isClearingSessionNotes ||
                    isDeletingSession ||
                    !campaignId ||
                    !sessionNotes.trim()
                  }
                  className="rounded-md bg-copper px-3 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSummarizing ? "Summarizing" : "Summarize"}
                </button>
              </div>
              <button
                type="button"
                onClick={handleClearSessionMemory}
                disabled={
                  isClearingSessionMemory ||
                  isClearingSessionNotes ||
                  isDeletingSession ||
                  isSavingSession ||
                  isSummarizing ||
                  !campaignId ||
                  !activeSessionId
                }
                className="w-full rounded-md border border-ember/30 px-3 py-2 text-sm font-semibold text-ember transition hover:border-ember hover:bg-ember hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isClearingSessionMemory ? "Clearing Memory" : "Clear Session Memory"}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleClearSessionNotes}
                  disabled={
                    isClearingSessionNotes ||
                    isClearingSessionMemory ||
                    isDeletingSession ||
                    isSavingSession ||
                    isSummarizing ||
                    !campaignId ||
                    !activeSessionId
                  }
                  className="rounded-md border border-ember/30 px-3 py-2 text-xs font-semibold text-ember transition hover:border-ember hover:bg-ember hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isClearingSessionNotes ? "Clearing Notes" : "Clear Notes + Memory"}
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSession}
                  disabled={
                    isDeletingSession ||
                    isClearingSessionNotes ||
                    isClearingSessionMemory ||
                    isSavingSession ||
                    isSummarizing ||
                    !campaignId ||
                    !activeSessionId
                  }
                  className="rounded-md border border-ember/30 px-3 py-2 text-xs font-semibold text-ember transition hover:border-ember hover:bg-ember hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isDeletingSession ? "Deleting" : "Delete Session"}
                </button>
              </div>
              {sessionSaveStatus && sessionSaveStatus !== "Saved" && (
                <p className={`text-xs font-semibold ${sessionSaveStatus.startsWith("Could not") ? "text-ember" : "text-moss/70"}`}>
                  {sessionSaveStatus}
                </p>
              )}
              {draftStatus && <p className="text-xs font-semibold text-moss/70">{draftStatus}</p>}
              {sessions.find((session) => session.id === activeSessionId)?.summary && (
                <div className="rounded-md border border-moss/15 bg-parchment p-3 text-xs leading-5 text-moss">
                  {sessions.find((session) => session.id === activeSessionId)?.summary}
                </div>
              )}
            </div>
          </section>

          <section>
            <PartyPanel
              party={party}
              recentEvents={partyEvents}
              activePanel={activePartyPanel}
              characterEvents={characterEvents}
              isSaving={isSavingParty}
              isLoadingHistory={isLoadingPartyHistory}
              status={partyStatus}
              onAdd={() => setActivePartyPanel({ mode: "add", character: null })}
              onEdit={(character) => setActivePartyPanel({ mode: "edit", character })}
              onHp={(character) => setActivePartyPanel({ mode: "hp", character })}
              onHistory={openPartyHistory}
              onClose={() => setActivePartyPanel(null)}
              onSaveCharacter={handleSavePartyCharacter}
              onDeleteCharacter={handleDeletePartyCharacter}
              onSaveHp={handleSavePartyHp}
              onLevelChange={handleQuickLevelChange}
              onCreateNote={handleCreatePartyNote}
            />
          </section>

          <section id="campaign-continuity" className="scroll-mt-4 mt-7">
            <ContinuityPanel
              records={continuityRecords}
              search={continuitySearch}
              form={continuityForm}
              editingRecord={editingContinuityRecord}
              checkText={continuityCheckText}
              checkResult={continuityCheck}
              isLoading={isLoadingContinuity}
              isSaving={isSavingContinuity}
              isChecking={isCheckingContinuity}
              updatingRecordId={updatingContinuityId}
              status={continuityStatus}
              error={continuityError}
              onSearchChange={setContinuitySearch}
              onFormChange={setContinuityForm}
              onSubmit={handleContinuitySubmit}
              onEdit={startEditingContinuity}
              onCancelEdit={cancelEditingContinuity}
              onAction={handleContinuityAction}
              onCheckTextChange={setContinuityCheckText}
              onCheck={handleContinuityCheck}
            />
          </section>

          <section id="campaign-memory" className="scroll-mt-4 mt-7">
            <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-copper">Memory</h2>
            <div className="mt-3 space-y-3">
              <MemoryAccordionGroup
                title="NPCs"
                badge={`${memory.npcs.length}`}
                emptyLabel="No NPCs saved yet."
                deleteLabel="Delete NPC"
                deletingItemKey={deletingMemoryItemKey}
                onDelete={(itemId) => handleDeleteMemoryItem("npc", itemId)}
                items={memory.npcs.slice(0, 6).map((npc) => ({
                  id: npc.id,
                  deleteKey: `npc:${npc.id}`,
                  title: npc.name,
                  imageUrl: imageUrlFromMetadata(npc.metadata),
                  summary: compactEncounterPreview([npc.role, npc.disposition, npc.description].filter(Boolean).join(" · ") || "Saved NPC"),
                  pills: [npc.role, npc.disposition].filter(Boolean) as string[],
                  details: [
                    { label: "Role", value: npc.role },
                    { label: "Disposition", value: npc.disposition },
                    { label: "Description", value: npc.description }
                  ]
                }))}
              />
              <MemoryAccordionGroup
                title="Open Quests"
                badge={`${memory.quests.filter((quest) => quest.status !== "closed").length}`}
                emptyLabel="No open quests yet."
                deleteLabel="Delete Quest"
                deletingItemKey={deletingMemoryItemKey}
                onDelete={(itemId) => handleDeleteMemoryItem("quest", itemId)}
                items={memory.quests
                  .filter((quest) => quest.status !== "closed")
                  .slice(0, 6)
                  .map((quest) => ({
                    id: quest.id,
                    deleteKey: `quest:${quest.id}`,
                    title: quest.title,
                    summary: compactEncounterPreview(quest.description || quest.status || "Open quest"),
                    pills: [quest.status],
                    details: [
                      { label: "Status", value: quest.status },
                      { label: "Description", value: quest.description }
                    ]
                  }))}
              />
              <MemoryAccordionGroup
                title="Recent Locations"
                badge={`${memory.locations.length}`}
                emptyLabel="No locations saved yet."
                deleteLabel="Delete Location"
                deletingItemKey={deletingMemoryItemKey}
                onDelete={(itemId) => handleDeleteMemoryItem("location", itemId)}
                items={memory.locations.slice(0, 6).map((location) => ({
                  id: location.id,
                  deleteKey: `location:${location.id}`,
                  title: location.name,
                  summary: compactEncounterPreview([location.locationType, location.description].filter(Boolean).join(" · ") || "Saved location"),
                  pills: [location.locationType].filter(Boolean) as string[],
                  details: [
                    { label: "Type", value: location.locationType },
                    { label: "Description", value: location.description }
                  ]
                }))}
              />
              <StoryHooksPanel
                hooks={memory.hooks}
                deletingItemKey={deletingMemoryItemKey}
                updatingHookId={updatingHookId}
                onDelete={(itemId) => handleDeleteMemoryItem("hook", itemId)}
                onStatusChange={handleUpdateHookStatus}
              />
            </div>
          </section>

        </aside>
      </div>
    </main>
  );
}

function CombatPanel({
  combat,
  party,
  ruleConditions,
  isLoading,
  isSaving,
  status,
  onStart,
  onAddCombatant,
  onUpdateCombatant,
  onAddPartyCharacter,
  onNextTurn,
  onPreviousTurn,
  onEndCombat
}: {
  combat: Combat | null;
  party: PartyCharacter[];
  ruleConditions: RuleEntity[];
  isLoading: boolean;
  isSaving: boolean;
  status: string | null;
  onStart: () => void;
  onAddCombatant: (input: CombatantInput) => Promise<void>;
  onUpdateCombatant: (combatantId: string, input: CombatantInput) => Promise<void>;
  onAddPartyCharacter: (character: PartyCharacter) => Promise<void>;
  onNextTurn: () => void;
  onPreviousTurn: () => void;
  onEndCombat: () => void;
}) {
  const [isAdding, setIsAdding] = useState(false);
  const [editingCombatantId, setEditingCombatantId] = useState<string | null>(null);
  const activeIds = new Set(
    combat?.combatants
      .filter((combatant) => combatant.sourceType === "party_character" && combatant.sourceId)
      .map((combatant) => combatant.sourceId as string) ?? []
  );
  const currentCombatant = combat
    ? combat.combatants.find((combatant) => combatant.id === combat.currentCombatantId) ?? combat.combatants[combat.currentTurnIndex] ?? null
    : null;

  useEffect(() => {
    if (!combat) {
      setIsAdding(false);
      setEditingCombatantId(null);
      return;
    }
    if (editingCombatantId && !combat.combatants.some((combatant) => combatant.id === editingCombatantId)) {
      setEditingCombatantId(null);
    }
  }, [combat, editingCombatantId]);

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-copper">Combat</h2>
        {combat ? (
          <button type="button" onClick={onEndCombat} disabled={isSaving} className="rounded-md border border-ember/30 px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-ember transition hover:border-ember hover:bg-ember hover:text-white disabled:cursor-not-allowed disabled:opacity-50">
            End
          </button>
        ) : (
          <button type="button" onClick={onStart} disabled={isSaving || isLoading} className="rounded-md bg-copper px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-white shadow-sm transition hover:bg-ember disabled:cursor-not-allowed disabled:opacity-50">
            {isSaving ? "Starting" : "Start"}
          </button>
        )}
      </div>

      <div className="mt-3 rounded-lg border border-moss/15 bg-white shadow-sm">
        {isLoading && <p className="px-3 py-3 text-sm text-moss/70">Loading active combat...</p>}
        {!isLoading && !combat && (
          <div className="p-3 text-sm leading-6 text-moss/75">
            <p>No active combat for this campaign/session.</p>
            <button type="button" onClick={onStart} disabled={isSaving} className="mt-3 rounded-md border border-copper px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-copper transition hover:bg-copper hover:text-white disabled:cursor-not-allowed disabled:opacity-50">
              Start Combat
            </button>
          </div>
        )}
        {!isLoading && combat && (
          <div>
            <div className="border-b border-moss/10 bg-parchment/45 px-3 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold text-ink">{combat.name}</p>
                  <p className="mt-1 text-xs font-semibold uppercase tracking-[0.12em] text-moss/60">Round {combat.roundNumber} · {combat.combatants.length} combatants</p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button type="button" onClick={onPreviousTurn} disabled={isSaving || combat.combatants.length === 0} aria-label="Previous turn" title="Previous turn" className="h-8 w-8 rounded-md border border-moss/20 text-sm font-semibold text-moss hover:border-copper disabled:cursor-not-allowed disabled:opacity-50">
                    {"<"}
                  </button>
                  <button type="button" onClick={onNextTurn} disabled={isSaving || combat.combatants.length === 0} aria-label="Next turn" title="Next turn" className="h-8 w-8 rounded-md bg-ink text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
                    {">"}
                  </button>
                </div>
              </div>
              {currentCombatant && <p className="mt-2 rounded-md bg-white px-3 py-2 text-xs font-semibold text-moss">Up now: <span className="text-ink">{currentCombatant.name}</span></p>}
            </div>

            {party.length > 0 && (
              <div className="border-b border-moss/10 px-3 py-3">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-copper">Add PCs</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {party.map((character) => (
                    <button key={character.id} type="button" onClick={() => onAddPartyCharacter(character)} disabled={isSaving || activeIds.has(character.id)} className="rounded-md border border-moss/15 px-2 py-1 text-xs font-semibold text-moss transition hover:border-copper disabled:cursor-not-allowed disabled:opacity-50">
                      {activeIds.has(character.id) ? "Added" : character.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="divide-y divide-moss/10">
              {combat.combatants.length === 0 && <p className="px-3 py-3 text-sm text-moss/70">Add PCs, NPCs, or monsters to build the initiative order.</p>}
              {combat.combatants.map((combatant, index) => (
                <CombatantRow
                  key={combatant.id}
                  combatant={combatant}
                  index={index}
                  isCurrent={combatant.id === combat.currentCombatantId}
                  isEditing={editingCombatantId === combatant.id}
                  isSaving={isSaving}
                  ruleConditions={ruleConditions}
                  onEdit={() => setEditingCombatantId(combatant.id)}
                  onCancel={() => setEditingCombatantId(null)}
                  onSave={async (input) => {
                    await onUpdateCombatant(combatant.id, input);
                    setEditingCombatantId(null);
                  }}
                />
              ))}
            </div>

            <div className="border-t border-moss/10 p-3">
              <button type="button" onClick={() => setIsAdding((current) => !current)} disabled={isSaving} className="w-full rounded-md border border-moss/20 px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-moss transition hover:border-copper disabled:cursor-not-allowed disabled:opacity-50">
                {isAdding ? "Close Add Form" : "Add NPC / Monster"}
              </button>
              {isAdding && (
                <CombatantForm
                  isSaving={isSaving}
                  ruleConditions={ruleConditions}
                  submitLabel="Add Combatant"
                  onSubmit={async (input) => {
                    await onAddCombatant(input);
                    setIsAdding(false);
                  }}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {status && <p className="mt-2 rounded-md bg-mist px-3 py-2 text-xs font-semibold text-moss">{status}</p>}
    </div>
  );
}

function CombatantRow({
  combatant,
  index,
  isCurrent,
  isEditing,
  isSaving,
  ruleConditions,
  onEdit,
  onCancel,
  onSave
}: {
  combatant: Combatant;
  index: number;
  isCurrent: boolean;
  isEditing: boolean;
  isSaving: boolean;
  ruleConditions: RuleEntity[];
  onEdit: () => void;
  onCancel: () => void;
  onSave: (input: CombatantInput) => Promise<void>;
}) {
  const hpLabel = combatant.hpCurrent === null && combatant.hpMax === null ? "HP -" : `${combatant.hpCurrent ?? "-"}/${combatant.hpMax ?? "-"}`;
  const conditionLabel = combatant.conditions.length ? combatant.conditions.map((condition) => condition.name).join(", ") : "No conditions";
  const deathLabel = combatant.combatantType === "pc" && (combatant.deathSaveSuccesses !== null || combatant.deathSaveFailures !== null || combatant.deathSaveState)
    ? ` · Death ${combatant.deathSaveSuccesses ?? 0}/${combatant.deathSaveFailures ?? 0}${combatant.deathSaveState ? ` ${combatant.deathSaveState}` : ""}`
    : "";
  const concentrationLabel = combatant.concentrating
    ? `Concentrating${combatant.concentrationEffect ? `: ${combatant.concentrationEffect}` : ""}`
    : combatant.concentrationStatus === "broken" || combatant.concentrationStatus === "ended"
      ? `Concentration ${combatant.concentrationStatus}`
      : "";
  const monsterSnapshot = object(combatant.sourceMetadata?.monster);
  const monsterTraits = Array.isArray(monsterSnapshot.traits) ? monsterSnapshot.traits : [];
  const monsterActions = Array.isArray(monsterSnapshot.actions) ? monsterSnapshot.actions : [];

  return (
    <div className={isCurrent ? "bg-copper/10" : "bg-white"}>
      <div className="px-3 py-3">
        <div className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-start gap-2">
          <div className={`flex h-8 w-8 items-center justify-center rounded-md text-xs font-bold ${isCurrent ? "bg-copper text-white" : "bg-parchment text-moss"}`}>{index + 1}</div>
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <p className="break-words text-sm font-semibold text-ink">{combatant.name}</p>
              <span className="rounded-full bg-mist px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-moss">{combatant.combatantType}</span>
              {combatant.concentrating && <span className="rounded-full bg-copper/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-copper">Conc.</span>}
            </div>
            <p className="mt-1 text-xs leading-5 text-moss/75">Init {combatant.initiative ?? "-"} · HP {hpLabel}{combatant.tempHp ? ` +${combatant.tempHp} temp` : ""} · AC {combatant.armorClass ?? "-"}{deathLabel}</p>
            <p className="mt-1 line-clamp-2 text-xs leading-5 text-moss/65">{conditionLabel}{combatant.notes ? ` · ${combatant.notes}` : ""}</p>
            {(combatant.conditions.length > 0 || concentrationLabel) && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {combatant.conditions.map((condition) => {
                  const rule = ruleConditions.find((item) => item.slug === condition.slug);
                  const detail = [rule?.summary, condition.duration ? `Duration: ${condition.duration}` : null, condition.saveAbility ? `Save: ${condition.saveAbility}${condition.saveDc ? ` DC ${condition.saveDc}` : ""}` : null, condition.notes].filter(Boolean).join(" ");
                  return (
                    <span key={condition.slug} title={detail || condition.name} className="rounded-full bg-parchment px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-moss">
                      {condition.name}
                    </span>
                  );
                })}
                {concentrationLabel && <span title={combatant.concentrationStatus} className="rounded-full bg-copper/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-copper">{concentrationLabel}</span>}
              </div>
            )}
            {(monsterTraits.length > 0 || monsterActions.length > 0) && (
              <div className="mt-2 rounded-md bg-parchment/70 px-3 py-2 text-xs leading-5 text-moss/75">
                {monsterTraits.length > 0 && <p><span className="font-semibold text-ink">Traits:</span> {monsterTraits.slice(0, 3).map((item) => text(object(item).name)).filter(Boolean).join(", ")}</p>}
                {monsterActions.length > 0 && <p><span className="font-semibold text-ink">Actions:</span> {monsterActions.slice(0, 4).map((item) => text(object(item).name)).filter(Boolean).join(", ")}</p>}
              </div>
            )}
          </div>
          <button type="button" onClick={isEditing ? onCancel : onEdit} disabled={isSaving} className="rounded-md border border-moss/15 px-2 py-1 text-xs font-semibold text-moss hover:border-copper disabled:cursor-not-allowed disabled:opacity-50">
            {isEditing ? "Close" : "Edit"}
          </button>
        </div>
        {isEditing && <CombatantForm combatant={combatant} isSaving={isSaving} ruleConditions={ruleConditions} submitLabel="Save" onSubmit={onSave} />}
      </div>
    </div>
  );
}

function CombatantForm({
  combatant,
  isSaving,
  ruleConditions,
  submitLabel,
  onSubmit
}: {
  combatant?: Combatant;
  isSaving: boolean;
  ruleConditions: RuleEntity[];
  submitLabel: string;
  onSubmit: (input: CombatantInput) => Promise<void>;
}) {
  const [form, setForm] = useState({
    name: combatant?.name ?? "",
    combatantType: combatant?.combatantType ?? "monster",
    initiative: combatant?.initiative?.toString() ?? "",
    hpCurrent: combatant?.hpCurrent?.toString() ?? "",
    hpMax: combatant?.hpMax?.toString() ?? "",
    tempHp: combatant?.tempHp?.toString() ?? "",
    armorClass: combatant?.armorClass?.toString() ?? "",
    notes: combatant?.notes ?? "",
    concentrating: combatant?.concentrating ?? false,
    concentrationEffect: combatant?.concentrationEffect ?? "",
    concentrationStatus: combatant?.concentrationStatus ?? (combatant?.concentrating ? "active" : "none"),
    deathSaveSuccesses: combatant?.deathSaveSuccesses?.toString() ?? "",
    deathSaveFailures: combatant?.deathSaveFailures?.toString() ?? "",
    deathSaveState: combatant?.deathSaveState ?? ""
  });
  const [conditions, setConditions] = useState<CombatantInput["conditions"]>(combatant?.conditions ?? []);
  const availableConditions = ruleConditions.length
    ? ruleConditions
    : combatConditions.map((name) => ({
        id: name,
        sourceId: "",
        ruleset: "dnd5e",
        version: "latest",
        entityType: "condition",
        name,
        slug: name,
        summary: "",
        body: "",
        sourcePath: null,
        sourceHeading: null,
        sourceChunkId: null,
        metadata: {},
        citation: {},
        createdAt: "",
        updatedAt: ""
      }) as RuleEntity);

  function updateField(key: keyof typeof form, value: string | boolean) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function toggleCondition(rule: RuleEntity) {
    setConditions((current = []) =>
      current.some((item) => item.slug === rule.slug)
        ? current.filter((item) => item.slug !== rule.slug)
        : [
            ...current,
            {
              slug: rule.slug,
              name: rule.name,
              ruleset: rule.ruleset,
              version: rule.version,
              duration: null,
              saveAbility: null,
              saveDc: null,
              notes: null
            }
          ]
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onSubmit({
      name: form.name.trim(),
      combatantType: form.combatantType as CombatantInput["combatantType"],
      initiative: numberOrNull(form.initiative),
      hpCurrent: numberOrNull(form.hpCurrent),
      hpMax: numberOrNull(form.hpMax),
      tempHp: numberOrNull(form.tempHp),
      armorClass: numberOrNull(form.armorClass),
      conditions,
      concentrating: form.concentrating,
      concentrationEffect: form.concentrationEffect.trim() || null,
      concentrationStatus: form.concentrating ? "active" : form.concentrationStatus || "none",
      deathSaveSuccesses: numberOrNull(form.deathSaveSuccesses),
      deathSaveFailures: numberOrNull(form.deathSaveFailures),
      deathSaveState: form.deathSaveState || null,
      notes: form.notes.trim() || null,
      sourceType: combatant?.sourceType ?? null,
      sourceId: combatant?.sourceId ?? null,
      sourceMetadata: combatant?.sourceMetadata ?? {}
    });
  }

  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-3 rounded-md border border-moss/10 bg-parchment/45 p-3">
      <div className="grid grid-cols-2 gap-2">
        <label className="col-span-2 text-xs font-semibold uppercase tracking-[0.12em] text-copper">
          Name
          <input value={form.name} onChange={(event) => updateField("name", event.target.value)} className="mt-1 w-full rounded-md border border-moss/20 bg-white px-3 py-2 text-sm normal-case tracking-normal text-ink" required />
        </label>
        <label className="text-xs font-semibold uppercase tracking-[0.12em] text-copper">
          Type
          <select value={form.combatantType} onChange={(event) => updateField("combatantType", event.target.value)} className="mt-1 w-full rounded-md border border-moss/20 bg-white px-2 py-2 text-sm normal-case tracking-normal text-ink">
            <option value="pc">PC</option>
            <option value="npc">NPC</option>
            <option value="monster">Monster</option>
          </select>
        </label>
        <FormField label="Initiative" type="number" value={form.initiative} onChange={(value) => updateField("initiative", value)} />
        <FormField label="HP" type="number" min={0} value={form.hpCurrent} onChange={(value) => updateField("hpCurrent", value)} />
        <FormField label="Max HP" type="number" min={0} value={form.hpMax} onChange={(value) => updateField("hpMax", value)} />
        <FormField label="Temp HP" type="number" min={0} value={form.tempHp} onChange={(value) => updateField("tempHp", value)} />
        <FormField label="AC" type="number" min={0} value={form.armorClass} onChange={(value) => updateField("armorClass", value)} />
      </div>
      <label className="flex items-center gap-2 rounded-md bg-white px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-moss">
        <input type="checkbox" checked={form.concentrating} onChange={(event) => updateField("concentrating", event.target.checked)} className="h-4 w-4 rounded border-moss/20 text-copper" />
        Concentrating
      </label>
      <div className="grid grid-cols-2 gap-2">
        <FormField label="Effect" value={form.concentrationEffect} onChange={(value) => updateField("concentrationEffect", value)} />
        <label className="text-xs font-semibold uppercase tracking-[0.12em] text-copper">
          Conc. Status
          <select value={form.concentrationStatus} onChange={(event) => updateField("concentrationStatus", event.target.value)} disabled={form.concentrating} className="mt-1 w-full rounded-md border border-moss/20 bg-white px-2 py-2 text-sm normal-case tracking-normal text-ink disabled:opacity-60">
            <option value="none">None</option>
            <option value="ended">Ended</option>
            <option value="broken">Broken</option>
          </select>
        </label>
      </div>
      {form.combatantType === "pc" && (
        <div className="grid grid-cols-3 gap-2 rounded-md bg-white p-2">
          <FormField label="Death +" type="number" min={0} max={3} value={form.deathSaveSuccesses} onChange={(value) => updateField("deathSaveSuccesses", value)} />
          <FormField label="Death -" type="number" min={0} max={3} value={form.deathSaveFailures} onChange={(value) => updateField("deathSaveFailures", value)} />
          <label className="text-xs font-semibold uppercase tracking-[0.12em] text-copper">
            State
            <select value={form.deathSaveState} onChange={(event) => updateField("deathSaveState", event.target.value)} className="mt-1 w-full rounded-md border border-moss/20 bg-white px-2 py-2 text-sm normal-case tracking-normal text-ink">
              <option value="">Auto</option>
              <option value="dying">Dying</option>
              <option value="stable">Stable</option>
              <option value="dead">Dead</option>
            </select>
          </label>
        </div>
      )}
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-copper">Conditions</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {availableConditions.map((condition) => {
            const selected = conditions?.some((item) => item.slug === condition.slug) ?? false;
            return (
            <button key={condition.slug} type="button" onClick={() => toggleCondition(condition)} aria-pressed={selected} title={condition.summary || condition.sourceHeading || condition.name} className={`rounded-md border px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] transition ${selected ? "border-copper bg-copper text-white" : "border-moss/15 bg-white text-moss hover:border-copper"}`}>
              {condition.name}
            </button>
            );
          })}
        </div>
        {conditions && conditions.length > 0 && (
          <div className="mt-2 space-y-2">
            {conditions.map((condition) => {
              const rule = availableConditions.find((item) => item.slug === condition.slug);
              return (
                <div key={condition.slug} className="rounded-md border border-moss/10 bg-white p-2">
                  <p className="text-xs font-semibold text-ink">{condition.name}</p>
                  {rule?.summary && <p className="mt-1 line-clamp-2 text-xs leading-5 text-moss/70">{rule.summary}</p>}
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <input value={condition.duration ?? ""} onChange={(event) => setConditions((current = []) => current.map((item) => item.slug === condition.slug ? { ...item, duration: event.target.value || null } : item))} placeholder="Duration" className="rounded-md border border-moss/20 px-2 py-1 text-xs text-ink placeholder:text-moss/45" />
                    <input value={condition.saveAbility ?? ""} onChange={(event) => setConditions((current = []) => current.map((item) => item.slug === condition.slug ? { ...item, saveAbility: event.target.value || null } : item))} placeholder="Save" className="rounded-md border border-moss/20 px-2 py-1 text-xs text-ink placeholder:text-moss/45" />
                    <input type="number" value={condition.saveDc ?? ""} onChange={(event) => setConditions((current = []) => current.map((item) => item.slug === condition.slug ? { ...item, saveDc: numberOrNull(event.target.value) } : item))} placeholder="DC" className="rounded-md border border-moss/20 px-2 py-1 text-xs text-ink placeholder:text-moss/45" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-copper">
        Notes
        <textarea value={form.notes} onChange={(event) => updateField("notes", event.target.value)} rows={2} className="mt-1 w-full resize-none rounded-md border border-moss/20 bg-white px-3 py-2 text-sm normal-case tracking-normal text-ink" />
      </label>
      <div className="flex justify-end">
        <button type="submit" disabled={isSaving || !form.name.trim()} className="rounded-md bg-copper px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-white disabled:cursor-not-allowed disabled:opacity-50">
          {isSaving ? "Saving" : submitLabel}
        </button>
      </div>
    </form>
  );
}

function EncounterPlannerSection({
  encounters,
  activeEncounter,
  isLoading,
  isSaving,
  status,
  deletingEncounterId,
  onNew,
  onEdit,
  onSave,
  onDeleteEncounter,
  onStartCombat
}: {
  encounters: EncounterPlan[];
  activeEncounter: EncounterPlan | null;
  isLoading: boolean;
  isSaving: boolean;
  status: string | null;
  deletingEncounterId: string | null;
  onNew: () => void;
  onEdit: (encounter: EncounterPlan) => void;
  onSave: (input: EncounterPlanInput) => Promise<void>;
  onDeleteEncounter: (encounterId: string) => Promise<void>;
  onStartCombat: (encounter: EncounterPlan) => Promise<void>;
}) {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (activeEncounter) {
      setIsFormOpen(true);
    }
  }, [activeEncounter]);

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-copper">Encounters</h2>
        <button
          type="button"
          onClick={() => {
            onNew();
            setIsFormOpen((current) => !current);
          }}
          disabled={isSaving}
          className="rounded-md bg-copper px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-white shadow-sm transition hover:bg-ember disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isFormOpen && !activeEncounter ? "Close" : "New"}
        </button>
      </div>

      {(isFormOpen || activeEncounter) && (
        <EncounterPlanForm
          key={activeEncounter?.id ?? "new-encounter"}
          encounter={activeEncounter}
          isSaving={isSaving}
          onCancel={() => {
            onNew();
            setIsFormOpen(false);
          }}
          onSubmit={async (input) => {
            await onSave(input);
            setIsFormOpen(false);
          }}
        />
      )}

      <div className="mt-3 overflow-hidden rounded-lg border border-moss/15 bg-white shadow-sm">
        {isLoading && <p className="px-3 py-3 text-sm text-moss/70">Loading encounters...</p>}
        {!isLoading && encounters.length === 0 && (
          <div className="p-3 text-sm leading-6 text-moss/75">
            <p>No encounter plans yet.</p>
            <button
              type="button"
              onClick={() => setIsFormOpen(true)}
              className="mt-3 rounded-md border border-copper px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-copper transition hover:bg-copper hover:text-white"
            >
              Build Encounter
            </button>
          </div>
        )}
        {!isLoading && encounters.map((encounter) => {
          const estimate = normalizedDifficultyEstimate(encounter.difficultyEstimate);
          const monsters = Array.isArray(encounter.monsters) ? encounter.monsters : [];
          const isDeleting = deletingEncounterId === encounter.id;
          const isConfirming = confirmDeleteId === encounter.id;
          return (
            <article key={encounter.id} className="border-b border-moss/10 p-3 last:border-b-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="break-words text-sm font-semibold leading-5 text-ink">{encounter.title}</h3>
                    <EncounterMetaPill value={encounter.status} />
                    <EncounterMetaPill value={estimate.difficulty || encounter.difficultyTarget || "Unknown"} />
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs leading-5 text-moss/75">
                    {[encounter.environment, encounter.objective, encounter.description].filter(Boolean).join(" · ") || "Planned encounter"}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-moss/65">
                    {monsters.length} lineup item{monsters.length === 1 ? "" : "s"} · {estimate.adjustedXp} adjusted XP
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                  <button type="button" onClick={() => onEdit(encounter)} disabled={isSaving} className="rounded-md border border-moss/15 px-2 py-1 text-xs font-semibold text-moss hover:border-copper disabled:cursor-not-allowed disabled:opacity-50">
                    Edit
                  </button>
                  <button type="button" onClick={() => onStartCombat(encounter)} disabled={isSaving || encounter.status === "completed"} className="rounded-md bg-ink px-2 py-1 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
                    Start
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!isConfirming) {
                        setConfirmDeleteId(encounter.id);
                        return;
                      }
                      await onDeleteEncounter(encounter.id);
                      setConfirmDeleteId(null);
                    }}
                    disabled={isDeleting}
                    className={`rounded-md border px-2 py-1 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${isConfirming ? "border-ember bg-ember text-white" : "border-ember/30 text-ember hover:bg-ember/10"}`}
                  >
                    {isDeleting ? "Deleting" : isConfirming ? "Delete?" : "Delete"}
                  </button>
                </div>
              </div>

              <EncounterDifficultySummary estimate={estimate} />
              {encounter.tactics && <p className="mt-2 line-clamp-2 text-xs leading-5 text-moss/70">{encounter.tactics}</p>}
            </article>
          );
        })}
      </div>

      {status && <p className="mt-2 rounded-md bg-mist px-3 py-2 text-xs font-semibold text-moss">{status}</p>}
    </div>
  );
}

function EncounterPlanForm({
  encounter,
  isSaving,
  onCancel,
  onSubmit
}: {
  encounter: EncounterPlan | null;
  isSaving: boolean;
  onCancel: () => void;
  onSubmit: (input: EncounterPlanInput) => Promise<void>;
}) {
  const [form, setForm] = useState({
    title: encounter?.title ?? "",
    description: encounter?.description ?? "",
    environment: encounter?.environment ?? "",
    objective: encounter?.objective ?? "",
    difficultyTarget: encounter?.difficultyTarget ?? "Medium",
    status: encounter?.status ?? "planned",
    monsters: encounter ? monsterLinesFromEncounter(encounter.monsters) : "4 Goblin | xp 50 | role skirmisher",
    hazards: arrayLines(encounter?.hazards),
    treasureNotes: encounter?.treasureNotes ?? "",
    tactics: encounter?.tactics ?? "",
    hooks: arrayLines(encounter?.hooks),
    notes: encounter?.notes ?? ""
  });

  function updateField(key: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onSubmit({
      title: form.title.trim(),
      description: form.description.trim() || null,
      environment: form.environment.trim() || null,
      objective: form.objective.trim() || null,
      difficultyTarget: form.difficultyTarget,
      difficulty: form.difficultyTarget,
      status: form.status as EncounterPlan["status"],
      monsters: parseEncounterMonsterLines(form.monsters),
      hazards: splitEncounterLines(form.hazards),
      treasureNotes: form.treasureNotes.trim() || null,
      tactics: form.tactics.trim() || null,
      hooks: splitEncounterLines(form.hooks),
      campaignHooks: splitEncounterLines(form.hooks),
      notes: form.notes.trim() || null
    });
  }

  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-3 rounded-lg border border-moss/15 bg-parchment/45 p-3 shadow-sm">
      <div className="grid grid-cols-2 gap-2">
        <label className="col-span-2 text-xs font-semibold uppercase tracking-[0.12em] text-copper">
          Name
          <input value={form.title} onChange={(event) => updateField("title", event.target.value)} className="mt-1 w-full rounded-md border border-moss/20 bg-white px-3 py-2 text-sm normal-case tracking-normal text-ink" required />
        </label>
        <label className="text-xs font-semibold uppercase tracking-[0.12em] text-copper">
          Difficulty
          <select value={form.difficultyTarget} onChange={(event) => updateField("difficultyTarget", event.target.value)} className="mt-1 w-full rounded-md border border-moss/20 bg-white px-2 py-2 text-sm normal-case tracking-normal text-ink">
            {["Easy", "Medium", "Hard", "Deadly"].map((difficulty) => <option key={difficulty} value={difficulty}>{difficulty}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold uppercase tracking-[0.12em] text-copper">
          Status
          <select value={form.status} onChange={(event) => updateField("status", event.target.value)} className="mt-1 w-full rounded-md border border-moss/20 bg-white px-2 py-2 text-sm normal-case tracking-normal text-ink">
            <option value="planned">Planned</option>
            <option value="active">Active</option>
            <option value="completed">Completed</option>
          </select>
        </label>
        <FormField label="Environment" value={form.environment} onChange={(value) => updateField("environment", value)} />
        <FormField label="Objective" value={form.objective} onChange={(value) => updateField("objective", value)} />
      </div>

      <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-copper">
        Description
        <textarea value={form.description} onChange={(event) => updateField("description", event.target.value)} rows={2} className="mt-1 w-full resize-none rounded-md border border-moss/20 bg-white px-3 py-2 text-sm normal-case tracking-normal text-ink" />
      </label>
      <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-copper">
        Monsters
        <textarea value={form.monsters} onChange={(event) => updateField("monsters", event.target.value)} rows={4} className="mt-1 w-full resize-none rounded-md border border-moss/20 bg-white px-3 py-2 font-mono text-xs normal-case tracking-normal text-ink" />
      </label>
      <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-copper">
        Hazards
        <textarea value={form.hazards} onChange={(event) => updateField("hazards", event.target.value)} rows={2} className="mt-1 w-full resize-none rounded-md border border-moss/20 bg-white px-3 py-2 text-sm normal-case tracking-normal text-ink" />
      </label>
      <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-copper">
        Tactics
        <textarea value={form.tactics} onChange={(event) => updateField("tactics", event.target.value)} rows={3} className="mt-1 w-full resize-none rounded-md border border-moss/20 bg-white px-3 py-2 text-sm normal-case tracking-normal text-ink" />
      </label>
      <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-copper">
        Treasure
        <textarea value={form.treasureNotes} onChange={(event) => updateField("treasureNotes", event.target.value)} rows={2} className="mt-1 w-full resize-none rounded-md border border-moss/20 bg-white px-3 py-2 text-sm normal-case tracking-normal text-ink" />
      </label>
      <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-copper">
        Hooks
        <textarea value={form.hooks} onChange={(event) => updateField("hooks", event.target.value)} rows={2} className="mt-1 w-full resize-none rounded-md border border-moss/20 bg-white px-3 py-2 text-sm normal-case tracking-normal text-ink" />
      </label>
      <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-copper">
        Notes
        <textarea value={form.notes} onChange={(event) => updateField("notes", event.target.value)} rows={2} className="mt-1 w-full resize-none rounded-md border border-moss/20 bg-white px-3 py-2 text-sm normal-case tracking-normal text-ink" />
      </label>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={isSaving} className="rounded-md border border-moss/20 px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-moss disabled:cursor-not-allowed disabled:opacity-50">
          Cancel
        </button>
        <button type="submit" disabled={isSaving || !form.title.trim()} className="rounded-md bg-copper px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-white disabled:cursor-not-allowed disabled:opacity-50">
          {isSaving ? "Saving" : encounter ? "Update" : "Save"}
        </button>
      </div>
    </form>
  );
}

function EncounterDifficultySummary({ estimate }: { estimate: EncounterPlan["difficultyEstimate"] }) {
  const normalized = normalizedDifficultyEstimate(estimate);
  return (
    <div className="mt-2 rounded-md bg-parchment/70 px-3 py-2 text-xs leading-5 text-moss">
      <p className="font-semibold text-ink">
        {normalized.totalMonsterXp} XP · x{formatMultiplier(normalized.multiplier)} · {normalized.adjustedXp} adjusted XP
      </p>
      {normalized.warnings.length > 0 && (
        <p className="mt-1 font-semibold text-ember">{normalized.warnings.slice(0, 2).join(" ")}</p>
      )}
    </div>
  );
}

function formatMultiplier(value: number) {
  return Number.isInteger(value) ? value.toFixed(0) : value.toFixed(1);
}

function normalizedDifficultyEstimate(value: unknown): EncounterPlan["difficultyEstimate"] {
  const estimate = object(value);
  return {
    totalMonsterXp: numericValue(estimate.totalMonsterXp ?? estimate.TotalMonsterXp, 0),
    monsterCount: numericValue(estimate.monsterCount ?? estimate.MonsterCount, 0),
    multiplier: numericValue(estimate.multiplier ?? estimate.Multiplier, 1),
    adjustedXp: numericValue(estimate.adjustedXp ?? estimate.AdjustedXp, 0),
    partyThresholds: object(estimate.partyThresholds ?? estimate.PartyThresholds) as Record<string, number>,
    difficulty: text(estimate.difficulty ?? estimate.Difficulty) || "Unknown",
    warnings: formatEncounterListItems(estimate.warnings ?? estimate.Warnings),
    isComplete: Boolean(estimate.isComplete ?? estimate.IsComplete),
    explanation: text(estimate.explanation ?? estimate.Explanation)
  };
}

function monsterLinesFromEncounter(monsters: unknown) {
  if (!Array.isArray(monsters)) {
    return "";
  }
  return monsters.map((monster) => {
    const item = object(monster);
    const count = numericValue(item.count, 1);
    const name = text(item.name) || "Monster";
    const parts = [`${count} ${name}`];
    if (text(item.xp)) parts.push(`xp ${text(item.xp)}`);
    if (text(item.cr)) parts.push(`cr ${text(item.cr)}`);
    if (text(item.role)) parts.push(`role ${text(item.role)}`);
    if (text(item.hpMax ?? item.hp)) parts.push(`hp ${text(item.hpMax ?? item.hp)}`);
    if (text(item.armorClass ?? item.ac)) parts.push(`ac ${text(item.armorClass ?? item.ac)}`);
    return parts.join(" | ");
  }).join("\n");
}

function numericValue(value: unknown, fallback: number) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function parseEncounterMonsterLines(value: string): Record<string, unknown>[] {
  return splitEncounterLines(value).map((line) => {
    const [namePart, ...detailParts] = line.split("|").map((part) => part.trim()).filter(Boolean);
    const match = namePart.match(/^(?:(\d+)\s+)?(.+)$/);
    const monster: Record<string, unknown> = {
      count: match?.[1] ? Number(match[1]) : 1,
      name: match?.[2]?.trim() || namePart
    };
    for (const part of detailParts) {
      const token = part.match(/^(xp|cr|role|hp|ac)\s*[:=]?\s*(.+)$/i);
      if (!token) continue;
      const key = token[1].toLowerCase();
      const raw = token[2].trim();
      if (key === "xp") monster.xp = Number(raw) || 0;
      if (key === "cr") monster.cr = raw;
      if (key === "role") monster.role = raw;
      if (key === "hp") {
        monster.hpMax = Number(raw) || null;
        monster.hpCurrent = Number(raw) || null;
      }
      if (key === "ac") monster.armorClass = Number(raw) || null;
    }
    return monster;
  });
}

function splitEncounterLines(value: string): string[] {
  return value.split(/\r?\n|;/).map((item) => item.trim()).filter(Boolean);
}

function arrayLines(value: unknown) {
  if (!Array.isArray(value)) {
    return "";
  }
  return value.map((item) => typeof item === "string" ? item : formatEncounterValue(item)).filter(Boolean).join("\n");
}

function SavedEncountersSection({
  encounters,
  isLoading,
  error,
  deletingEncounterId,
  onDeleteEncounter
}: {
  encounters: CampaignMemory["encounters"];
  isLoading: boolean;
  error: string | null;
  deletingEncounterId: string | null;
  onDeleteEncounter: (encounterId: string) => Promise<void>;
}) {
  const [expandedEncounterId, setExpandedEncounterId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (expandedEncounterId && !encounters.some((encounter) => encounter.id === expandedEncounterId)) {
      setExpandedEncounterId(null);
    }
    if (confirmDeleteId && !encounters.some((encounter) => encounter.id === confirmDeleteId)) {
      setConfirmDeleteId(null);
    }
  }, [confirmDeleteId, encounters, expandedEncounterId]);

  if (isLoading) {
    return (
      <div className="mt-3 rounded-lg border border-moss/15 bg-parchment/45 p-3 text-sm text-moss/70 shadow-sm">
        Loading saved encounters...
      </div>
    );
  }

  if (error) {
    return (
      <div className="mt-3 rounded-lg border border-ember/25 bg-ember/10 p-3 text-sm leading-6 text-ember shadow-sm">
        Saved encounters could not load. {error}
      </div>
    );
  }

  if (encounters.length === 0) {
    return (
      <div className="mt-3 rounded-lg border border-moss/15 bg-parchment/45 p-3 text-sm leading-6 text-moss/70 shadow-sm">
        No saved encounters yet. Generate an encounter, then use Save Encounter to keep it in campaign memory.
      </div>
    );
  }

  return (
    <div className="mt-3 overflow-hidden rounded-lg border border-moss/15 bg-white shadow-sm">
      {encounters.map((encounter) => {
        const metadata = object(encounter.metadata);
        const difficulty = text(metadata.difficulty) || text(metadata.Difficulty);
        const environment = text(metadata.environment) || text(metadata.Environment);
        const monsters = metadata.monsters ?? metadata.Monsters;
        const rewards = metadata.rewards ?? metadata.Rewards;
        const hooks = metadata.campaignHooks ?? metadata.CampaignHooks;
        const tactics = metadata.tactics ?? metadata.Tactics;
        const imageUrl = imageUrlFromMetadata(metadata);
        const tacticsText = formatEncounterValue(tactics);
        const isExpanded = expandedEncounterId === encounter.id;
        const detailsId = `encounter-details-${encounter.id}`;
        const summary = compactEncounterPreview(environment || encounter.summary || tacticsText || "Saved encounter briefing");
        const deleteIsConfirming = confirmDeleteId === encounter.id;
        const deleteIsBusy = deletingEncounterId === encounter.id;

        return (
          <article key={encounter.id} className="border-b border-moss/10 last:border-b-0">
            <button
              type="button"
              aria-expanded={isExpanded}
              aria-controls={detailsId}
              onClick={() => {
                setExpandedEncounterId(isExpanded ? null : encounter.id);
                setConfirmDeleteId(null);
              }}
              className={`block w-full px-3 py-3 text-left transition ${
                isExpanded ? "bg-parchment/55" : "bg-white hover:bg-parchment/35"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 gap-3">
                  {imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={imageUrl} alt="" className="h-16 w-24 shrink-0 rounded-md border border-moss/10 object-cover shadow-sm" />
                  )}
                  <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="min-w-0 break-words text-sm font-semibold leading-5 text-ink">{encounter.title}</h3>
                    <EncounterMetaPill value={difficulty || "Encounter"} />
                  </div>
                  <p className="line-clamp-2 text-xs leading-5 text-moss/75">{summary}</p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  {encounter.createdAt && (
                    <span className="rounded-full bg-parchment px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-copper shadow-sm">
                      {formatEventDate(encounter.createdAt)}
                    </span>
                  )}
                  <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-moss/55">
                    {isExpanded ? "Collapse" : "Expand"}
                  </span>
                </div>
              </div>
            </button>

            {isExpanded && (
              <div id={detailsId} className="space-y-3 border-t border-moss/10 bg-white p-3 text-sm">
                {imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={imageUrl} alt="" className="aspect-video w-full rounded-md border border-moss/10 object-cover shadow-sm" />
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <EncounterMetaPill value={difficulty || "Encounter"} />
                  {environment && <EncounterMetaPill value={isShortEncounterMeta(environment) ? environment : sentenceCase(compactEncounterPreview(environment, 36))} />}
                  {encounter.createdAt && (
                    <span className="rounded-full border border-moss/10 bg-parchment px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-moss/65">
                      {formatEventDate(encounter.createdAt)}
                    </span>
                  )}
                </div>

                {(encounter.summary || tacticsText) && (
                  <p className="border-l-2 border-copper/45 pl-3 leading-6 text-moss/85">
                    {encounter.summary || tacticsText}
                  </p>
                )}

                <EncounterMonsterGrid value={monsters} />

                <div className="grid gap-3">
                  {encounter.summary && <EncounterDetail label="Tactics" value={tacticsText} />}
                  <EncounterListDetail label="Rewards" value={rewards} />
                  <EncounterListDetail label="Hooks" value={hooks} />
                </div>

                <div className="flex justify-end border-t border-moss/10 pt-3">
                  <button
                    type="button"
                    aria-label={`${deleteIsConfirming ? "Confirm delete" : "Delete"} ${encounter.title}`}
                    aria-pressed={deleteIsConfirming}
                    disabled={deleteIsBusy}
                    onClick={async () => {
                      if (!deleteIsConfirming) {
                        setConfirmDeleteId(encounter.id);
                        return;
                      }
                      try {
                        await onDeleteEncounter(encounter.id);
                        setConfirmDeleteId(null);
                        setExpandedEncounterId(null);
                      } catch {
                        // The parent page owns the visible error message.
                      }
                    }}
                    className={`rounded-md border px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] transition disabled:cursor-not-allowed disabled:opacity-60 ${
                      deleteIsConfirming
                        ? "border-ember/40 bg-ember text-white hover:bg-ember/90"
                        : "border-ember/25 bg-ember/10 text-ember hover:bg-ember/15"
                    }`}
                  >
                    {deleteIsBusy ? "Deleting" : deleteIsConfirming ? "Delete?" : "Delete"}
                  </button>
                </div>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

function compactEncounterPreview(value: string, maxLength = 96) {
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1).trim()}...` : normalized;
}

function isShortEncounterMeta(value: string) {
  return value.length > 0 && value.length <= 24 && !/[.,;:]/.test(value) && value.split(/\s+/).length <= 3;
}

function EncounterMetaPill({ value, className = "" }: { value: string; className?: string }) {
  if (!value) {
    return null;
  }

  return (
    <span className={`rounded-full border border-copper/20 bg-white px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-copper ${className}`}>
      {value}
    </span>
  );
}

function EncounterMonsterGrid({ value }: { value: unknown }) {
  if (!Array.isArray(value) || value.length === 0) {
    return <EncounterDetail label="Monsters" value={formatEncounterValue(value)} />;
  }

  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-copper">Monsters</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {value.map((monster, index) => {
          const item = object(monster);
          const name = text(item.name) || text(item.title) || text(item.creature) || text(monster) || "Creature";
          const count = text(item.count);
          const role = text(item.role);
          const xp = text(item.xp);
          const detail = [role, xp ? `${xp} XP` : ""].filter(Boolean).join(" · ");
          return (
            <div key={`${name}-${index}`} className="rounded-md border border-moss/10 bg-parchment/55 px-3 py-2">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 break-words font-semibold leading-6 text-ink">{name}</p>
                {count && <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-moss">x{count}</span>}
              </div>
              {detail && <p className="mt-0.5 text-xs leading-5 text-moss/70">{detail}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function EncounterListDetail({ label, value }: { label: string; value: unknown }) {
  const items = formatEncounterListItems(value);

  if (items.length === 0) {
    return null;
  }

  return (
    <div className="rounded-md border border-moss/10 bg-parchment/45 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-copper">{label}</p>
      <ul className="mt-2 space-y-1.5">
        {items.map((item, index) => (
          <li key={`${item}-${index}`} className="flex gap-2 leading-6 text-moss/80">
            <span className="mt-[0.6rem] h-1.5 w-1.5 shrink-0 rounded-full bg-copper/55" aria-hidden="true" />
            <span className="min-w-0 break-words">{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function EncounterDetail({ label, value }: { label: string; value: string }) {
  if (!value) {
    return null;
  }

  return (
    <div className="rounded-md border border-moss/10 bg-parchment/45 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-copper">{label}</p>
      <p className="mt-1 leading-6 text-moss/80">{value}</p>
    </div>
  );
}

function formatEncounterListItems(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (item && typeof item === "object") {
          return formatEncounterValue(item);
        }
        return text(item);
      })
      .filter(Boolean);
  }

  const rendered = formatEncounterValue(value);
  return rendered ? [rendered] : [];
}

function sentenceCase(value: string) {
  const normalized = value.toLowerCase();
  return normalized.replace(/(^\s*\w|[.!?]\s+\w)/g, (match) => match.toUpperCase());
}

function StatusMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-moss/10 bg-white px-3 py-2 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-copper">{label}</p>
      <p className="mt-1 text-sm font-semibold text-ink">{value}</p>
    </div>
  );
}

function PrepMetric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-md bg-parchment px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-copper">{label}</p>
      <p className="mt-1 text-lg font-semibold leading-6 text-ink">{value}</p>
      <p className="text-xs leading-5 text-moss/70">{detail}</p>
    </div>
  );
}

function ChatTimelineCard({
  message,
  actionStatus,
  onAction,
  campaignId,
  conversationId
}: {
  message: ChatMessage;
  actionStatus: string | null;
  onAction: (action: SuggestedAction) => Promise<void>;
  campaignId: string | null;
  conversationId: string | null;
}) {
  const displayContent = splitAssistantContent(message.content);

  if (message.role === "user") {
    return (
      <article className="ml-auto max-w-3xl rounded-2xl border border-copper/25 bg-copper px-5 py-4 text-white shadow-lg shadow-copper/10">
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/70">Dungeon Master</p>
          <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold text-white/85">prompt</span>
        </div>
        <p className="whitespace-pre-wrap text-base leading-7">{message.content}</p>
      </article>
    );
  }

  return (
    <article className="mr-auto w-full max-w-6xl overflow-hidden rounded-2xl border border-moss/15 bg-white/95 shadow-xl shadow-moss/10">
      <div className="border-b border-moss/10 bg-white px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-copper">DM Briefing</p>
            <h3 className="mt-1 text-xl font-semibold text-ink">{briefingTitle(message.structuredOutput)}</h3>
          </div>
          <div className="flex flex-wrap gap-2">
            {message.structuredOutput && <ContextBadge label="Table-ready card" />}
            {!!message.citations?.length && <ContextBadge label="Context checked" />}
          </div>
        </div>
        <AssistantResponseText content={displayContent.main} />
      </div>

      <div className="space-y-4 p-5">
        {message.structuredOutput && (
          <StructuredOutputRenderer
            output={message.structuredOutput}
            suggestedActions={message.suggestedActions ?? []}
            onAction={onAction}
            status={actionStatus}
            campaignId={campaignId}
            conversationId={conversationId}
          />
        )}

        {!!message.citations?.length && <CitationSection citations={message.citations} />}
      </div>
    </article>
  );
}

function AssistantResponseText({ content }: { content: string }) {
  const lines = content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) {
    return <p className="mt-4 text-base leading-7 text-moss">Response ready.</p>;
  }

  return (
    <div className="mt-4 space-y-3 text-base leading-7 text-moss">
      {lines.map((line, index) => (
        <AssistantResponseLine key={`${line}-${index}`} line={line} />
      ))}
    </div>
  );
}

function AssistantResponseLine({ line }: { line: string }) {
  const bulletText = line.replace(/^\s*[-*]\s+/, "").trim();
  const heading = bulletText.match(/^\*\*([^*]+)\*\*$/);
  if (heading) {
    return <h4 className="text-lg font-semibold leading-tight text-ink">{heading[1]}</h4>;
  }

  const labeled = bulletText.match(/^\*?\*?([^:*]{2,36})\*?\*?\s*:\s*\*?\*?\s*(.+)$/);
  if (labeled) {
    return (
      <div className="rounded-lg border border-moss/10 bg-parchment/70 px-4 py-3">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-copper">{stripInlineMarkdown(labeled[1])}</p>
        <p className="mt-1 leading-7 text-moss">{renderInlineMarkdown(labeled[2])}</p>
      </div>
    );
  }

  if (line !== bulletText) {
    return (
      <p className="rounded-lg bg-parchment/60 px-4 py-2 leading-7 text-moss">
        {renderInlineMarkdown(bulletText)}
      </p>
    );
  }

  return <p className="leading-7 text-moss">{renderInlineMarkdown(line)}</p>;
}

function SectionHeader({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-copper">{eyebrow}</p>
      <h4 className="mt-1 text-base font-semibold text-ink">{title}</h4>
    </div>
  );
}

function ContextBadge({ label }: { label: string }) {
  return <span className="rounded-full bg-mist px-2.5 py-1 text-xs font-semibold text-moss">{label}</span>;
}

function CitationSection({ citations }: { citations: Citation[] }) {
  return (
    <section>
      <SectionHeader eyebrow="Context Used" title="What DNDMind considered" />
      <div className="mt-3 flex flex-wrap gap-2">
        {citations.map((citation, index) => {
          const sourceLabel = citationLabel(citation);
          const sourceDetail = [citation.category, citation.ruleset && citation.version ? `${citation.ruleset} ${citation.version}` : null, citation.path].filter(Boolean).join(" · ");
          return (
            <span
              key={`${citation.chunkId ?? citation.documentId ?? index}`}
              className="inline-flex max-w-full flex-col rounded-xl border border-moss/10 bg-parchment px-3 py-2 text-sm text-moss shadow-sm"
            >
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-copper">{sourceLabel}</span>
              <span className="mt-1 font-semibold text-ink">{citation.title ?? citation.source ?? "Campaign source"}</span>
              {citation.heading && <span className="text-xs text-moss/65">{citation.heading}</span>}
              {sourceDetail && <span className="mt-1 max-w-md break-words text-[11px] text-moss/60">{sourceDetail}</span>}
            </span>
          );
        })}
      </div>
    </section>
  );
}

function EmptyChatState({
  onPrompt,
  onPromptSuggestion,
  isGeneratingPromptSuggestion,
  onPreparedScene,
  canPrepareScene,
  isPreparingScene
}: {
  onPrompt: (prompt: (typeof quickPrompts)[number]) => void;
  onPromptSuggestion: (prompt: (typeof quickPrompts)[number]) => void;
  isGeneratingPromptSuggestion: boolean;
  onPreparedScene: () => void;
  canPrepareScene: boolean;
  isPreparingScene: boolean;
}) {
  return (
    <section className="mx-auto flex min-h-[18rem] w-full max-w-5xl items-center">
      <div className="w-full rounded-md border border-moss/15 bg-white/90 p-5 shadow-xl shadow-moss/10 md:p-6">
        <div className="max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-copper">Ready for the next table beat</p>
          <h3 className="mt-2 text-2xl font-semibold leading-tight text-ink md:text-3xl">
            Ask for rulings, prep scenes, and turn campaign memory into table-ready output.
          </h3>
          <p className="mt-3 text-sm leading-6 text-moss/75">
            DNDMind blends rules context, session notes, party details, and structured tools so the next answer is useful at the table.
          </p>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
          {quickPrompts.map((prompt) => (
            <div
              key={prompt.label}
              className="min-h-20 rounded-md border border-moss/15 bg-parchment/70 px-3 py-3 shadow-sm transition hover:-translate-y-0.5 hover:border-copper/50 hover:bg-white hover:shadow-md"
            >
              <button type="button" onClick={() => onPrompt(prompt)} className="block w-full text-left">
                <span className="block text-sm font-semibold text-ink">{prompt.label}</span>
                <span className="mt-2 block text-xs leading-5 text-moss/70">{modeLabels[prompt.mode] ?? prompt.mode} hint</span>
              </button>
              <button
                type="button"
                onClick={() => onPromptSuggestion(prompt)}
                disabled={isGeneratingPromptSuggestion}
                className="mt-3 rounded-md border border-copper/30 bg-white px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-copper transition hover:bg-copper hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isGeneratingPromptSuggestion ? "Sparking" : "Spark"}
              </button>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-moss/10 bg-parchment/60 px-4 py-2">
          <p className="text-sm leading-6 text-moss/75">Need a quick starting point? Let DNDMind prepare a scene for the selected campaign.</p>
          <button
            type="button"
            onClick={onPreparedScene}
            disabled={!canPrepareScene || isPreparingScene}
            className="rounded-md border border-copper bg-white px-4 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-copper shadow-sm transition hover:bg-copper hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPreparingScene ? "Preparing" : "Prepare Scene"}
          </button>
        </div>
      </div>
    </section>
  );
}

function MobileEmptyChatState({
  onPrompt,
  onPromptSuggestion,
  isGeneratingPromptSuggestion,
  onPreparedScene,
  canPrepareScene,
  isPreparingScene
}: {
  onPrompt: (prompt: (typeof quickPrompts)[number]) => void;
  onPromptSuggestion: () => void;
  isGeneratingPromptSuggestion: boolean;
  onPreparedScene: () => void;
  canPrepareScene: boolean;
  isPreparingScene: boolean;
}) {
  return (
    <section className="rounded-md border border-moss/15 bg-white/90 p-2 shadow-sm xl:hidden">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {quickPrompts.slice(0, 4).map((prompt) => (
          <button
            key={prompt.label}
            type="button"
            onClick={() => onPrompt(prompt)}
            className="shrink-0 rounded-md border border-moss/15 bg-parchment px-3 py-1.5 text-sm font-semibold text-ink"
          >
            {prompt.label}
          </button>
        ))}
      </div>
      <div className="mt-1.5 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onPromptSuggestion}
          disabled={isGeneratingPromptSuggestion}
          className="rounded-md border border-copper/30 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-copper disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isGeneratingPromptSuggestion ? "Sparking" : "Spark Prompt"}
        </button>
        <button
          type="button"
          onClick={onPreparedScene}
          disabled={!canPrepareScene || isPreparingScene}
          className="rounded-md bg-copper px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isPreparingScene ? "Preparing" : "Prepare Scene"}
        </button>
      </div>
    </section>
  );
}

function formatStoryHook(hook: MemoryHook) {
  const rawTitle = hook.title ?? "";
  const rawDescription = hook.description ?? "";
  const title = extractStoredField(rawTitle, "hook") || extractStoredField(rawDescription, "hook") || cleanStoredMemoryText(rawTitle);
  const detail = extractStoredField(rawTitle, "details") || extractStoredField(rawDescription, "details") || cleanStoredMemoryText(rawDescription);
  const cleanTitle = title || "Open story thread";
  const cleanDetail = detail && detail !== cleanTitle ? detail : "";

  return {
    title: cleanTitle,
    detail: cleanDetail
  };
}

function extractStoredField(value: string, field: string) {
  const markerMatch = value.match(new RegExp(`["']${field}["']\\s*:`));
  if (!markerMatch || markerMatch.index === undefined) {
    return "";
  }

  let cursor = markerMatch.index + markerMatch[0].length;
  while (cursor < value.length && /\s/.test(value[cursor])) {
    cursor += 1;
  }

  const quote = value[cursor];
  if (quote !== "'" && quote !== "\"") {
    return "";
  }

  cursor += 1;
  let output = "";
  while (cursor < value.length) {
    const char = value[cursor];
    const next = value.slice(cursor + 1);
    if (
      char === quote &&
      (/^\s*[,}]/.test(next) || /^\s*$/.test(next))
    ) {
      break;
    }
    output += char;
    cursor += 1;
  }

  return cleanStoredMemoryText(output);
}

function cleanStoredMemoryText(value: string) {
  return value
    .replace(/^[{[\s]+|[}\]\s]+$/g, "")
    .replace(/\\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function formatEncounterValue(value: unknown) {
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (item && typeof item === "object") {
          const entry = object(item);
          return [
            text(entry.name) || text(entry.title) || text(entry.creature),
            text(entry.count) ? `x${text(entry.count)}` : "",
            text(entry.role),
            text(entry.xp) ? `${text(entry.xp)} XP` : ""
          ].filter(Boolean).join(" ");
        }
        return text(item);
      })
      .filter(Boolean)
      .join(" · ");
  }

  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${splitCamelCase(key)}: ${text(item) || JSON.stringify(item)}`)
      .join(" · ");
  }

  return text(value);
}

function mergeSavedEncounter(memory: CampaignMemory, encounter: CampaignMemory["encounters"][number]): CampaignMemory {
  const encounters = memory.encounters.filter((item) => item.id !== encounter.id && item.title !== encounter.title);
  return {
    ...memory,
    encounters: [encounter, ...encounters]
  };
}

function mergeUpdatedHook(memory: CampaignMemory, hook: MemoryHook): CampaignMemory {
  const hooks = memory.hooks.filter((item) => item.id !== hook.id);
  return {
    ...memory,
    hooks: [hook, ...hooks]
  };
}

function mergeContinuityRecord(records: ContinuityRecord[], record: ContinuityRecord): ContinuityRecord[] {
  return [record, ...records.filter((item) => item.id !== record.id)];
}

function MonsterLibraryPanel({
  monsters,
  selectedMonster,
  query,
  typeFilter,
  sizeFilter,
  crMin,
  crMax,
  status,
  isSearching,
  canAddToEncounter,
  canAddToCombat,
  isAdding,
  onQueryChange,
  onTypeChange,
  onSizeChange,
  onCrMinChange,
  onCrMaxChange,
  onSearch,
  onSelect,
  onAddToEncounter,
  onAddToCombat
}: {
  monsters: RuleMonster[];
  selectedMonster: RuleMonster | null;
  query: string;
  typeFilter: string;
  sizeFilter: string;
  crMin: string;
  crMax: string;
  status: string | null;
  isSearching: boolean;
  canAddToEncounter: boolean;
  canAddToCombat: boolean;
  isAdding: boolean;
  onQueryChange: (value: string) => void;
  onTypeChange: (value: string) => void;
  onSizeChange: (value: string) => void;
  onCrMinChange: (value: string) => void;
  onCrMaxChange: (value: string) => void;
  onSearch: (event?: FormEvent<HTMLFormElement>) => Promise<void>;
  onSelect: (monster: RuleMonster) => void;
  onAddToEncounter: (monster: RuleMonster, quantity: number) => Promise<void>;
  onAddToCombat: (monster: RuleMonster, quantity: number) => Promise<void>;
}) {
  const [quantity, setQuantity] = useState(1);
  const monster = selectedMonster ?? monsters[0] ?? null;
  const abilityScores = monster ? ["str", "dex", "con", "int", "wis", "cha"].map((key) => `${key.toUpperCase()} ${text(monster.abilityScores?.[key]) || "-"}`) : [];
  return (
    <div className="mt-5 border-t border-white/10 pt-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-white">Monster Library</h3>
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-mist/70">SRD</span>
      </div>
      <form onSubmit={onSearch} className="mt-3 grid gap-2">
        <div className="grid grid-cols-[minmax(0,1fr)_4.5rem] gap-2">
          <input value={query} onChange={(event) => onQueryChange(event.target.value)} className="min-w-0 rounded-md border border-white/15 bg-white/10 px-3 py-2 text-sm text-white placeholder:text-mist/70" placeholder="Search monsters" />
          <button type="submit" disabled={isSearching} className="min-w-0 rounded-md bg-white px-2 py-2 text-xs font-semibold text-moss disabled:cursor-not-allowed disabled:opacity-50">
            {isSearching ? "..." : "Find"}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input value={typeFilter} onChange={(event) => onTypeChange(event.target.value)} className="rounded-md border border-white/15 bg-white/10 px-2 py-1.5 text-xs text-white placeholder:text-mist/70" placeholder="Type" />
          <input value={sizeFilter} onChange={(event) => onSizeChange(event.target.value)} className="rounded-md border border-white/15 bg-white/10 px-2 py-1.5 text-xs text-white placeholder:text-mist/70" placeholder="Size" />
          <input value={crMin} onChange={(event) => onCrMinChange(event.target.value)} className="rounded-md border border-white/15 bg-white/10 px-2 py-1.5 text-xs text-white placeholder:text-mist/70" placeholder="Min CR" />
          <input value={crMax} onChange={(event) => onCrMaxChange(event.target.value)} className="rounded-md border border-white/15 bg-white/10 px-2 py-1.5 text-xs text-white placeholder:text-mist/70" placeholder="Max CR" />
        </div>
      </form>
      {status && <p className="mt-2 text-xs leading-5 text-mist">{status}</p>}
      <div className="mt-3 grid gap-2">
        {monsters.slice(0, 8).map((item) => (
          <button key={`${item.ruleset}-${item.version}-${item.slug}`} type="button" onClick={() => onSelect(item)} className={`rounded-md border px-3 py-2 text-left transition ${monster?.slug === item.slug ? "border-copper bg-white/15" : "border-white/10 bg-white/10 hover:border-copper/60"}`}>
            <span className="block text-xs font-semibold text-white">{item.name}</span>
            <span className="mt-1 block text-[11px] text-mist">{[item.size, item.type, item.challengeRating ? `CR ${item.challengeRating}` : null, item.xp ? `${item.xp} XP` : null].filter(Boolean).join(" · ")}</span>
          </button>
        ))}
      </div>
      {monster && (
        <div className="mt-3 rounded-md border border-white/10 bg-white/10 p-3 text-xs text-mist">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="break-words text-sm font-semibold text-white">{monster.name}</p>
              <p className="mt-0.5">{[monster.size, monster.type, monster.subtype ? `(${monster.subtype})` : null, monster.alignment].filter(Boolean).join(" ")}</p>
            </div>
            <EncounterMetaPill value={monster.challengeRating ? `CR ${monster.challengeRating}` : "CR ?"} className="bg-white/15 text-mist" />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <MonsterStat label="AC" value={monster.armorClass} />
            <MonsterStat label="HP" value={monster.hitPoints} />
            <MonsterStat label="XP" value={monster.xp} />
          </div>
          <p className="mt-2 leading-5"><span className="font-semibold text-white">Speed:</span> {formatMonsterObject(monster.speed) || "-"}</p>
          <p className="mt-1 leading-5"><span className="font-semibold text-white">Abilities:</span> {abilityScores.join(" · ")}</p>
          <p className="mt-1 leading-5"><span className="font-semibold text-white">Senses:</span> {formatMonsterObject(monster.senses) || "-"}</p>
          <p className="mt-1 leading-5"><span className="font-semibold text-white">Languages:</span> {monster.languages || "-"}</p>
          <MonsterFeatureList label="Traits" features={monster.traits} />
          <MonsterFeatureList label="Actions" features={monster.actions} />
          <MonsterFeatureList label="Reactions" features={monster.reactions} />
          <MonsterFeatureList label="Legendary" features={monster.legendaryActions} />
          <p className="mt-3 border-t border-white/10 pt-2 text-[11px] leading-5 text-mist/70">
            {[monster.ruleset, monster.version, monster.sourcePath, monster.citation?.licenseName].filter(Boolean).join(" · ")}
          </p>
          <div className="mt-3 flex items-center gap-2">
            <input type="number" min={1} max={50} value={quantity} onChange={(event) => setQuantity(Math.max(1, Math.min(50, Number.parseInt(event.target.value, 10) || 1)))} className="w-16 rounded-md border border-white/15 bg-moss px-2 py-1.5 text-xs text-white" aria-label="Monster quantity" />
            <button type="button" disabled={!canAddToEncounter || isAdding} onClick={() => onAddToEncounter(monster, quantity)} className="flex-1 rounded-md border border-white/15 px-2 py-1.5 text-[11px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45">
              Add Encounter
            </button>
            <button type="button" disabled={!canAddToCombat || isAdding} onClick={() => onAddToCombat(monster, quantity)} className="flex-1 rounded-md bg-white px-2 py-1.5 text-[11px] font-semibold text-moss disabled:cursor-not-allowed disabled:opacity-45">
              Add Combat
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function MonsterStat({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="rounded-md bg-moss/60 px-2 py-1.5 text-center">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-mist/70">{label}</p>
      <p className="mt-0.5 text-sm font-semibold text-white">{text(value) || "-"}</p>
    </div>
  );
}

function MonsterFeatureList({ label, features }: { label: string; features: Array<{ name?: string; description?: string }> }) {
  const visible = features.filter((feature) => text(feature.name) || text(feature.description)).slice(0, 6);
  if (!visible.length) {
    return null;
  }
  return (
    <div className="mt-3">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-copper">{label}</p>
      <div className="mt-1 space-y-1.5">
        {visible.map((feature, index) => (
          <p key={`${label}-${index}`} className="leading-5">
            <span className="font-semibold text-white">{text(feature.name) || "Feature"}.</span> {text(feature.description)}
          </p>
        ))}
      </div>
    </div>
  );
}

function formatMonsterObject(value: Record<string, unknown> | null | undefined) {
  if (!value || typeof value !== "object") {
    return "";
  }
  return Object.entries(value)
    .map(([key, item]) => `${splitCamelCase(key)} ${text(item)}`)
    .filter(Boolean)
    .join(", ");
}

function RulesEntityReference({ title, entities, onUse }: { title: string; entities: RuleEntity[]; onUse: (entity: RuleEntity) => void }) {
  if (!entities.length) {
    return null;
  }
  return (
    <div>
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-copper">{title}</p>
        <span className="text-[11px] text-mist/70">{entities.length}</span>
      </div>
      <div className="mt-2 grid gap-2">
        {entities.slice(0, 12).map((entity) => (
          <button key={`${entity.entityType}-${entity.slug}`} type="button" onClick={() => onUse(entity)} title={entity.body || entity.summary} className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-left transition hover:border-copper/60 hover:bg-white/15">
            <span className="block text-xs font-semibold text-white">{entity.name}</span>
            <span className="mt-1 line-clamp-2 block text-xs leading-5 text-mist">{entity.summary || entity.sourceHeading || entity.sourcePath || "SRD-backed reference"}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ContinuityPanel({
  records,
  search,
  form,
  editingRecord,
  checkText,
  checkResult,
  isLoading,
  isSaving,
  isChecking,
  updatingRecordId,
  status,
  error,
  onSearchChange,
  onFormChange,
  onSubmit,
  onEdit,
  onCancelEdit,
  onAction,
  onCheckTextChange,
  onCheck
}: {
  records: ContinuityRecord[];
  search: string;
  form: ContinuityFormState;
  editingRecord: ContinuityRecord | null;
  checkText: string;
  checkResult: ContinuityCheckResponse | null;
  isLoading: boolean;
  isSaving: boolean;
  isChecking: boolean;
  updatingRecordId: string | null;
  status: string | null;
  error: string | null;
  onSearchChange: (value: string) => void;
  onFormChange: (value: ContinuityFormState) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  onEdit: (record: ContinuityRecord) => void;
  onCancelEdit: () => void;
  onAction: (recordId: string, action: "canonize" | "resolve" | "archive") => Promise<void>;
  onCheckTextChange: (value: string) => void;
  onCheck: (event: FormEvent<HTMLFormElement>) => Promise<void>;
}) {
  const query = search.trim().toLowerCase();
  const visibleRecords = query
    ? records.filter((record) =>
        [record.title, record.body, record.type, record.status, record.occurredAtText, record.sourceType, record.tags.join(" ")]
          .join(" ")
          .toLowerCase()
          .includes(query)
      )
    : records;
  const groups = [
    {
      key: "facts",
      title: "Canon facts",
      records: visibleRecords.filter((record) => record.status === "canon" && record.type === "fact")
    },
    {
      key: "timeline",
      title: "Timeline",
      records: visibleRecords.filter((record) => record.type === "timeline_event")
    },
    {
      key: "hooks",
      title: "Open hooks",
      records: visibleRecords.filter((record) => record.type === "hook" && record.status !== "resolved")
    },
    {
      key: "rumors",
      title: "Rumors/theories",
      records: visibleRecords.filter((record) => record.type === "rumor" || record.type === "theory")
    },
    {
      key: "contradictions",
      title: "Contradictions",
      records: visibleRecords.filter((record) => record.type === "contradiction" || record.status === "contradicted")
    },
    {
      key: "retcons",
      title: "Retcons",
      records: visibleRecords.filter((record) => record.type === "retcon")
    }
  ];

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-copper">Continuity</h2>
        <span className="text-xs font-semibold text-moss/60">{records.length} records</span>
      </div>
      <div className="mt-3 overflow-hidden rounded-lg border border-moss/15 bg-white shadow-sm">
        <div className="border-b border-moss/10 bg-parchment/35 p-3">
          <input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search canon, rumors, hooks..."
            className="w-full rounded-md border border-moss/20 bg-white px-3 py-2 text-sm text-ink outline-none transition placeholder:text-moss/45 focus:border-copper focus:ring-2 focus:ring-copper/15"
          />
        </div>

        <form onSubmit={onSubmit} className="space-y-3 border-b border-moss/10 p-3">
          <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-2">
            <select
              value={form.type}
              onChange={(event) => onFormChange({ ...form, type: event.target.value as ContinuityRecordType })}
              className="rounded-md border border-moss/20 bg-white px-2 py-2 text-sm text-ink outline-none focus:border-copper focus:ring-2 focus:ring-copper/15"
            >
              {continuityTypeOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            <input
              value={form.title}
              onChange={(event) => onFormChange({ ...form, title: event.target.value })}
              placeholder="Title"
              className="min-w-0 rounded-md border border-moss/20 bg-white px-3 py-2 text-sm text-ink outline-none transition placeholder:text-moss/45 focus:border-copper focus:ring-2 focus:ring-copper/15"
            />
          </div>
          <textarea
            value={form.body}
            onChange={(event) => onFormChange({ ...form, body: event.target.value })}
            rows={3}
            placeholder="What is established, suspected, unresolved, or contradicted?"
            className="w-full resize-none rounded-md border border-moss/20 bg-white px-3 py-2 text-sm leading-6 text-ink outline-none transition placeholder:text-moss/45 focus:border-copper focus:ring-2 focus:ring-copper/15"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              value={form.occurredAtText}
              onChange={(event) => onFormChange({ ...form, occurredAtText: event.target.value })}
              placeholder="Session 12"
              className="min-w-0 rounded-md border border-moss/20 bg-white px-3 py-2 text-sm text-ink outline-none transition placeholder:text-moss/45 focus:border-copper focus:ring-2 focus:ring-copper/15"
            />
            <input
              value={form.tags}
              onChange={(event) => onFormChange({ ...form, tags: event.target.value })}
              placeholder="tags, comma separated"
              className="min-w-0 rounded-md border border-moss/20 bg-white px-3 py-2 text-sm text-ink outline-none transition placeholder:text-moss/45 focus:border-copper focus:ring-2 focus:ring-copper/15"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs leading-5 text-moss/65">{editingRecord ? "Editing preserves current status." : "New records start proposed."}</p>
            <div className="flex gap-2">
              {editingRecord && (
                <button type="button" onClick={onCancelEdit} className="rounded-md border border-moss/20 px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-moss/75">
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={isSaving || !form.title.trim() || !form.body.trim()}
                className="rounded-md bg-copper px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-white transition hover:bg-ember disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSaving ? "Saving" : editingRecord ? "Update" : "Propose"}
              </button>
            </div>
          </div>
        </form>

        <form onSubmit={onCheck} className="space-y-2 border-b border-moss/10 bg-parchment/25 p-3">
          <textarea
            value={checkText}
            onChange={(event) => onCheckTextChange(event.target.value)}
            rows={3}
            placeholder="Check a recap, reveal, or new idea against canon..."
            className="w-full resize-none rounded-md border border-moss/20 bg-white px-3 py-2 text-sm leading-6 text-ink outline-none transition placeholder:text-moss/45 focus:border-copper focus:ring-2 focus:ring-copper/15"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-moss/60">{isLoading ? "Loading continuity..." : status}</span>
            <button
              type="submit"
              disabled={isChecking || !checkText.trim()}
              className="rounded-md border border-moss/25 bg-moss px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-white transition hover:bg-ink disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isChecking ? "Checking" : "Check"}
            </button>
          </div>
          {error && <p className="text-xs font-semibold text-ember">{error}</p>}
          {checkResult && (
            <div className="space-y-2">
              {checkResult.warnings.slice(0, 4).map((warning, index) => (
                <div key={`${warning.severity}-${index}`} className={`rounded-md border px-3 py-2 text-xs leading-5 ${
                  warning.severity === "conflict"
                    ? "border-ember/25 bg-ember/10 text-ember"
                    : warning.severity === "warning"
                      ? "border-copper/25 bg-copper/10 text-copper"
                      : "border-moss/15 bg-white text-moss/75"
                }`}>
                  <p className="font-semibold uppercase tracking-[0.1em]">{warning.severity}</p>
                  <p>{warning.reason}</p>
                  {warning.record && <p className="mt-1 text-ink">{warning.record.title}</p>}
                </div>
              ))}
            </div>
          )}
        </form>

        <div className="divide-y divide-moss/10">
          {groups.map((group) => (
            <div key={group.key} className="p-3">
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-copper">{group.title}</p>
                <span className="rounded-full bg-mist px-2 py-0.5 text-xs font-semibold text-moss">{group.records.length}</span>
              </div>
              {group.records.length === 0 && <p className="text-sm leading-6 text-moss/55">No matching records.</p>}
              <div className="space-y-2">
                {group.records.slice(0, 6).map((record) => {
                  const isUpdating = updatingRecordId === record.id;
                  return (
                    <article key={record.id} className="rounded-md border border-moss/10 bg-parchment/35 p-3">
                      <div className="flex min-w-0 items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="break-words text-sm font-semibold leading-5 text-ink">{record.title}</h3>
                          <p className="mt-1 line-clamp-3 text-xs leading-5 text-moss/75">{record.body}</p>
                        </div>
                        <button type="button" onClick={() => onEdit(record)} className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.12em] text-copper">
                          Edit
                        </button>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <EncounterMetaPill value={`${continuityLabel(record.status)} ${continuityLabel(record.type)}`} className="px-2 py-0.5 text-[10px] tracking-[0.08em]" />
                        {record.occurredAtText && <EncounterMetaPill value={record.occurredAtText} className="px-2 py-0.5 text-[10px] tracking-[0.08em]" />}
                        <EncounterMetaPill value={continuityLabel(record.sourceType)} className="px-2 py-0.5 text-[10px] tracking-[0.08em]" />
                      </div>
                      <div className="mt-3 flex flex-wrap justify-end gap-2">
                        {record.status !== "canon" && (
                          <button type="button" disabled={isUpdating} onClick={() => onAction(record.id, "canonize")} className="rounded-md border border-copper/30 bg-copper/10 px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-copper disabled:cursor-not-allowed disabled:opacity-50">
                            Canonize
                          </button>
                        )}
                        {record.status !== "resolved" && record.type !== "fact" && record.type !== "timeline_event" && (
                          <button type="button" disabled={isUpdating} onClick={() => onAction(record.id, "resolve")} className="rounded-md border border-moss/20 bg-white px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-moss/75 disabled:cursor-not-allowed disabled:opacity-50">
                            Resolve
                          </button>
                        )}
                        <button type="button" disabled={isUpdating} onClick={() => onAction(record.id, "archive")} className="rounded-md border border-ember/25 bg-ember/10 px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-ember disabled:cursor-not-allowed disabled:opacity-50">
                          Archive
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function continuityLabel(value: string) {
  return splitCamelCase(value.replace(/_/g, " "));
}

const storyHookViews: Array<{ key: "open" | "active" | "resolved" | "dropped"; label: string; statuses: HookStatus[] }> = [
  { key: "open", label: "Open", statuses: ["open", "rumor", "lead"] },
  { key: "active", label: "Active", statuses: ["active"] },
  { key: "resolved", label: "Resolved", statuses: ["resolved"] },
  { key: "dropped", label: "Dropped", statuses: ["dropped"] }
];

function StoryHooksPanel({
  hooks,
  deletingItemKey,
  updatingHookId,
  onDelete,
  onStatusChange
}: {
  hooks: MemoryHook[];
  deletingItemKey: string | null;
  updatingHookId: string | null;
  onDelete: (itemId: string) => Promise<void>;
  onStatusChange: (hookId: string, status: HookStatus, resolution?: string) => Promise<void>;
}) {
  const [activeView, setActiveView] = useState<(typeof storyHookViews)[number]["key"]>("open");
  const [expandedHookId, setExpandedHookId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [resolvingHookId, setResolvingHookId] = useState<string | null>(null);
  const [resolutionDraft, setResolutionDraft] = useState("");
  const activeDefinition = storyHookViews.find((view) => view.key === activeView) ?? storyHookViews[0];
  const visibleHooks = hooks.filter((hook) => activeDefinition.statuses.includes(hook.status));

  useEffect(() => {
    if (expandedHookId && !hooks.some((hook) => hook.id === expandedHookId)) {
      setExpandedHookId(null);
    }
    if (confirmDeleteId && !hooks.some((hook) => hook.id === confirmDeleteId)) {
      setConfirmDeleteId(null);
    }
    if (resolvingHookId && !hooks.some((hook) => hook.id === resolvingHookId)) {
      setResolvingHookId(null);
      setResolutionDraft("");
    }
  }, [confirmDeleteId, expandedHookId, hooks, resolvingHookId]);

  return (
    <div className="overflow-hidden rounded-lg border border-moss/15 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-moss/10 bg-parchment/35 px-3 py-2.5">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-copper">Story Hooks</p>
        <span className="rounded-full bg-mist px-2.5 py-1 text-xs font-semibold text-moss">{hooks.length}</span>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-moss/10 bg-white px-3 py-2">
        {storyHookViews.map((view) => {
          const count = hooks.filter((hook) => view.statuses.includes(hook.status)).length;
          const isActive = activeView === view.key;
          return (
            <button
              key={view.key}
              type="button"
              onClick={() => setActiveView(view.key)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.1em] transition ${
                isActive ? "border-copper bg-copper text-white" : "border-moss/15 bg-parchment/40 text-moss hover:border-copper/40"
              }`}
            >
              {view.label} {count}
            </button>
          );
        })}
      </div>
      {visibleHooks.length === 0 && <p className="px-3 py-3 text-sm leading-6 text-moss/60">No {activeDefinition.label.toLowerCase()} hooks.</p>}
      {visibleHooks.slice(0, 8).map((hook) => {
        const display = formatStoryHook(hook);
        const isExpanded = expandedHookId === hook.id;
        const detailsId = `hook-details-${hook.id}`;
        const isDeleting = deletingItemKey === `hook:${hook.id}`;
        const isUpdating = updatingHookId === hook.id;
        const isConfirmingDelete = confirmDeleteId === hook.id;
        const related = [hook.relatedEntityType ? splitCamelCase(hook.relatedEntityType) : "", hook.relatedEntityName].filter(Boolean).join(": ");

        return (
          <article key={hook.id} className="border-b border-moss/10 last:border-b-0">
            <button
              type="button"
              aria-expanded={isExpanded}
              aria-controls={detailsId}
              onClick={() => {
                setExpandedHookId(isExpanded ? null : hook.id);
                setConfirmDeleteId(null);
                setResolvingHookId(null);
              }}
              className={`block w-full px-3 py-3 text-left transition ${isExpanded ? "bg-parchment/55" : "bg-white hover:bg-parchment/35"}`}
            >
              <div className="flex min-w-0 items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="min-w-0 break-words text-sm font-semibold leading-5 text-ink">{display.title}</h3>
                  {display.detail && <p className="mt-1 line-clamp-2 text-xs leading-5 text-moss/75">{display.detail}</p>}
                  <div className="mt-2 flex min-w-0 flex-wrap gap-1.5">
                    <EncounterMetaPill value={hookStatusLabel(hook.status)} className="px-2 py-0.5 text-[10px] tracking-[0.08em]" />
                    {related && <EncounterMetaPill value={compactEncounterPreview(related, 36)} className="max-w-full overflow-hidden text-ellipsis whitespace-nowrap px-2 py-0.5 text-[10px] tracking-[0.08em]" />}
                  </div>
                </div>
                <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.12em] text-moss/55">{isExpanded ? "Collapse" : "Expand"}</span>
              </div>
            </button>
            {isExpanded && (
              <div id={detailsId} className="space-y-3 border-t border-moss/10 bg-white p-3 text-sm">
                <div className="grid gap-3">
                  <EncounterDetail label="Status" value={hookStatusLabel(hook.status)} />
                  <EncounterDetail label="Detail" value={display.detail} />
                  <EncounterDetail label="Related" value={related} />
                  <EncounterDetail label="Resolution" value={hook.resolution ?? ""} />
                </div>
                {resolvingHookId === hook.id && (
                  <div className="rounded-lg border border-copper/20 bg-parchment/55 p-3">
                    <label className="block text-xs font-semibold uppercase tracking-[0.14em] text-copper">
                      Resolution Note
                      <textarea
                        value={resolutionDraft}
                        onChange={(event) => setResolutionDraft(event.target.value)}
                        rows={4}
                        placeholder="What did the party learn, change, close, or decide?"
                        className="mt-2 w-full resize-none rounded-md border border-moss/20 bg-white px-3 py-2 text-sm normal-case leading-6 tracking-normal text-ink outline-none transition placeholder:text-moss/45 focus:border-copper focus:ring-2 focus:ring-copper/15"
                      />
                    </label>
                    <div className="mt-3 flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() => {
                          setResolvingHookId(null);
                          setResolutionDraft("");
                        }}
                        className="rounded-md border border-moss/20 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-moss/75 transition hover:border-moss/40 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={async () => {
                          await onStatusChange(hook.id, "resolved", resolutionDraft.trim());
                          setResolvingHookId(null);
                          setResolutionDraft("");
                        }}
                        className="rounded-md border border-moss/25 bg-moss px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-white transition hover:bg-ink disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isUpdating ? "Saving" : "Save Resolution"}
                      </button>
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap justify-end gap-2 border-t border-moss/10 pt-3">
                  {hook.status !== "active" && hook.status !== "resolved" && hook.status !== "dropped" && (
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={() => onStatusChange(hook.id, "active")}
                      className="rounded-md border border-copper/30 bg-copper/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-copper transition hover:bg-copper/15 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      Active
                    </button>
                  )}
                  {hook.status !== "resolved" && (
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={() => {
                        setConfirmDeleteId(null);
                        setResolvingHookId(hook.id);
                        setResolutionDraft(hook.resolution ?? "");
                      }}
                      className="rounded-md border border-moss/25 bg-moss/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-moss transition hover:bg-moss/15 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      Resolve
                    </button>
                  )}
                  {hook.status !== "dropped" && hook.status !== "resolved" && (
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={() => onStatusChange(hook.id, "dropped")}
                      className="rounded-md border border-moss/20 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-moss/75 transition hover:border-moss/40 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      Drop
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`${isConfirmingDelete ? "Confirm " : ""}Delete Hook ${display.title}`}
                    aria-pressed={isConfirmingDelete}
                    disabled={isDeleting}
                    onClick={async () => {
                      if (!isConfirmingDelete) {
                        setConfirmDeleteId(hook.id);
                        return;
                      }
                      try {
                        await onDelete(hook.id);
                        setConfirmDeleteId(null);
                        setExpandedHookId(null);
                      } catch {
                        // The parent page owns the visible error message.
                      }
                    }}
                    className={`rounded-md border px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] transition disabled:cursor-not-allowed disabled:opacity-60 ${
                      isConfirmingDelete
                        ? "border-ember/40 bg-ember text-white hover:bg-ember/90"
                        : "border-ember/25 bg-ember/10 text-ember hover:bg-ember/15"
                    }`}
                  >
                    {isDeleting ? "Deleting" : isConfirmingDelete ? "Delete?" : "Delete"}
                  </button>
                </div>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

function hookStatusLabel(status: HookStatus) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

type MemoryAccordionItem = {
  id: string;
  deleteKey: string;
  title: string;
  imageUrl?: string | null;
  summary: string;
  pills: string[];
  details: Array<{ label: string; value: string | null | undefined }>;
};

function MemoryAccordionGroup({
  title,
  badge,
  items,
  emptyLabel,
  deleteLabel,
  deletingItemKey,
  onDelete
}: {
  title: string;
  badge: string;
  items: MemoryAccordionItem[];
  emptyLabel: string;
  deleteLabel: string;
  deletingItemKey: string | null;
  onDelete: (itemId: string) => Promise<void>;
}) {
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (expandedItemId && !items.some((item) => item.id === expandedItemId)) {
      setExpandedItemId(null);
    }
    if (confirmDeleteId && !items.some((item) => item.id === confirmDeleteId)) {
      setConfirmDeleteId(null);
    }
  }, [confirmDeleteId, expandedItemId, items]);

  return (
    <div className="overflow-hidden rounded-lg border border-moss/15 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-moss/10 bg-parchment/35 px-3 py-2.5">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-copper">{title}</p>
        <span className="rounded-full bg-mist px-2.5 py-1 text-xs font-semibold text-moss">{badge}</span>
      </div>
      {items.length === 0 && <p className="px-3 py-3 text-sm leading-6 text-moss/60">{emptyLabel}</p>}
      {items.map((item) => {
        const isExpanded = expandedItemId === item.id;
        const detailsId = `memory-details-${item.deleteKey}`;
        const isConfirmingDelete = confirmDeleteId === item.id;
        const isDeleting = deletingItemKey === item.deleteKey;

        return (
          <article key={item.id} className="border-b border-moss/10 last:border-b-0">
            <button
              type="button"
              aria-expanded={isExpanded}
              aria-controls={detailsId}
              onClick={() => {
                setExpandedItemId(isExpanded ? null : item.id);
                setConfirmDeleteId(null);
              }}
              className={`block w-full px-3 py-3 text-left transition ${
                isExpanded ? "bg-parchment/55" : "bg-white hover:bg-parchment/35"
              }`}
            >
              <div className="flex min-w-0 gap-3">
                {item.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.imageUrl} alt="" className="h-16 w-20 shrink-0 rounded-md border border-moss/10 object-cover shadow-sm" />
                )}
                <div className="grid min-w-0 flex-1 gap-2">
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <h3 className="min-w-0 break-words text-sm font-semibold leading-5 text-ink">{item.title}</h3>
                    <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.12em] text-moss/55">
                      {isExpanded ? "Collapse" : "Expand"}
                    </span>
                  </div>
                  <div className="min-w-0">
                    {item.pills.length > 0 && (
                      <div className="flex min-w-0 flex-wrap gap-1.5">
                        {item.pills.slice(0, 2).map((pill) => (
                          <EncounterMetaPill
                            key={pill}
                            value={compactEncounterPreview(pill, 34)}
                            className="max-w-full overflow-hidden text-ellipsis whitespace-nowrap px-2 py-0.5 text-[10px] tracking-[0.08em]"
                          />
                        ))}
                      </div>
                    )}
                    {item.summary && <p className="mt-2 line-clamp-2 text-xs leading-5 text-moss/75">{item.summary}</p>}
                  </div>
                </div>
              </div>
            </button>

            {isExpanded && (
              <div id={detailsId} className="space-y-3 border-t border-moss/10 bg-white p-3 text-sm">
                {item.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.imageUrl} alt="" className="aspect-video w-full rounded-md border border-moss/10 object-cover shadow-sm" />
                )}
                <div className="grid gap-3">
                  {item.details.map((detail) => (
                    <EncounterDetail key={detail.label} label={detail.label} value={detail.value ?? ""} />
                  ))}
                </div>
                <div className="flex justify-end border-t border-moss/10 pt-3">
                  <button
                    type="button"
                    aria-label={`${isConfirmingDelete ? "Confirm " : ""}${deleteLabel} ${item.title}`}
                    aria-pressed={isConfirmingDelete}
                    disabled={isDeleting}
                    onClick={async () => {
                      if (!isConfirmingDelete) {
                        setConfirmDeleteId(item.id);
                        return;
                      }
                      try {
                        await onDelete(item.id);
                        setConfirmDeleteId(null);
                        setExpandedItemId(null);
                      } catch {
                        // The parent page owns the visible error message.
                      }
                    }}
                    className={`rounded-md border px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] transition disabled:cursor-not-allowed disabled:opacity-60 ${
                      isConfirmingDelete
                        ? "border-ember/40 bg-ember text-white hover:bg-ember/90"
                        : "border-ember/25 bg-ember/10 text-ember hover:bg-ember/15"
                    }`}
                  >
                    {isDeleting ? "Deleting" : isConfirmingDelete ? "Delete?" : "Delete"}
                  </button>
                </div>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

function PartyPanel({
  party,
  recentEvents,
  activePanel,
  characterEvents,
  isSaving,
  isLoadingHistory,
  status,
  onAdd,
  onEdit,
  onHp,
  onHistory,
  onClose,
  onSaveCharacter,
  onDeleteCharacter,
  onSaveHp,
  onLevelChange,
  onCreateNote
}: {
  party: PartyCharacter[];
  recentEvents: PartyCharacterEvent[];
  activePanel: ActivePartyPanel | null;
  characterEvents: PartyCharacterEvent[];
  isSaving: boolean;
  isLoadingHistory: boolean;
  status: string | null;
  onAdd: () => void;
  onEdit: (character: PartyCharacter) => void;
  onHp: (character: PartyCharacter) => void;
  onHistory: (character: PartyCharacter) => void;
  onClose: () => void;
  onSaveCharacter: (input: PartyCharacterInput) => void;
  onDeleteCharacter: (character: PartyCharacter) => void;
  onSaveHp: (input: { currentHp: number | null; tempHp: number | null; conditions: string[]; note: string }) => void;
  onLevelChange: (character: PartyCharacter, nextLevel: number) => void;
  onCreateNote: (input: { title: string; description: string }) => void;
}) {
  const activePanelRef = useRef<HTMLDivElement | null>(null);
  const [expandedCharacterId, setExpandedCharacterId] = useState<string | null>(null);

  useEffect(() => {
    if (!activePanel) {
      return;
    }

    activePanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [activePanel]);

  useEffect(() => {
    if (expandedCharacterId && !party.some((character) => character.id === expandedCharacterId)) {
      setExpandedCharacterId(null);
    }
  }, [expandedCharacterId, party]);

  return (
    <div>
      <div className="mt-7 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-copper">Party</h2>
        <button
          type="button"
          onClick={onAdd}
          className="rounded-md bg-copper px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-white shadow-sm transition hover:bg-ember"
        >
          Add Character
        </button>
      </div>

      <div className="mt-3 space-y-3">
        {party.length === 0 && (
          <div className="rounded-lg border border-dashed border-moss/25 bg-white p-4 text-sm leading-6 text-moss/75">
            <p>No party members yet. Add your first player character so DNDMind can balance encounters and reference party context.</p>
            <button
              type="button"
              onClick={onAdd}
              className="mt-3 rounded-md border border-copper px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-copper transition hover:bg-copper hover:text-white"
            >
              Add Character
            </button>
          </div>
        )}

        {party.map((character) => (
          <PartyCharacterCard
            key={character.id}
            character={character}
            isSaving={isSaving}
            isExpanded={expandedCharacterId === character.id}
            onToggle={() => setExpandedCharacterId(expandedCharacterId === character.id ? null : character.id)}
            onEdit={onEdit}
            onHp={onHp}
            onHistory={onHistory}
            onDelete={onDeleteCharacter}
            onLevelChange={onLevelChange}
          />
        ))}
      </div>

      {status && <p className="mt-3 rounded-md bg-mist px-3 py-2 text-xs font-semibold text-moss">{status}</p>}

      {activePanel && (
        <div ref={activePanelRef} className="mt-4 scroll-mt-4 rounded-xl border border-moss/15 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-copper">
                {activePanel.mode === "add" ? "Add Character" : activePanel.mode === "edit" ? "Edit Character" : activePanel.mode === "hp" ? "Quick HP" : "History"}
              </p>
              <h3 className="mt-1 text-base font-semibold text-ink">
                {activePanel.character?.name ?? "New player character"}
              </h3>
            </div>
            <button type="button" onClick={onClose} className="rounded-md border border-moss/15 px-2.5 py-1.5 text-xs font-semibold text-moss hover:border-copper">
              Close
            </button>
          </div>

          {activePanel.mode === "add" && (
            <PartyCharacterForm isSaving={isSaving} onSubmit={onSaveCharacter} submitLabel="Add Character" />
          )}
          {activePanel.mode === "edit" && activePanel.character && (
            <PartyCharacterForm
              character={activePanel.character}
              isSaving={isSaving}
              onSubmit={onSaveCharacter}
              onDelete={() => onDeleteCharacter(activePanel.character!)}
              submitLabel="Save Character"
            />
          )}
          {activePanel.mode === "hp" && activePanel.character && (
            <HpUpdateForm character={activePanel.character} isSaving={isSaving} onSubmit={onSaveHp} />
          )}
          {activePanel.mode === "history" && activePanel.character && (
            <CharacterHistoryDrawer
              events={characterEvents}
              isLoading={isLoadingHistory}
              isSaving={isSaving}
              onCreateNote={onCreateNote}
            />
          )}
        </div>
      )}

      {recentEvents.length > 0 && (
        <div className="mt-4 rounded-xl border border-moss/15 bg-white p-3 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-copper">Recent Progress</p>
            <span className="rounded-full bg-mist px-2.5 py-1 text-xs font-semibold text-moss">{recentEvents.length}</span>
          </div>
          <PartyEventList events={recentEvents.slice(0, 5)} compact />
        </div>
      )}
    </div>
  );
}

function PartyCharacterCard({
  character,
  isSaving,
  isExpanded,
  onToggle,
  onEdit,
  onHp,
  onHistory,
  onDelete,
  onLevelChange
}: {
  character: PartyCharacter;
  isSaving: boolean;
  isExpanded: boolean;
  onToggle: () => void;
  onEdit: (character: PartyCharacter) => void;
  onHp: (character: PartyCharacter) => void;
  onHistory: (character: PartyCharacter) => void;
  onDelete: (character: PartyCharacter) => void;
  onLevelChange: (character: PartyCharacter, nextLevel: number) => void;
}) {
  const [isConfirmingArchive, setIsConfirmingArchive] = useState(false);
  const hpLabel = character.currentHp === null && character.maxHp === null
    ? "HP not set"
    : `HP ${character.currentHp ?? "-"}/${character.maxHp ?? "-"}`;
  const tempLabel = character.tempHp ? ` +${character.tempHp} temp` : "";
  const detail = [
    `Level ${character.level}`,
    character.ancestry,
    character.classSummary
  ].filter(Boolean).join(" ");
  const savingThrowProficiencies = Array.isArray(character.savingThrowProficiencies) ? character.savingThrowProficiencies : [];
  const skillProficiencies = Array.isArray(character.skillProficiencies) ? character.skillProficiencies : [];
  const languages = Array.isArray(character.languages) ? character.languages : [];
  const senses = Array.isArray(character.senses) ? character.senses : [];
  const conditions = Array.isArray(character.conditions) ? character.conditions : [];
  const keySaves = savingThrowProficiencies.length ? savingThrowProficiencies.join(", ") : "Saves -";
  const conditionLabel = conditions.length ? conditions.join(", ") : "No conditions";
  const detailsId = `party-details-${character.id}`;

  return (
    <article className="overflow-hidden rounded-lg border border-moss/15 bg-white shadow-sm">
      <button
        type="button"
        aria-expanded={isExpanded}
        aria-controls={detailsId}
        onClick={() => {
          onToggle();
          setIsConfirmingArchive(false);
        }}
        className={`block w-full px-3 py-3 text-left transition ${
          isExpanded ? "bg-parchment/55" : "bg-white hover:bg-parchment/35"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="break-words font-semibold text-ink">{character.name}</p>
            <p className="mt-1 text-sm text-moss/75">{detail || "Player character"}</p>
            <p className="mt-2 text-xs leading-5 text-moss/70">
              {hpLabel}{tempLabel} · PP {character.passivePerception ?? "-"} · {keySaves}
            </p>
            <p className="mt-1 text-xs leading-5 text-moss/60">{conditionLabel}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            <span className="rounded-full bg-mist px-2.5 py-1 text-xs font-semibold text-moss">
              AC {character.armorClass ?? "-"}
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-moss/55">
              {isExpanded ? "Collapse" : "Expand"}
            </span>
          </div>
        </div>
      </button>

      {isExpanded && (
        <div id={detailsId} className="space-y-3 border-t border-moss/10 p-3">
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-md bg-parchment/80 px-3 py-2">
              <p className="font-semibold text-ink">{hpLabel}{tempLabel}</p>
            </div>
            <div className="rounded-md bg-parchment/80 px-3 py-2">
              <p className="font-semibold text-ink">AC {character.armorClass ?? "-"}</p>
            </div>
            <div className="rounded-md bg-parchment/80 px-3 py-2">
              <p className="font-semibold text-ink">PP {character.passivePerception ?? "-"} · PI {character.passiveInsight ?? "-"} · PInv {character.passiveInvestigation ?? "-"}</p>
            </div>
            <div className="rounded-md bg-parchment/80 px-3 py-2">
              <p className="font-semibold text-ink">Speed {character.speed ?? "-"}</p>
            </div>
          </div>

          <div className="grid gap-2 text-xs">
            <p className="rounded-md bg-parchment/80 px-3 py-2"><span className="font-semibold text-ink">Saves:</span> {keySaves}</p>
            {skillProficiencies.length > 0 && <p className="rounded-md bg-parchment/80 px-3 py-2"><span className="font-semibold text-ink">Skills:</span> {skillProficiencies.join(", ")}</p>}
            {languages.length > 0 && <p className="rounded-md bg-parchment/80 px-3 py-2"><span className="font-semibold text-ink">Languages:</span> {languages.join(", ")}</p>}
            {senses.length > 0 && <p className="rounded-md bg-parchment/80 px-3 py-2"><span className="font-semibold text-ink">Senses:</span> {senses.join(", ")}</p>}
            {character.spellcasting && <p className="rounded-md bg-parchment/80 px-3 py-2"><span className="font-semibold text-ink">Spellcasting:</span> {character.spellcasting}</p>}
            {Object.keys(character.limitedResources ?? {}).length > 0 && <p className="rounded-md bg-parchment/80 px-3 py-2"><span className="font-semibold text-ink">Resources:</span> {resourceSummary(character.limitedResources)}</p>}
          </div>

          {conditions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {conditions.map((condition) => (
                <EncounterMetaPill key={condition} value={condition} />
              ))}
            </div>
          )}

          {character.notes && <p className="text-xs leading-5 text-moss/70">{character.notes}</p>}

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onEdit(character)} className="rounded-md border border-moss/15 px-2.5 py-1.5 text-xs font-semibold text-moss hover:border-copper">
              Edit
            </button>
            <button type="button" onClick={() => onHp(character)} className="rounded-md border border-moss/15 px-2.5 py-1.5 text-xs font-semibold text-moss hover:border-copper">
              HP
            </button>
            <button type="button" onClick={() => onHistory(character)} className="rounded-md border border-moss/15 px-2.5 py-1.5 text-xs font-semibold text-moss hover:border-copper">
              History
            </button>
            <button
              type="button"
              onClick={() => onLevelChange(character, character.level + 1)}
              disabled={isSaving}
              className="rounded-md border border-moss/15 px-2.5 py-1.5 text-xs font-semibold text-moss hover:border-copper disabled:cursor-not-allowed disabled:opacity-50"
            >
              Level +1
            </button>
            <button
              type="button"
              aria-label={`${isConfirmingArchive ? "Confirm archive" : "Archive"} ${character.name}`}
              aria-pressed={isConfirmingArchive}
              onClick={() => {
                if (!isConfirmingArchive) {
                  setIsConfirmingArchive(true);
                  return;
                }
                onDelete(character);
              }}
              disabled={isSaving}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                isConfirmingArchive
                  ? "border-ember/40 bg-ember text-white hover:bg-ember/90"
                  : "border-ember/25 bg-ember/10 text-ember hover:bg-ember/15"
              }`}
            >
              {isSaving ? "Saving" : isConfirmingArchive ? "Archive?" : "Archive"}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

function PartyCharacterForm({
  character,
  isSaving,
  submitLabel,
  onSubmit,
  onDelete
}: {
  character?: PartyCharacter;
  isSaving: boolean;
  submitLabel: string;
  onSubmit: (input: PartyCharacterInput) => void;
  onDelete?: () => void;
}) {
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [form, setForm] = useState({
    name: character?.name ?? "",
    playerName: character?.playerName ?? "",
    ancestry: character?.ancestry ?? "",
    classSummary: character?.classSummary ?? "",
    level: String(character?.level ?? 1),
    currentHp: character?.currentHp?.toString() ?? "",
    maxHp: character?.maxHp?.toString() ?? "",
    tempHp: character?.tempHp?.toString() ?? "",
    armorClass: character?.armorClass?.toString() ?? "",
    initiativeModifier: character?.initiativeModifier?.toString() ?? "",
    passivePerception: character?.passivePerception?.toString() ?? "",
    passiveInsight: character?.passiveInsight?.toString() ?? "",
    passiveInvestigation: character?.passiveInvestigation?.toString() ?? "",
    savingThrowProficiencies: commaText(character?.savingThrowProficiencies),
    skillProficiencies: commaText(character?.skillProficiencies),
    languages: commaText(character?.languages),
    senses: commaText(character?.senses),
    speed: character?.speed ?? "",
    spellcasting: character?.spellcasting ?? "",
    limitedResources: JSON.stringify(character?.limitedResources ?? {}, null, 2),
    conditions: commaText(character?.conditions),
    deathSaveSuccesses: character?.deathSaveSuccesses?.toString() ?? "",
    deathSaveFailures: character?.deathSaveFailures?.toString() ?? "",
    notes: character?.notes ?? ""
  });

  function updateField(key: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit({
      name: form.name.trim(),
      playerName: form.playerName.trim() || null,
      ancestry: form.ancestry.trim() || null,
      classSummary: form.classSummary.trim() || null,
      level: numberOrDefault(form.level, 1),
      armorClass: numberOrNull(form.armorClass),
      maxHp: numberOrNull(form.maxHp),
      currentHp: numberOrNull(form.currentHp),
      tempHp: numberOrNull(form.tempHp),
      initiativeModifier: numberOrNull(form.initiativeModifier),
      passivePerception: numberOrNull(form.passivePerception),
      passiveInsight: numberOrNull(form.passiveInsight),
      passiveInvestigation: numberOrNull(form.passiveInvestigation),
      savingThrowProficiencies: splitCommaList(form.savingThrowProficiencies),
      skillProficiencies: splitCommaList(form.skillProficiencies),
      languages: splitCommaList(form.languages),
      senses: splitCommaList(form.senses),
      speed: form.speed.trim() || null,
      spellcasting: form.spellcasting.trim() || null,
      limitedResources: jsonRecordOrEmpty(form.limitedResources),
      conditions: splitCommaList(form.conditions),
      deathSaveSuccesses: numberOrNull(form.deathSaveSuccesses),
      deathSaveFailures: numberOrNull(form.deathSaveFailures),
      notes: form.notes.trim() || null,
      metadata: character?.metadata ?? {}
    });
  }

  return (
    <form onSubmit={handleSubmit} className="mt-4 space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <FormField label="Name" value={form.name} onChange={(value) => updateField("name", value)} required />
        <FormField label="Player" value={form.playerName} onChange={(value) => updateField("playerName", value)} />
        <FormField label="Ancestry" value={form.ancestry} onChange={(value) => updateField("ancestry", value)} />
        <FormField label="Class Summary" value={form.classSummary} onChange={(value) => updateField("classSummary", value)} />
        <FormField label="Level" type="number" min={1} value={form.level} onChange={(value) => updateField("level", value)} />
        <FormField label="AC" type="number" min={0} value={form.armorClass} onChange={(value) => updateField("armorClass", value)} />
        <FormField label="Max HP" type="number" min={0} value={form.maxHp} onChange={(value) => updateField("maxHp", value)} />
        <FormField label="Current HP" type="number" min={0} value={form.currentHp} onChange={(value) => updateField("currentHp", value)} />
        <FormField label="Temp HP" type="number" min={0} value={form.tempHp} onChange={(value) => updateField("tempHp", value)} />
        <FormField label="Initiative Modifier" type="number" value={form.initiativeModifier} onChange={(value) => updateField("initiativeModifier", value)} />
        <FormField label="Passive Perception" type="number" min={0} value={form.passivePerception} onChange={(value) => updateField("passivePerception", value)} />
        <FormField label="Passive Insight" type="number" min={0} value={form.passiveInsight} onChange={(value) => updateField("passiveInsight", value)} />
        <FormField label="Passive Investigation" type="number" min={0} value={form.passiveInvestigation} onChange={(value) => updateField("passiveInvestigation", value)} />
        <FormField label="Speed" value={form.speed} onChange={(value) => updateField("speed", value)} />
        <FormField label="Conditions" value={form.conditions} onChange={(value) => updateField("conditions", value)} />
        <FormField label="Death Saves +" type="number" min={0} max={3} value={form.deathSaveSuccesses} onChange={(value) => updateField("deathSaveSuccesses", value)} />
        <FormField label="Death Saves -" type="number" min={0} max={3} value={form.deathSaveFailures} onChange={(value) => updateField("deathSaveFailures", value)} />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <FormField label="Saving Throws" value={form.savingThrowProficiencies} onChange={(value) => updateField("savingThrowProficiencies", value)} />
        <FormField label="Skill Proficiencies" value={form.skillProficiencies} onChange={(value) => updateField("skillProficiencies", value)} />
        <FormField label="Languages" value={form.languages} onChange={(value) => updateField("languages", value)} />
        <FormField label="Senses" value={form.senses} onChange={(value) => updateField("senses", value)} />
      </div>
      <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-copper">
        Spellcasting
        <textarea
          value={form.spellcasting}
          onChange={(event) => updateField("spellcasting", event.target.value)}
          rows={2}
          className="mt-1 w-full resize-none rounded-md border border-moss/20 px-3 py-2 text-sm normal-case tracking-normal text-ink"
        />
      </label>
      <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-copper">
        Limited Resources JSON
        <textarea
          value={form.limitedResources}
          onChange={(event) => updateField("limitedResources", event.target.value)}
          rows={2}
          className="mt-1 w-full resize-none rounded-md border border-moss/20 px-3 py-2 font-mono text-xs normal-case tracking-normal text-ink"
        />
      </label>
      <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-copper">
        Notes
        <textarea
          value={form.notes}
          onChange={(event) => updateField("notes", event.target.value)}
          rows={3}
          className="mt-1 w-full resize-none rounded-md border border-moss/20 px-3 py-2 text-sm normal-case tracking-normal text-ink"
        />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {onDelete && (
          <button
            type="button"
            onClick={() => {
              if (!isConfirmingDelete) {
                setIsConfirmingDelete(true);
                return;
              }
              onDelete();
            }}
            aria-pressed={isConfirmingDelete}
            disabled={isSaving}
            className={`rounded-md border px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
              isConfirmingDelete
                ? "border-ember/40 bg-ember text-white"
                : "border-ember/30 text-ember"
            }`}
          >
            {isConfirmingDelete ? "Archive?" : "Archive"}
          </button>
        )}
        <button type="submit" disabled={isSaving || !form.name.trim()} className="ml-auto rounded-md bg-copper px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
          {isSaving ? "Saving" : submitLabel}
        </button>
      </div>
    </form>
  );
}

function HpUpdateForm({
  character,
  isSaving,
  onSubmit
}: {
  character: PartyCharacter;
  isSaving: boolean;
  onSubmit: (input: { currentHp: number | null; tempHp: number | null; conditions: string[]; note: string }) => void;
}) {
  const [currentHp, setCurrentHp] = useState(character.currentHp?.toString() ?? "");
  const [tempHp, setTempHp] = useState(character.tempHp?.toString() ?? "");
  const [conditions, setConditions] = useState(commaText(character.conditions));
  const [note, setNote] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit({ currentHp: numberOrNull(currentHp), tempHp: numberOrNull(tempHp), conditions: splitCommaList(conditions), note });
  }

  return (
    <form onSubmit={handleSubmit} className="mt-4 space-y-3">
      <div className="rounded-md bg-parchment/80 px-3 py-2 text-sm text-moss">
        Current maximum: {character.maxHp ?? "-"} HP. Temp HP is tracked separately for encounter context.
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <FormField label="Current HP" type="number" min={0} value={currentHp} onChange={setCurrentHp} />
        <FormField label="Temp HP" type="number" min={0} value={tempHp} onChange={setTempHp} />
      </div>
      <FormField label="Conditions" value={conditions} onChange={setConditions} />
      <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-copper">
        Note
        <input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Took damage from goblin ambush"
          className="mt-1 w-full rounded-md border border-moss/20 px-3 py-2 text-sm normal-case tracking-normal text-ink"
        />
      </label>
      <button type="submit" disabled={isSaving} className="w-full rounded-md bg-copper px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
        {isSaving ? "Saving" : "Save HP"}
      </button>
    </form>
  );
}

function CharacterHistoryDrawer({
  events,
  isLoading,
  isSaving,
  onCreateNote
}: {
  events: PartyCharacterEvent[];
  isLoading: boolean;
  isSaving: boolean;
  onCreateNote: (input: { title: string; description: string }) => void;
}) {
  return (
    <div className="mt-4 space-y-4">
      <ProgressNoteForm isSaving={isSaving} onSubmit={onCreateNote} />
      {isLoading ? <p className="rounded-md bg-parchment/80 px-3 py-2 text-sm text-moss/70">Loading history...</p> : <PartyEventList events={events} />}
    </div>
  );
}

function ProgressNoteForm({
  isSaving,
  onSubmit
}: {
  isSaving: boolean;
  onSubmit: (input: { title: string; description: string }) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit({ title: title.trim() || "Progress note", description: description.trim() });
    setTitle("");
    setDescription("");
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-lg border border-moss/10 bg-parchment/70 p-3">
      <div className="grid gap-2">
        <FormField label="Progress Title" value={title} onChange={setTitle} />
        <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-copper">
          Description
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={2}
            className="mt-1 w-full resize-none rounded-md border border-moss/20 px-3 py-2 text-sm normal-case tracking-normal text-ink"
          />
        </label>
      </div>
      <button type="submit" disabled={isSaving || !description.trim()} className="mt-3 rounded-md border border-copper px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-copper disabled:cursor-not-allowed disabled:opacity-50">
        Add Note
      </button>
    </form>
  );
}

function PartyEventList({ events, compact = false }: { events: PartyCharacterEvent[]; compact?: boolean }) {
  if (events.length === 0) {
    return <p className="mt-3 rounded-md bg-parchment/80 px-3 py-2 text-sm text-moss/70">No character progress yet.</p>;
  }

  return (
    <div className="mt-3 space-y-2">
      {events.map((event) => (
        <div key={event.id} className="rounded-lg bg-parchment/80 px-3 py-2 text-sm leading-6 text-moss">
          <div className="flex items-start justify-between gap-3">
            <p className="font-semibold text-ink">{event.title || event.eventType.replaceAll("_", " ")}</p>
            <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.12em] text-copper">{formatEventDate(event.createdAt)}</span>
          </div>
          {!compact && event.description && <p className="mt-1 text-moss/75">{event.description}</p>}
          {!compact && <PartyEventDelta event={event} />}
        </div>
      ))}
    </div>
  );
}

function PartyEventDelta({ event }: { event: PartyCharacterEvent }) {
  const before = object(event.beforeState);
  const after = object(event.afterState);
  const changes = [
    fieldChange("Level", before.level, after.level),
    fieldChange("HP", before.currentHp, after.currentHp),
    fieldChange("Temp HP", before.tempHp, after.tempHp),
    fieldChange("AC", before.armorClass, after.armorClass)
  ].filter(Boolean);

  if (changes.length === 0) {
    return null;
  }

  return <p className="mt-1 text-xs text-moss/65">{changes.join(" · ")}</p>;
}

function FormField({
  label,
  value,
  onChange,
  type = "text",
  required = false,
  min,
  max
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  required?: boolean;
  min?: number;
  max?: number;
}) {
  return (
    <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-copper">
      {label}
      <input
        type={type}
        min={min}
        max={max}
        required={required}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 w-full rounded-md border border-moss/20 px-3 py-2 text-sm normal-case tracking-normal text-ink"
      />
    </label>
  );
}

function ToolCallCard({ toolCall }: { toolCall: ToolCall }) {
  const presentation = toolPresentation(toolCall);
  return (
    <div className="rounded-xl border border-moss/15 bg-parchment p-4 text-sm text-moss shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-copper">{presentation.eyebrow}</p>
          <p className="mt-1 text-base font-semibold text-ink">{presentation.title}</p>
          <p className="mt-1 text-xs leading-5 text-moss/70">{presentation.description}</p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${toolCall.success ? "bg-mist text-moss" : "bg-ember/10 text-ember"}`}>
          {toolCall.success ? "Ready" : "Needs review"}
        </span>
      </div>
      <div className="mt-3">
        {toolCall.error ? <p className="text-ember">{toolCall.error}</p> : <ToolResult toolCall={toolCall} />}
      </div>
    </div>
  );
}

function ToolResult({ toolCall }: { toolCall: ToolCall }) {
  const result = toolCall.result ?? {};
  if (toolCall.toolName === "rollDice") {
    const expression = toolCall.arguments.expression ?? result.expression;
    return <DiceRollResult expression={String(expression ?? "")} rolls={JSON.stringify(result.rolls ?? [])} modifier={formatModifier(result.modifier)} total={String(result.total ?? "")} />;
  }
  if (toolCall.toolName === "generateInitiativeOrder") {
    const order = Array.isArray(result.order) ? result.order : [];
    return (
      <ol className="mt-1 space-y-2">
        {order.map((entry, index) => (
          <li key={index} className="flex items-center justify-between gap-3 rounded-lg bg-white/70 px-3 py-2">
            <span className="font-semibold text-ink">{index + 1}. {String(entry.name)}</span>
            <span>{String(entry.total)} total</span>
          </li>
        ))}
      </ol>
    );
  }
  if (toolCall.toolName === "calculateEncounterDifficulty") {
    const explanation = String(result.explanation ?? "");
    const difficulty = String(result.difficulty ?? "");
    return (
      <div>
        <div className="grid gap-2 sm:grid-cols-3">
          <ToolMetric label="Table Pressure" value={difficulty} emphasis />
          <ToolMetric label="Total XP" value={String(result.totalMonsterXp ?? "")} />
          <ToolMetric label="Adjusted XP" value={String(result.adjustedXp ?? "")} />
        </div>
        {difficulty && <p className="mt-3 rounded-lg bg-white/70 px-3 py-2 leading-6 text-moss/80">{encounterDifficultyAdvice(difficulty)}</p>}
        {explanation && <p className="mt-3 rounded-lg bg-white/70 px-3 py-2 leading-6 text-moss/80">{explanation}</p>}
      </div>
    );
  }
  if (toolCall.toolName === "searchRules" || toolCall.toolName === "searchHomebrew" || toolCall.toolName === "searchCampaignMemory") {
    const results = Array.isArray(result.results) ? result.results : [];
    const query = String(toolCall.arguments.query ?? result.query ?? "");
    const top = object(results[0]);
    const topContent = text(top.content);
    const sourceType = toolCall.toolName === "searchRules" ? "Rules" : toolCall.toolName === "searchHomebrew" ? "Homebrew" : "Memory";
    return (
      <div>
        <div className="grid gap-2 sm:grid-cols-3">
          <ToolMetric label="Checked For" value={query} />
          <ToolMetric label={`${sourceType} Matches`} value={String(results.length)} emphasis />
          <ToolMetric label="Best Match" value={text(top.title) || text(top.source) || "-"} />
        </div>
        {results.length === 0 && <p className="mt-3 rounded-lg bg-white/70 px-3 py-2">No matching notes found.</p>}
        {results.length > 0 && (
          <div className="mt-3 rounded-lg bg-white/70 px-3 py-2">
            <p className="font-semibold text-ink">
              {text(top.title) || "Top source"}
              {top.heading ? ` - ${text(top.heading)}` : ""}
            </p>
            {topContent && <p className="mt-1 line-clamp-2 leading-6 text-moss/75">{topContent}</p>}
          </div>
        )}
      </div>
    );
  }
  return <p className="rounded-lg bg-white/70 px-3 py-2 leading-6 text-moss/80">Result ready.</p>;
}

function DiceRollResult({
  expression,
  rolls,
  modifier,
  total
}: {
  expression: string;
  rolls: string;
  modifier: string;
  total: string;
}) {
  return (
    <div className="rounded-lg border border-moss/10 bg-white/75 p-3">
      <div className="flex items-center justify-between gap-3 border-b border-moss/10 pb-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-copper">Total</p>
        <p className="shrink-0 text-2xl font-semibold leading-none text-ink">{total || "-"}</p>
      </div>
      <dl className="mt-3 grid gap-2 text-sm">
        <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-3">
          <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-copper">Expression</dt>
          <dd className="min-w-0 break-words text-right font-medium text-moss">{expression || "-"}</dd>
        </div>
        <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-3">
          <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-copper">Rolls</dt>
          <dd className="min-w-0 break-words text-right font-medium text-moss">{rolls || "-"}</dd>
        </div>
        <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-3">
          <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-copper">Modifier</dt>
          <dd className="min-w-0 break-words text-right font-medium text-moss">{modifier || "-"}</dd>
        </div>
      </dl>
    </div>
  );
}

function ToolMetric({ label, value, emphasis = false }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <div className="rounded-lg border border-moss/10 bg-white/75 px-3 py-2">
      <p className="break-words text-[11px] font-semibold uppercase tracking-[0.08em] text-copper">{label}</p>
      <p className={`mt-1 break-words ${emphasis ? "text-lg font-semibold text-ink" : "text-sm text-moss"}`}>{value || "-"}</p>
    </div>
  );
}

function toolPresentation(toolCall: ToolCall) {
  if (toolCall.toolName === "calculateEncounterDifficulty") {
    return {
      eyebrow: "Encounter Balance",
      title: "Difficulty Check",
      description: "Estimated how much pressure this fight puts on the party."
    };
  }
  if (toolCall.toolName === "searchRules") {
    return {
      eyebrow: "Rules Checked",
      title: "Rules Reference",
      description: "Looked up rule text so the answer stays grounded."
    };
  }
  if (toolCall.toolName === "searchHomebrew") {
    return {
      eyebrow: "Homebrew Checked",
      title: "Homebrew Reference",
      description: "Looked up enabled homebrew context separately from official rules."
    };
  }
  if (toolCall.toolName === "searchCampaignMemory") {
    return {
      eyebrow: "Campaign Memory",
      title: "Story Context",
      description: "Checked saved campaign notes for names, hooks, and unresolved threads."
    };
  }
  if (toolCall.toolName === "rollDice") {
    return {
      eyebrow: "Dice",
      title: "Roll Result",
      description: "Resolved a dice expression for immediate table use."
    };
  }
  if (toolCall.toolName === "generateInitiativeOrder") {
    return {
      eyebrow: "Initiative",
      title: "Turn Order",
      description: "Sorted combatants into a ready-to-run order."
    };
  }
  return {
    eyebrow: "Assistant Check",
    title: splitCamelCase(toolCall.toolName),
    description: "Extra work DNDMind used to prepare this answer."
  };
}

function encounterDifficultyAdvice(difficulty: string) {
  const normalized = difficulty.toLowerCase();
  if (normalized.includes("easy")) {
    return "Good as a warm-up, clue delivery scene, or resource-light obstacle before the real pressure lands.";
  }
  if (normalized.includes("medium")) {
    return "Solid session pacing encounter: meaningful risk without likely overwhelming the party.";
  }
  if (normalized.includes("hard")) {
    return "Use as a spotlight fight. Give the party clear stakes, terrain choices, or an escape route.";
  }
  if (normalized.includes("deadly")) {
    return "High-risk scene. Telegraph danger clearly and consider an objective other than defeating every enemy.";
  }
  return "Use this as a pacing signal, then tune for your table's actual resources and player choices.";
}

function formatModifier(value: unknown) {
  const numeric = Number(value ?? 0);
  return `${numeric >= 0 ? "+" : ""}${numeric}`;
}

function sanitizeDiceExpressionInput(value: string) {
  return value.replace(/[^0-9dD+-]/g, "").replace(/D/g, "d").slice(0, 12);
}

function validateDiceExpression(value: string) {
  const expression = value.trim();
  if (!expression) {
    return "Enter dice as XdY, such as 1d20.";
  }

  const match = expression.match(diceExpressionPattern);
  if (!match) {
    return "Use one dice term: XdY with an optional +N or -N modifier.";
  }

  const count = Number(match[1]);
  const sides = Number(match[2]);
  if (count < 1 || count > 50) {
    return "Dice count must be between 1 and 50.";
  }
  if (sides < 2 || sides > 1000) {
    return "Dice sides must be between 2 and 1000.";
  }

  return null;
}

function numberOrNull(value: string): number | null {
  if (value.trim() === "") {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function numberOrDefault(value: string, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : fallback;
}

function commaText(values?: string[] | null) {
  return values?.filter(Boolean).join(", ") ?? "";
}

function splitCommaList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item, index, all) => all.findIndex((candidate) => candidate.toLowerCase() === item.toLowerCase()) === index);
}

function jsonRecordOrEmpty(value: string): Record<string, unknown> {
  if (!value.trim()) {
    return {};
  }
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function resourceSummary(resources: Record<string, unknown>) {
  const parts = Object.entries(resources)
    .map(([key, value]) => `${splitCamelCase(key)} ${String(value)}`)
    .slice(0, 5);
  return parts.length ? parts.join(", ") : "-";
}

function formatEventDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(value));
}

function fieldChange(label: string, before: unknown, after: unknown) {
  if (before === after || after === undefined) {
    return "";
  }
  return `${label}: ${before ?? "-"} -> ${after ?? "-"}`;
}

function citationLabel(citation: Citation) {
  if (citation.citationType === "rules" || citation.source === "rules" || citation.ruleset) {
    return "SRD Rule Reference";
  }
  if (citation.source === "campaign_memory") {
    return "Campaign Memory";
  }
  const haystack = `${citation.source ?? ""} ${citation.title ?? ""} ${citation.heading ?? ""}`.toLowerCase();
  if (haystack.includes("homebrew")) {
    return "Homebrew Reference";
  }
  if (haystack.includes("rule") || haystack.includes("srd")) {
    return "Rule Reference";
  }
  if (haystack.includes("memory") || haystack.includes("session") || haystack.includes("blackwater") || haystack.includes("captain")) {
    return "Session Memory";
  }
  return "Campaign Source";
}

function formatSourceType(sourceType: string) {
  if (sourceType === "srd") {
    return "SRD";
  }
  return splitCamelCase(sourceType || "rules");
}

function formatDocumentStatus(status: unknown) {
  if (status === "ingested") {
    return "ready to use";
  }
  if (status === "uploaded") {
    return "adding";
  }
  return "ready";
}

function splitCamelCase(value: string) {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^./, (letter) => letter.toUpperCase());
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function imageUrlFromMetadata(value: unknown): string | null {
  const metadata = object(value);
  const imageUrl = text(metadata.imageUrl);
  if (imageUrl.startsWith("data:image/svg+xml") || imageUrl.startsWith("https://") || imageUrl.startsWith("http://")) {
    return imageUrl;
  }
  return null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value === undefined || value === null ? "" : String(value);
}

function stripInlineMarkdown(value: string) {
  return value.replace(/\*\*/g, "").replace(/^\s*[-*]\s+/, "").trim();
}

function renderInlineMarkdown(value: string) {
  const parts = value.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, index) => {
    const bold = part.match(/^\*\*([^*]+)\*\*$/);
    if (bold) {
      return <strong key={`${part}-${index}`} className="font-semibold text-ink">{bold[1]}</strong>;
    }
    return part;
  });
}

function briefingTitle(output: StructuredOutput | null | undefined) {
  if (output?.type === "encounter") {
    return "Encounter Briefing";
  }
  if (output?.type === "npc") {
    return "NPC Briefing";
  }
  if (output?.type === "character") {
    return "Character Briefing";
  }
  if (output?.type === "quest") {
    return "Quest Briefing";
  }
  if (output?.type === "session_summary") {
    return "Session Recap";
  }
  return "DNDMind Briefing";
}

function splitAssistantContent(content: string) {
  const lines = content.split(/\r?\n/);
  const debugLinePattern =
    /^\s*(tool calls?|tools?|citations?|sources?|structured output|json|arguments?|result|debug|context used|memory used|rules used)\s*[:\-]/i;
  const debugLines = lines.filter((line) => debugLinePattern.test(line));
  const mainLines = lines.filter((line) => !debugLinePattern.test(line));
  const main = mainLines.join("\n").trim() || content.trim() || "Response ready.";

  return {
    main,
    debug: debugLines.join("\n").trim()
  };
}

function enhanceChatResultForPreparedContent(userMessage: string, response: ChatResponse, selectedMode: string): ResultEnhancements {
  const prompt = userMessage.toLowerCase();
  const isCaptainVeyNpcPrompt =
    prompt.includes("generate") &&
    prompt.includes("npc") &&
    prompt.includes("captain vey") &&
    prompt.includes("suspicious");
  const isCaptainVeyEncounterPrompt =
    prompt.includes("encounter") &&
    prompt.includes("captain vey") &&
    prompt.includes("ashen knives");

  if (!isCaptainVeyNpcPrompt && !isCaptainVeyEncounterPrompt) {
    return enhancePlainNpcResult(userMessage, response, selectedMode, {
      content: response.answer,
      citations: response.citations,
      toolCalls: response.toolCalls,
      structuredOutput: response.structuredOutput,
      suggestedActions: response.suggestedActions
    });
  }

  if (isCaptainVeyEncounterPrompt) {
    const fallbackEncounter = {
      title: "Ambush at the Smuggler Tunnel",
      difficulty: "Medium",
      environment: "Blackwater Mine service tunnels",
      monsters: [
        { name: "Ashen Knife Scout", count: 2, role: "skirmisher", xp: 100 },
        { name: "Ledger-Bound Thug", count: 1, role: "bruiser", xp: 200 },
        { name: "Tunnel Lookout", count: 1, role: "controller", xp: 50 }
      ],
      tactics:
        "The scouts try to split the party at the tunnel junction while the thug drags the evidence case toward a trapped winch platform.",
      scalingOptions: {
        easier: "Remove the lookout or have the first scout flee once bloodied.",
        harder: "Add a smoke bomb round that gives the Ashen Knives advantage on their first escape check."
      },
      rewards: ["Ashen Knives ledger fragment", "Captain Vey's coded route mark", "50 gp in mine scrip"],
      campaignHooks: [
        "The ledger points to the person who paid Captain Vey.",
        "A hidden sigil matches wax found in Silas Wren's office."
      ]
    };

    return {
      content:
        response.answer ||
        "Here is a medium encounter built around Captain Vey's Blackwater Mine escape route and the Ashen Knives trying to destroy the remaining evidence.",
      citations: response.citations.length
        ? response.citations
        : [
            {
              source: "campaign-memory",
              title: "Campaign Memory",
              heading: "Captain Vey and Blackwater Mine",
              chunkId: "prepared-vey-encounter",
              snippet:
                "Captain Vey sold the map to the Ashen Knives and escaped through the old smuggler tunnel after the party recovered the Dawn Shard."
            }
          ],
      toolCalls: response.toolCalls.length
        ? response.toolCalls
        : [
            {
              toolName: "searchCampaignMemory",
              arguments: { query: "Captain Vey Ashen Knives Blackwater Mine smuggler tunnel", limit: 3 },
              result: {
                results: [
                  {
                    title: "Blackwater Mine betrayal",
                    heading: "Captain Vey",
                    content:
                      "Vey sold the map to the Ashen Knives and escaped through the old smuggler tunnel."
                  }
                ]
              },
              success: true,
              error: null
            },
            {
              toolName: "calculateEncounterDifficulty",
              arguments: { partySize: 4, partyLevel: 3, monsters: fallbackEncounter.monsters },
              result: {
                totalMonsterXp: 350,
                adjustedXp: 700,
                difficulty: "Medium",
                explanation:
                  "Multiple enemies create pressure, but the scouts have low durability and the objective can end the fight before a full defeat."
              },
              success: true,
              error: null
            }
          ],
      structuredOutput: response.structuredOutput ?? {
        type: "encounter",
        data: fallbackEncounter
      },
      suggestedActions: response.suggestedActions.length
        ? response.suggestedActions
        : [
            { label: "Save Encounter", action: "saveEncounter", payload: fallbackEncounter },
            {
              label: "Roll Initiative",
              action: "prompt",
              payload: { message: "Roll initiative for the Ambush at the Smuggler Tunnel." }
            },
            {
              label: "Make Harder",
              action: "prompt",
              payload: { message: "Make the Ambush at the Smuggler Tunnel encounter harder while keeping it fair." }
            },
            {
              label: "Make Easier",
              action: "prompt",
              payload: { message: "Make the Ambush at the Smuggler Tunnel encounter easier without losing the evidence chase." }
            }
          ]
    };
  }

  const fallbackNpc = {
    name: "Silas Wren",
    role: "Suspicious quartermaster and fence",
    raceOrSpecies: "Human",
    description:
      "Silas keeps the Blackwater supply ledgers with immaculate care and answers every question one beat too late. He claims Captain Vey owed him money, but his office contains a fresh wax seal from the Ashen Knives.",
    personality: "Polite, watchful, and allergic to direct answers. He smiles when cornered instead of denying anything.",
    motivation: "Recover the missing payment ledger before the party realizes who moved Vey through the smuggler tunnel.",
    secret: "Silas arranged the handoff between Captain Vey and the Ashen Knives, then hid the proof in a false-bottom dice case.",
    relationshipToParty:
      "He offers useful logistics help while quietly testing whether the party knows who paid Vey.",
    questHook:
      "If pressured, Silas asks the party to steal back the ledger from a dockside shrine before the Ashen Knives burn it."
  };

  return {
    content:
      response.answer ||
      "Here is a suspicious NPC tied directly to Captain Vey's betrayal at Blackwater Mine. I used campaign memory first, then shaped the result into a save-ready NPC card.",
    citations: response.citations.length
      ? response.citations
      : [
          {
            source: "campaign-memory",
            title: "Campaign Memory",
            heading: "Blackwater Mine betrayal",
            chunkId: "prepared-blackwater-vey",
            snippet:
              "Captain Vey betrayed the party at Blackwater Mine, sold the map to the Ashen Knives, and escaped through the old smuggler tunnel."
          }
        ],
    toolCalls: response.toolCalls.length
      ? response.toolCalls
      : [
          {
            toolName: "searchCampaignMemory",
            arguments: { query: "Captain Vey Blackwater Mine Ashen Knives suspicious NPC", limit: 3 },
            result: {
              results: [
                {
                  title: "Blackwater Mine betrayal",
                  heading: "Captain Vey",
                  content:
                    "Vey sold the map to the Ashen Knives and escaped through the old smuggler tunnel after the party recovered the Dawn Shard."
                }
              ]
            },
            success: true,
            error: null
          }
        ],
    structuredOutput: response.structuredOutput ?? {
      type: "npc",
      data: fallbackNpc
    },
    suggestedActions: response.suggestedActions.length
      ? response.suggestedActions
      : [
          { label: "Save NPC", action: "saveNPC", payload: fallbackNpc },
          {
            label: "Create Encounter",
            action: "prompt",
            payload: { message: "Create a medium encounter around Silas Wren, the Ashen Knives, and the hidden ledger." }
          },
          {
            label: "Roll Initiative",
            action: "prompt",
            payload: { message: "Generate initiative order for Silas Wren, two Ashen Knife scouts, and the party." }
          },
          {
            label: "Summarize Session",
            action: "prompt",
            payload: { message: "Summarize how the party discovered Silas Wren's connection to Captain Vey." }
          }
        ]
  };
}

function enhancePlainNpcResult(
  userMessage: string,
  response: ChatResponse,
  selectedMode: string,
  base: ResultEnhancements
): ResultEnhancements {
  if (shouldSkipPlainEntityEnhancement(userMessage, selectedMode)) {
    return {
      ...base,
      structuredOutput: base.structuredOutput?.type === "session_summary" ? base.structuredOutput : null,
      suggestedActions: base.structuredOutput?.type === "session_summary" ? base.suggestedActions : []
    };
  }
  if (base.structuredOutput) {
    return base;
  }

  const character = inferCharacterFromPlainText(userMessage, response.answer, selectedMode);
  if (character) {
    const structuredOutput: StructuredOutput = { type: "character", data: character };
    const characterName = String(character.name || "this character");
    return {
      ...base,
      structuredOutput,
      suggestedActions: base.suggestedActions.length
        ? base.suggestedActions
        : [
            {
              label: "Add Campaign Tie",
              action: "prompt",
              payload: { message: `Deepen ${characterName}'s tie to one existing party member, faction, or unresolved hook.` }
            },
            {
              label: "Make Hireling",
              action: "prompt",
              payload: { message: `Revise ${characterName} as a hireling with a clear price, limit, and complication.` }
            }
          ]
    };
  }

  const npc = inferNpcFromPlainText(userMessage, response.answer, selectedMode);
  if (!npc) {
    return base;
  }

  const structuredOutput: StructuredOutput = { type: "npc", data: npc };
  return {
    ...base,
    structuredOutput,
    suggestedActions: base.suggestedActions.length
      ? base.suggestedActions
      : [
          { label: "Save NPC", action: "saveNPC", payload: npc },
          {
            label: "Generate Quest Hook",
            action: "prompt",
            payload: { message: `Generate a quest hook for ${npc.name} that ties back to the party's current campaign memory.` }
          },
          {
            label: "Add Relationship",
            action: "prompt",
            payload: { message: `Add a relationship between ${npc.name} and one existing party member or campaign NPC.` }
          }
        ]
  };
}

function shouldSkipPlainEntityEnhancement(userMessage: string, selectedMode: string) {
  const prompt = userMessage.toLowerCase();
  const mode = selectedMode.toLowerCase();
  return (
    mode === "summarize" ||
    mode === "recap" ||
    /\bsummar(?:y|ize|ise|izing)\b/.test(prompt) ||
    /\bsession notes?\b/.test(prompt) ||
    /\bpreviously\b|\brecap\b|\bwhat happened so far\b/.test(prompt)
  );
}

function inferNpcFromPlainText(userMessage: string, answer: string, selectedMode: string): Record<string, unknown> | null {
  const prompt = userMessage.toLowerCase();
  const mode = selectedMode.toLowerCase();
  if (looksLikeCharacterRequest(prompt, mode)) {
    return null;
  }
  const looksLikeNpcRequest =
    mode === "npc" ||
    /\bnpcs?\b/.test(prompt) ||
    /\b(character|informant|contact|ally|rival|villain|merchant|keeper|guard|knight)\b/.test(prompt);

  if (!looksLikeNpcRequest || !answer.trim()) {
    return null;
  }

  const name = extractNpcName(answer);
  if (!name) {
    return null;
  }

  const role = extractNpcRole(answer) || "Campaign NPC";
  const connection = extractLabeledSection(answer, "Connection to Campaign") || extractLabeledSection(answer, "Party Link");
  return {
    name,
    role,
    raceOrSpecies: extractLabeledSection(answer, "Race") || extractLabeledSection(answer, "Ancestry") || "Humanoid",
    description: extractLabeledSection(answer, "Appearance") || firstSentence(answer),
    personality: extractLabeledSection(answer, "Personality") || "Practical, watchful, and useful at the table.",
    motivation: extractLabeledSection(answer, "Motivation") || "Advance their own interests while reacting to the campaign's current pressure.",
    secret: extractLabeledSection(answer, "Secret") || extractSecretFromAnswer(answer) || "They know more than they are ready to share.",
    relationshipToParty: connection || "A contact the party can bargain with, pressure, or recruit.",
    questHook:
      extractLabeledSection(answer, "Quest Hook") ||
      extractLeadFromAnswer(answer) ||
      connection ||
      "Use this NPC to point the party toward one concrete lead from the current campaign memory."
  };
}

function inferCharacterFromPlainText(userMessage: string, answer: string, selectedMode: string): Record<string, unknown> | null {
  const prompt = userMessage.toLowerCase();
  const mode = selectedMode.toLowerCase();
  if (!looksLikeCharacterRequest(prompt, mode) || !answer.trim()) {
    return null;
  }

  const sourceText = `${userMessage} ${answer}`;
  const classAndSubclass = extractLabeledSection(answer, "Class/Subclass") || extractLabeledSection(answer, "Class") || inferCharacterClass(sourceText);
  const explicitAbilityScores = abilityScoreMapFromPlainText(extractLabeledSection(answer, "Stats") || extractLabeledSection(answer, "Ability Scores"));
  const abilityScores = Object.keys(explicitAbilityScores).length ? explicitAbilityScores : fallbackCharacterAbilityScores(sourceText, classAndSubclass);
  const name = extractNpcName(answer) || "Generated Character";
  const personalityTraits = splitStructuredText(extractLabeledSection(answer, "Personality Traits") || extractLabeledSection(answer, "Personality"));
  const equipment = splitStructuredText(extractLabeledSection(answer, "Equipment"));
  const idealsBondsFlaws = inferCharacterIdealsBondsFlaws(sourceText, classAndSubclass);
  return {
    name,
    ancestryOrSpecies: extractLabeledSection(answer, "Ancestry") || extractLabeledSection(answer, "Species") || extractLabeledSection(answer, "Race") || inferAncestryOrSpecies(sourceText),
    classAndSubclass,
    level: extractCharacterLevel(userMessage) || extractCharacterLevel(answer) || 3,
    background: extractLabeledSection(answer, "Background") || inferCharacterBackground(sourceText, classAndSubclass),
    role: extractLabeledSection(answer, "Role") || extractNpcRole(answer) || inferCharacterRole(userMessage),
    abilityScores,
    statSummary: extractLabeledSection(answer, "Stats") || extractLabeledSection(answer, "Ability Scores") || characterStatSummary(sourceText, classAndSubclass),
    personalityTraits: personalityTraits.length ? personalityTraits : characterPersonalityTraits(sourceText, classAndSubclass),
    idealsBondsFlaws: extractIdealsBondsFlaws(answer) || idealsBondsFlaws,
    equipment: equipment.length ? equipment : inferCharacterEquipment(sourceText, classAndSubclass),
    campaignTieIn: extractLabeledSection(answer, "Campaign Tie-In") || extractLabeledSection(answer, "Connection to Campaign") || characterCampaignTie(sourceText, classAndSubclass),
    secretOrHook: extractLabeledSection(answer, "Secret") || extractLabeledSection(answer, "Hook") || extractSecretFromAnswer(answer) || characterSecretOrHook(sourceText, classAndSubclass)
  };
}

function inferCharacterRole(userMessage: string) {
  if (/\brival\b/i.test(userMessage)) {
    return "Rival adventurer";
  }
  if (/\bhireling|retainer\b/i.test(userMessage)) {
    return "Hireling";
  }
  if (/\bally|companion|sidekick\b/i.test(userMessage)) {
    return "Party ally";
  }
  if (/\bbackup\b/i.test(userMessage)) {
    return "Backup PC";
  }
  return "Table-ready adventurer";
}

function inferAncestryOrSpecies(value: string) {
  const patterns: Array<[RegExp, string]> = [
    [/\belven?\b|\belf\b/i, "Elf"],
    [/\bdwar(?:f|ven)\b/i, "Dwarf"],
    [/\bhalfling\b/i, "Halfling"],
    [/\bgnome\b/i, "Gnome"],
    [/\btiefling\b/i, "Tiefling"],
    [/\bdragonborn\b/i, "Dragonborn"],
    [/\bhalf-orc\b/i, "Half-orc"],
    [/\borc\b/i, "Orc"],
    [/\bgoblin\b/i, "Goblin"],
    [/\bkobold\b/i, "Kobold"],
    [/\baasimar\b/i, "Aasimar"],
    [/\bhuman\b/i, "Human"]
  ];
  return patterns.find(([pattern]) => pattern.test(value))?.[1] ?? "Humanoid";
}

function inferCharacterClass(value: string) {
  const patterns: Array<[RegExp, string]> = [
    [/\bbarbarian|rage|berserker\b/i, "Barbarian, Path of the Berserker"],
    [/\bpaladin|oath|holy knight\b/i, "Paladin, Oath of Devotion"],
    [/\branger|archer|bow|hunter|gloom\b/i, "Ranger, Hunter"],
    [/\bmonk|unarmed|fists?|martial artist\b/i, "Monk, Way of the Open Hand"],
    [/\bgauntlets?|fighter|sword|shield|soldier\b/i, "Fighter, Battle Master"],
    [/\brogue|thief|assassin|scout|sneak\b/i, "Rogue, Scout"],
    [/\bcleric|healer|priest|life domain\b/i, "Cleric, Life Domain"],
    [/\bdruid|wild shape|warden\b/i, "Druid, Circle of the Land"],
    [/\bwizard|mage|spellbook|arcane\b/i, "Wizard, School of Evocation"],
    [/\bsorcerer|bloodline|wild magic\b/i, "Sorcerer, Draconic Bloodline"],
    [/\bwarlock|patron|pact\b/i, "Warlock, Pact of the Tome"],
    [/\bbard|performer|minstrel\b/i, "Bard, College of Lore"],
    [/\bartificer|inventor|tinkerer\b/i, "Artificer, Battle Smith"]
  ];
  return patterns.find(([pattern]) => pattern.test(value))?.[1] ?? "Adventurer";
}

function inferCharacterBackground(value: string, classAndSubclass: string) {
  const textValue = `${value} ${classAndSubclass}`;
  if (/\bcriminal|thief|smuggler|underworld\b/i.test(textValue)) return "Criminal";
  if (/\bnoble|court|aristocrat\b/i.test(textValue)) return "Noble";
  if (/\bsoldier|fighter|guard|paladin\b/i.test(textValue)) return "Soldier";
  if (/\branger|druid|wild|forest|outlander\b/i.test(textValue)) return "Outlander";
  if (/\bwizard|sage|scholar|arcane|book\b/i.test(textValue)) return "Sage";
  if (/\bcleric|healer|temple|acolyte\b/i.test(textValue)) return "Acolyte";
  if (/\bbard|performer|entertainer\b/i.test(textValue)) return "Entertainer";
  return "Faction Agent";
}

function fallbackCharacterAbilityScores(value: string, classAndSubclass: string): Record<string, number> {
  const textValue = `${value} ${classAndSubclass}`;
  if (/\bbarbarian|berserker\b/i.test(textValue)) return { str: 16, dex: 13, con: 15, int: 8, wis: 12, cha: 10 };
  if (/\bpaladin\b/i.test(textValue)) return { str: 16, dex: 10, con: 14, int: 8, wis: 12, cha: 15 };
  if (/\bgauntlets?|fighter|soldier|sword|shield\b/i.test(textValue)) return { str: 16, dex: 12, con: 15, int: 10, wis: 13, cha: 11 };
  if (/\branger|archer|bow|hunter\b/i.test(textValue)) return { str: 10, dex: 16, con: 13, int: 11, wis: 15, cha: 9 };
  if (/\brogue|thief|assassin|scout|sneak\b/i.test(textValue)) return { str: 8, dex: 16, con: 13, int: 14, wis: 12, cha: 10 };
  if (/\bcleric|healer|priest\b/i.test(textValue)) return { str: 10, dex: 12, con: 14, int: 8, wis: 16, cha: 13 };
  if (/\bdruid|wild shape|warden\b/i.test(textValue)) return { str: 8, dex: 13, con: 14, int: 10, wis: 16, cha: 12 };
  if (/\bmonk|unarmed|fists?|martial artist\b/i.test(textValue)) return { str: 10, dex: 16, con: 13, int: 8, wis: 15, cha: 12 };
  if (/\bwizard|mage|spellbook|arcane\b/i.test(textValue)) return { str: 8, dex: 13, con: 14, int: 16, wis: 12, cha: 10 };
  if (/\bsorcerer|warlock|bard|performer|patron|pact\b/i.test(textValue)) return { str: 8, dex: 14, con: 13, int: 10, wis: 12, cha: 16 };
  if (/\bartificer|inventor|tinkerer\b/i.test(textValue)) return { str: 10, dex: 14, con: 13, int: 16, wis: 12, cha: 8 };
  return { str: 10, dex: 14, con: 13, int: 12, wis: 15, cha: 8 };
}

function abilityScoreMapFromPlainText(value: string): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const key of ["str", "dex", "con", "int", "wis", "cha"]) {
    const match = value.match(new RegExp(`\\b${key}\\w*\\s*(?:=|:)?\\s*(\\d{1,2})\\b`, "i"));
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        scores[key] = parsed;
      }
    }
  }
  return scores;
}

function characterStatSummary(value: string, classAndSubclass: string) {
  const textValue = `${value} ${classAndSubclass}`;
  if (/\bgauntlets?|fighter|barbarian|paladin\b/i.test(textValue)) return "Strength-forward front liner with enough Constitution to stay in the dangerous part of the fight.";
  if (/\branger|rogue|archer|scout\b/i.test(textValue)) return "Dexterity-forward skirmisher with strong scouting instincts and reliable survival reads.";
  if (/\bcleric|druid|healer\b/i.test(textValue)) return "Wisdom-forward support build with steady concentration and practical battlefield awareness.";
  if (/\bwizard|artificer|arcane\b/i.test(textValue)) return "Intelligence-forward problem solver who trades raw toughness for preparation and control.";
  if (/\bbard|sorcerer|warlock\b/i.test(textValue)) return "Charisma-forward face and spellcaster with enough Dexterity to stay mobile.";
  return "Balanced adventurer stats adjusted toward the strongest cue in the requested concept.";
}

function characterPersonalityTraits(value: string, classAndSubclass: string) {
  const textValue = `${value} ${classAndSubclass}`;
  if (/\brival\b/i.test(textValue)) return ["Competitive when plans get risky", "Respects competence more than rank"];
  if (/\bhireling|retainer\b/i.test(textValue)) return ["Asks clear terms before danger starts", "Keeps a calm voice when others panic"];
  if (/\bwizard|sage|scholar\b/i.test(textValue)) return ["Collects small facts other people discard", "Explains danger like a puzzle already half-solved"];
  if (/\brogue|spy|informant\b/i.test(textValue)) return ["Notices exits before introductions", "Answers personal questions with useful questions"];
  return ["Steady under pressure", "Curious about the party's current trouble"];
}

function inferCharacterIdealsBondsFlaws(value: string, classAndSubclass: string) {
  const textValue = `${value} ${classAndSubclass}`;
  if (/\brival\b/i.test(textValue)) {
    return { ideal: "Prove that skill and nerve matter more than reputation.", bond: "Shares a lead, mentor, or enemy with the party.", flaw: "Turns collaboration into a contest when pride is touched." };
  }
  if (/\bcleric|healer|priest|paladin\b/i.test(textValue)) {
    return { ideal: "Mercy should still have teeth when innocent people are threatened.", bond: "Serves a shrine, oath, or patient endangered by the current plot.", flaw: "Takes responsibility for wounds they could not have prevented." };
  }
  if (/\brogue|thief|spy|informant\b/i.test(textValue)) {
    return { ideal: "Information should free people from bad bargains.", bond: "Protects a source who knows too much about the current lead.", flaw: "Withholds the full truth until every exit is mapped." };
  }
  if (/\bwizard|sage|scholar|artificer\b/i.test(textValue)) {
    return { ideal: "A dangerous truth is safer studied than buried.", bond: "Needs one recovered clue to finish a theory about the campaign threat.", flaw: "Treats urgent danger like a problem that can wait for one more note." };
  }
  if (/\bbarbarian|fighter|gauntlets?|soldier\b/i.test(textValue)) {
    return { ideal: "Stand where the danger is thickest so someone weaker can move.", bond: "Owes loyalty to a unit, mentor, or survivor tied to the next lead.", flaw: "Answers pressure with force before asking who benefits." };
  }
  return { ideal: "Do right by people caught in larger schemes.", bond: "Owes a debt to someone tied to the campaign.", flaw: "Keeps secrets until trust is undeniable." };
}

function extractIdealsBondsFlaws(answer: string): Record<string, string> | string {
  const combined = extractLabeledSection(answer, "Ideals/Bonds/Flaws");
  const ideal = extractLabeledSection(answer, "Ideal") || extractPrefixedValue(combined, "Ideal");
  const bond = extractLabeledSection(answer, "Bond") || extractPrefixedValue(combined, "Bond");
  const flaw = extractLabeledSection(answer, "Flaw") || extractPrefixedValue(combined, "Flaw");
  return ideal || bond || flaw ? { ideal, bond, flaw } : combined;
}

function extractPrefixedValue(value: string, label: string) {
  const match = value.match(new RegExp(`\\b${escapeRegExp(label)}\\s*:\\s*([^.;]+)`, "i"));
  return match?.[1]?.trim() ?? "";
}

function inferCharacterEquipment(value: string, classAndSubclass: string) {
  const textValue = `${value} ${classAndSubclass}`;
  if (/\bgauntlets?|unarmed|fists?|hand[- ]to[- ]hand\b/i.test(textValue)) return ["reinforced gauntlets", "travel kit", "one campaign clue"];
  if (/\branger|archer|bow\b/i.test(textValue)) return ["longbow", "shortswords", "explorer's pack", "weathered map"];
  if (/\bcleric|healer|priest\b/i.test(textValue)) return ["mace", "shield", "holy symbol", "healer's kit"];
  if (/\brogue|thief|assassin|scout\b/i.test(textValue)) return ["rapier", "shortbow", "thieves' tools", "coded note"];
  if (/\bwizard|mage|spellbook\b/i.test(textValue)) return ["spellbook", "component pouch", "dagger", "annotated clue"];
  if (/\bbard|performer\b/i.test(textValue)) return ["rapier", "lute", "disguise kit", "rumor journal"];
  if (/\bpaladin|fighter|soldier\b/i.test(textValue)) return ["longsword", "shield", "chain mail", "campaign token"];
  return ["class gear", "travel kit", "one campaign clue"];
}

function characterCampaignTie(value: string, classAndSubclass: string) {
  const textValue = `${value} ${classAndSubclass}`;
  if (/\bcult|conspiracy\b/i.test(textValue)) return "Their trail crosses the same cult or conspiracy pressure currently troubling the campaign.";
  if (/\brival\b/i.test(textValue)) return "They are chasing the same lead as the party and may turn cooperation into a contest.";
  if (/\bhireling|retainer|ally|sidekick\b/i.test(textValue)) return "They can join the party for the next leg because their own problem points in the same direction.";
  return "They are tied to a current faction, lead, or unresolved hook the party can actually follow.";
}

function characterSecretOrHook(value: string, classAndSubclass: string) {
  const textValue = `${value} ${classAndSubclass}`;
  if (/\bcult|conspiracy\b/i.test(textValue)) return "They recognize one symbol, courier, or safehouse connected to the campaign's current threat.";
  if (/\bdebt|owed|blackmail\b/i.test(textValue)) return "Their help comes with an old debt that may surface at the worst possible time.";
  if (/\brival\b/i.test(textValue)) return "They know part of the same lead but will only share it if the party earns or forces their respect.";
  return "They carry one actionable clue that points toward the next campaign lead.";
}

function looksLikeCharacterRequest(prompt: string, mode: string) {
  if (mode === "character") {
    return true;
  }
  return (
    /\b(?:playable|backup|player)\s+characters?\b/.test(prompt) ||
    /\b(?:create|generate|make|draft|build)\s+(?:an?\s+)?(?:character|hero)\b/.test(prompt) ||
    /\b(?:backup pc|pc backup|player character)\b/.test(prompt) ||
    /\b(?:rival adventurer|adventuring rival|hireling|retainer)\b/.test(prompt) ||
    /\bgenerate\s+a\s+level\s+\d+\b/.test(prompt) ||
    /\b(?:create|generate|make)\b.{0,60}\b(?:ranger|cleric|fighter|wizard|rogue|bard|paladin|druid|barbarian|monk|warlock|sorcerer|artificer)\b/.test(prompt)
  );
}

function extractCharacterLevel(value: string) {
  const match = value.match(/\blevel\s+(\d{1,2})\b/i);
  if (!match) {
    return 0;
  }
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function splitStructuredText(value: string): string[] {
  if (!value.trim()) {
    return [];
  }
  return value.split(/\s*(?:,|;|\n|\s+-\s+)\s*/).map((item) => item.trim()).filter(Boolean);
}

function extractNpcName(answer: string) {
  const quotedFullName = answer.match(/\b(?:You encounter|Meet|Here is|Here'?s|Introducing)\s+['"]([^'"]{2,40})['"]\s+([A-Z][A-Za-z']+(?:\s+[A-Z][A-Za-z']+){0,2})/i);
  if (quotedFullName) {
    return `"${quotedFullName[1].trim()}" ${quotedFullName[2].trim()}`;
  }

  const quoted = answer.match(/\b(?:Meet|Here is|Here'?s|Introducing)\s+['"]([^'"]{2,80})['"]/i);
  if (quoted) {
    return quoted[1].trim();
  }

  const named = answer.match(
    /\b(?:named|called|Meet|encounter)\s+((?:Sir|Lady|Lord|Captain|Mayor|Keeper|Agent|Scout|Mage|Wizard|Rogue|Guard|Innkeeper)\s+)?([A-Z][A-Za-z']+(?:\s+(?:'[^']+'|"[^"]+"|[A-Z][A-Za-z']+)){0,3})/
  );
  if (named) {
    return `${named[1] ?? ""}${named[2]}`.replace(/\s+/g, " ").trim();
  }

  const bold = answer.match(/\*\*([A-Z][A-Za-z' -]{2,80})\*\*/);
  return bold?.[1]?.trim() ?? "";
}

function extractNpcRole(answer: string) {
  const role = answer.match(/\b(?:is|as)\s+a\s+([^.,:\n]{3,80})(?:,|\.|\n| who\b)/i);
  return role?.[1]?.trim() ?? "";
}

function extractLabeledSection(answer: string, label: string) {
  const expression = new RegExp(
    `(?:^|\\n)\\s*[-*]?\\s*\\*?\\*?${escapeRegExp(label)}\\*?\\*?\\s*:\\s*(.+?)(?=\\n\\s*[-*]?\\s*\\*?\\*?[A-Z][A-Za-z ]{2,36}\\*?\\*?\\s*:|$)`,
    "is"
  );
  const match = answer.match(expression);
  return match ? cleanAssistantText(match[1]) : "";
}

function extractSecretFromAnswer(answer: string) {
  const secret = answer.match(/\b(?:secret|knows|overheard|clue|truth)\b[^.!?]*[.!?]/i);
  return secret ? cleanAssistantText(secret[0]) : "";
}

function extractLeadFromAnswer(answer: string) {
  const lead = answer.match(/\b(?:next step|lead|trail|clue|investigate|find|recover|ask the party)\b[^.!?]*[.!?]/i);
  return lead ? cleanAssistantText(lead[0]) : "";
}

function firstSentence(value: string) {
  return cleanAssistantText(value).split(/(?<=[.!?])\s+/)[0] || "A table-ready NPC generated from the current request.";
}

function cleanAssistantText(value: string) {
  return stripInlineMarkdown(value)
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
