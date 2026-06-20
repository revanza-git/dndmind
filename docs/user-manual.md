# DNDMind User Manual

DNDMind is a Dungeon Master co-pilot. It helps you keep campaign notes organized, ask rules questions, create NPCs and encounters, summarize sessions, search campaign memory, and roll dice from one command center.

This guide is written for people using the app, not for people setting it up. You do not need to know how the app is built.

## Start Here

Use this short checklist the first time you open DNDMind.

1. Open the app in your browser.
2. Choose a campaign from the Campaign area. On phones, use the **Campaign** tab.
3. If there are no active campaigns, click **New** or restore one from **Archived**.
4. Check the party list on the right. On phones, use the **Notes** tab.
5. Add rules, lore, NPC notes, or session notes in **Campaign Knowledge** if you want DNDMind to cite or search them.
6. Add important campaign truths in **Continuity** when you want DNDMind to treat them as canon, rumors, theories, retcons, or unresolved hooks.
7. Choose a task mode, such as **Auto**, **Rules**, **Encounter**, **NPC**, **Character**, **Recap**, or **Summarize**.
8. Turn on the context toggles you want DNDMind to use.
9. Type a request in the command console and click **Send**.
10. Save useful results when DNDMind offers a save button. Character cards go to the party list. NPCs, quests, locations, encounters, hooks, summaries, and proposed continuity become campaign material.

Good first prompt:

```text
Create a medium encounter for this party involving Captain Vey and the Ashen Knives.
```

## First Successful Run

Try this walkthrough if you want to learn the app by doing one complete task.

Goal: create and save one encounter.

1. Select `Embers of Blackwater`, or create a new campaign if your campaign list is empty.
2. Confirm that the campaign name appears at the top of the workspace.
3. Turn on **Campaign Memory** and **Party Info**.
4. Choose **Encounter** mode.
5. Type:

```text
Create a medium encounter for this party involving Captain Vey and the Ashen Knives.
```

6. Click **Send**.
7. Read the encounter briefing.
8. Check any tool results, memory references, or structured encounter card.
9. Click **Save Encounter** if the result fits your session.

Expected result: DNDMind creates a party-aware encounter and saves it as campaign memory when you approve it.

## Screen Map

| Area | What it is for |
| --- | --- |
| Campaign Area | Choose, create, edit, archive, or restore campaigns. Open Rules and Campaign Knowledge, and the user manual. On wide screens this is the left sidebar; on phones it is the **Campaign** tab. |
| Chat Workspace | Read chat answers, citations, tool results, generated cards, and save actions. On phones this is the **Chat** tab. |
| Top Summary Cards | See quick counts for party members, knowledge notes, memory items, and open hooks. |
| Task Modes | Tell DNDMind what kind of work the next request needs. |
| Context Toggles | Choose which saved information DNDMind may use for the next answer. |
| Command Console | Type your request, send it, or clear the current chat. |
| Spark | Drafts a prompt for the selected task mode using the current campaign context. |
| Notes Area | Manage combat, saved encounters, continuity, dice, tonight's prep, local session notes, party details, and campaign memory. On wide screens this is the right panel; on phones it is the **Notes** tab. |

## Campaigns

A campaign is the main container for your game. DNDMind uses the active campaign for chat, party details, session notes, Campaign Knowledge, saved cards, and campaign memory.

Before asking a story-specific question, check the active campaign name. If the wrong campaign is selected, DNDMind may use the wrong story context.

### Campaign Controls

| Control | What it does | Use it when |
| --- | --- | --- |
| **New** | Creates a campaign. | You are starting a new adventure, table, one-shot, or test campaign. |
| **Edit** | Updates the selected campaign name, description, or response tone. | The campaign premise or writing style needs a change. |
| **Archive** | Moves the selected campaign out of the active list without deleting it. | You are done with a campaign for now. |
| Campaign selector | Chooses the active campaign. | You want DNDMind to work in a different campaign. |
| **Archived** | Shows campaigns that were put away. | You want to bring back an older campaign. |
| **Restore** | Returns an archived campaign to the active list. | You want to use that campaign again. |

### Create a Campaign

1. Click **New**.
2. Enter a campaign name.
3. Add a short description if helpful.
4. Add a response tone if you want a consistent style, such as `Direct, table-ready notes`.
5. Click **Save**.

Expected result: the new campaign becomes active.

### Archive or Restore a Campaign

Archive keeps your active list tidy. It does not delete the campaign.

To archive:

1. Choose the campaign.
2. Click **Archive**.
3. Confirm the message.

To restore:

1. Look under **Archived**.
2. Click **Restore** on the campaign you want.

## Rules and Monster Library

The Rules area searches the imported 2014 SRD 5.1 rules corpus. It is separate from Campaign Knowledge: SRD results are official rules references, while Campaign Knowledge is your campaign's own material.

Use the Rules area when you want a quick rules lookup, a citation you can use in chat, condition details during combat, or an SRD monster stat block for an encounter.

### Search SRD Rules

1. Open **Campaign Knowledge** in the Campaign area. The **Rules** search is at the top.
2. Type a rules phrase, such as `advantage`, `cover`, `concentration`, or `opportunity attack`.
3. Click **Search**.
4. Review the matching SRD entries.
5. Click **Use** on a result if you want to place that citation into the command console.
6. Send the prompt after adding your question or table situation.

Expected result: DNDMind answers with an SRD-backed citation when that source is relevant.

### Use Actions and Conditions

The Actions and Conditions references show common SRD concepts, such as actions, bonus actions, reactions, concentration, death saves, and combat conditions.

1. Open **Campaign Knowledge**.
2. Find **Actions / Conditions**.
3. Click a reference to search for it.
4. Use the result for a rules question or while updating combat conditions.

Condition references also appear inside the combat tracker when you add conditions to a combatant.

### Search Monsters

The Monster Library shows SRD monster stat blocks with AC, HP, XP, CR, ability scores, speed, senses, traits, actions, reactions, legendary actions, and citation details.

1. Open **Campaign Knowledge**.
2. Find **Monster Library**.
3. Search by monster name, or use filters such as type, size, minimum CR, and maximum CR.
4. Select a monster to review its stat block.
5. Set the quantity if you want more than one.
6. Click **Add Encounter** when you are editing an encounter plan.
7. Click **Add Combat** when active combat has already started.

Adding a monster copies a snapshot of the SRD monster into your encounter or combat. Later changes to combat HP or notes do not change the SRD library.

## Campaign Knowledge

Campaign Knowledge is where you add source material DNDMind can search. Use it for rules, homebrew, lore, NPC notes, locations, quests, and session notes.

Add information here when you want DNDMind to answer from your material instead of guessing from a short prompt.

### What to Add

| Material | Good use |
| --- | --- |
| Rules | Rules references you want cited in answers. |
| Homebrew | Custom rules, table rulings, custom items, monsters, or mechanics. |
| NPC notes | Names, motives, secrets, relationships, and hooks. |
| Location notes | Places, clues, hazards, factions, rumors, and local details. |
| Quest notes | Goals, status, complications, rewards, and unresolved hooks. |
| Campaign lore | History, factions, gods, politics, prophecies, and world truths. |
| Session notes | Raw or cleaned notes from a session. |

### Add an Entry

1. Open **Campaign Knowledge** in the left sidebar.
2. Enter a clear title, such as `Blackwater Mine Lore` or `House Rules - Resting`.
3. Choose the document type.
4. Download a template if you want a starting shape.
5. Upload a `.txt` or `.md` file, or paste text into the box.
6. Click **Add to Campaign**.
7. Wait until the entry is ready to use.

Supported uploads are `.txt` and `.md` files up to 2 MB. Pasted notes work too.

### Reading the Knowledge List

- **Ready to use** means DNDMind can search that entry.
- **Notes** are the searchable pieces created from your text.
- **Delete** removes a regular rules or homebrew document from Campaign Knowledge.
- Some session memory documents may be protected because they come from saved campaign memory.

## Continuity

Continuity is the campaign truth board. Use it when you want to separate what is officially true from what is only proposed, rumored, theorized, contradicted, retconned, or unresolved.

Campaign Memory is broad saved material. Continuity is stricter. When **Campaign Memory** is on, canon continuity helps DNDMind answer factual campaign questions without treating every idea or recap draft as settled truth.

### Continuity Record Types

| Type | Use it for |
| --- | --- |
| **Fact** | A confirmed truth, such as who holds a title or what happened to an NPC. |
| **Timeline Event** | Something that happened at a known point in the campaign. |
| **Hook** | An unresolved thread the party may pursue. |
| **Rumor** | Something characters heard but have not confirmed. |
| **Theory** | A player or DM theory that should not be treated as canon yet. |
| **Faction Development** | A change in a faction's goal, power, leadership, or relationship. |
| **Retcon** | An intentional correction to earlier continuity. |
| **Contradiction** | A warning that two pieces of campaign information may conflict. |

### Add Continuity

1. Open **Continuity** in the Notes area.
2. Choose the record type.
3. Add a short title.
4. Write the established, suspected, unresolved, or contradicted detail.
5. Add when it happened if useful, such as `Session 12`.
6. Add tags if they help you search later.
7. Click **Propose**.

New records start as proposed. Proposed records are useful reminders, but they are not canon until you choose **Canonize**.

### Review Continuity

Continuity records are grouped into canon facts, timeline, open hooks, rumors/theories, contradictions, and retcons.

Use these controls:

| Control | What it does |
| --- | --- |
| **Search** | Filters continuity by title, body, type, status, timing, source, or tags. |
| **Edit** | Changes the record text while keeping its current status. |
| **Canonize** | Marks the record as established campaign truth. |
| **Resolve** | Marks a hook, rumor, theory, contradiction, or retcon as settled. |
| **Archive** | Hides a record from the active continuity list. |

### Check a New Idea Against Canon

Use the continuity checker before revealing a twist, summarizing a session, or adding a new fact that might conflict with older material.

1. Open **Continuity**.
2. Paste the recap, reveal, or new idea into the check box.
3. Click **Check**.
4. Review any info, warning, or conflict messages.
5. Edit the idea, add a contradiction record, or canonize a corrected version when you are ready.

The checker is conservative. It can point out likely conflicts or related records, but it does not replace DM judgment.

### Save Proposed Continuity from Chat

Sometimes DNDMind may offer **Save Proposed Continuity** after a recap or continuity-focused prompt.

1. Review the suggested record.
2. Click **Save Proposed Continuity** if it is worth tracking.
3. Open **Continuity** later to edit, canonize, resolve, or archive it.

Good prompt:

```text
Turn this recap into proposed continuity records, but do not canonize anything yet.
```

## Party

The party list helps DNDMind understand who is at the table. Use it before asking for encounter balance, tactical advice, character-aware scenes, or party-specific recaps.

### Add or Update a Character

1. Open **Party** in the Notes area.
2. Click **Add Character**.
3. Enter the character's name.
4. Add class, race, level, HP, AC, initiative modifier, passive perception, and notes when you know them.
5. Click **Add Character**.

To update a character later, expand the character card and use:

- **Edit** to change details such as level, AC, class, race, and notes.
- **HP** to update current HP or temporary HP during play.
- **History** to review character progress and add notes.
- **Level +1** for a quick level increase.
- **Archive** when a character leaves the active party list.

The **Recent Progress** area shows recent level, HP, and note changes.

### Good Party Habits

- Keep each character's level and AC current before using **Encounter** mode.
- Update HP during a session if you want DNDMind to understand current danger.
- Add short notes for important relationships, goals, magic items, or weaknesses.
- Turn **Party Info** on when the answer should account for the party.

## Combat

Combat is a lightweight initiative and table-state tracker. Use it to manage active fights, add party members, add NPCs or monsters, track HP, mark conditions, record concentration, and move through turns.

Combat is intentionally DM-managed. DNDMind can use the active combat as context for advice, but it does not automatically apply damage, end conditions, or sync combat HP back to party characters.

### Start Combat

1. Open **Combat** in the Notes area.
2. Click **Start** or **Start Combat**.
3. Add party members from **Add PCs**.
4. Add NPCs or monsters with **Add NPC / Monster**.
5. Enter initiative, HP, max HP, temp HP, AC, conditions, concentration, and notes as needed.

Expected result: combatants appear in initiative order, and the current turn is highlighted.

### Start Combat from an Encounter

If you already have a saved encounter plan:

1. Open **Saved Encounters**.
2. Find the encounter you want to run.
3. Click **Start Combat**.
4. Review the created combatants.
5. Edit initiative, HP, or notes before the first turn if needed.

Starting combat from an encounter snapshots the current party and encounter lineup. It does not keep editing the original encounter plan while you run the fight.

### Add a Monster from the Library

1. Start or load active combat.
2. Open **Campaign Knowledge**.
3. Search the **Monster Library**.
4. Select the monster.
5. Set the quantity.
6. Click **Add Combat**.

DNDMind copies the monster's AC, HP, traits, actions, and source details into the combat. You can then edit the combatant without changing the SRD monster.

### Track Turns and Combat State

Use these controls during play:

| Control | What it does |
| --- | --- |
| **Previous turn** | Moves the active turn backward. |
| **Next turn** | Advances the active turn and round. |
| **Edit** | Opens a combatant's table-state fields. |
| **Conditions** | Adds SRD conditions such as prone, restrained, stunned, or unconscious. |
| **Concentrating** | Marks a spell or effect the combatant is maintaining. |
| **Conc. Status** | Marks concentration as ended or broken when the combatant is no longer concentrating. |
| **Death + / Death -** | Tracks PC death save successes and failures. |
| **State** | Marks a PC as dying, stable, or dead when needed. |
| **End** | Ends the active combat and clears the combat panel. |

### Ask for Combat Help

When combat is active, DNDMind can use the initiative order, current combatant, HP, AC, conditions, concentration, death saves, and monster action summaries as context.

Good prompts:

- `What should the monster do on its turn?`
- `Summarize the dangerous abilities in this combat.`
- `Which PCs are in the most danger right now?`
- `Remind me how restrained affects this turn.`

## My Local Sessions

**My Local Sessions** is where you write and save notes for the current browser profile. It is useful before, during, and after play.

Session notes are different from Campaign Knowledge. Session notes are your running table record. Campaign Knowledge is source material you intentionally add for lookup and citations.

### Save Session Notes

1. Open **My Local Sessions** in the Notes area.
2. Choose an existing session, or leave the selector on **New session**.
3. Enter a session title.
4. Paste or write notes in the notes box.
5. Click **Save**.

DNDMind also keeps a local draft while you type. If the app says **Draft saved locally**, your browser has a temporary copy even before you click **Save**.

### Summarize a Session

1. Add or review your session notes.
2. Click **Summarize**.
3. Review the summary and extracted details.
4. Save useful cards or summaries when they are accurate.

Expected result: important NPCs, quests, locations, hooks, events, and encounters become easier to find later.

### Clear or Delete Session Material

Use these buttons carefully:

| Control | What it does | Use it when |
| --- | --- | --- |
| **Clear Session Memory** | Removes generated memory tied to the selected session, while keeping the session notes. | The summary or extracted memory was wrong, but you want to keep the raw notes. |
| **Clear Notes + Memory** | Clears the selected session notes and generated memory. | You want to restart that session record. |
| **Delete Session** | Deletes the selected saved session and generated memory tied to it. | The session record is no longer needed. |

Structured cards saved separately, such as a saved NPC or saved encounter, can remain in campaign memory even if you delete a session.

## Context Toggles

Context toggles decide what DNDMind may use for the next answer. They do not erase or change saved information.

| Toggle | Turn it on when | Turn it off when |
| --- | --- | --- |
| **Rules** | You want a rules answer with citations from ready rules entries. | You want story ideas, brainstorming, or a fast answer without rules lookup. |
| **Campaign Memory** | Saved NPCs, quests, locations, summaries, hooks, encounters, or continuity should matter. | You want a fresh idea that does not depend on the current campaign. |
| **Party Info** | You need encounter balance, tactics, difficulty, or character-aware advice. | The party is not relevant. |
| **Homebrew** | Custom rules or house mechanics should affect the answer. | You want standard rules or campaign story only. |

Simple defaults:

- Rules question: **Rules** on.
- Homebrew rules question: **Rules** and **Homebrew** on.
- Encounter design: **Campaign Memory** and **Party Info** on.
- NPC or story work: **Campaign Memory** on.
- Character generation: **Campaign Memory** on when the character should fit the campaign.
- Campaign recap: **Campaign Memory** on.
- Pure brainstorming: leave on only the context you truly need.

## Task Modes

Task modes tell DNDMind what kind of answer you want.

| Mode | Best for | Example prompt |
| --- | --- | --- |
| **Auto** | Mixed tasks, prep, and general help. | `Prepare tonight's opening scene based on last session.` |
| **Rules** | Rules questions that need sources. | `How does advantage work?` |
| **Encounter** | Combat, hazards, and challenge design. | `Create a hard ambush for my level 3 party.` |
| **NPC** | Non-player characters, motives, secrets, and hooks. | `Generate a suspicious tavern keeper.` |
| **Character** | Player characters, backup characters, rivals, and hirelings. | `Generate a level 3 adventurer tied to this campaign.` |
| **Recap** | Catching up on the campaign from saved memory. | `Recap the campaign so far and list the open hooks.` |
| **Summarize** | Turning current session notes into a saved summary and hooks. | `Summarize this session and extract unresolved hooks.` |

Mode plus toggles is the main habit to learn. For example, **Rules** mode with **Rules** on is best for cited rulings. **Encounter** mode with **Party Info** on is best for party-aware fights.

## Common Tasks

### Ask a Rules Question

1. Choose **Rules** mode.
2. Turn **Rules** on.
3. Turn **Homebrew** on only if custom rules should apply.
4. Search the **Rules** area first if you want to use a specific SRD citation.
5. Type a question.
6. Click **Send**.

Example:

```text
How does advantage work?
```

Expected result: DNDMind gives a short answer and shows citations when it used a rules source.

### Check Continuity Before a Reveal

1. Open **Continuity**.
2. Paste the planned reveal, recap, or new fact into the check box.
3. Click **Check**.
4. Review any related canon, warning, or conflict.
5. Edit your idea or add a proposed continuity record.

Example:

```text
Captain Vey was secretly killed before the party reached Blackwater, but appeared later as an impostor.
```

Expected result: DNDMind points out likely conflicts or related records so you can decide what is canon.

### Create an NPC

1. Choose **NPC** mode.
2. Turn **Campaign Memory** on if the NPC should connect to your story.
3. Type a specific request.
4. Click **Send**.
5. Review the NPC card.
6. Click **Save NPC** if you want DNDMind to remember it.
7. If image controls appear, choose a style and click **Generate Image** before saving when you want a visual reference.

Example:

```text
Generate a suspicious NPC connected to Captain Vey.
```

### Create a Character

Use **Character** mode for backup player characters, rivals, hirelings, or named allies who may join the party list.

1. Choose **Character** mode.
2. Turn **Campaign Memory** on if the character should connect to existing story threads.
3. Add a level, role, or purpose in your request.
4. Click **Send**.
5. Review the character card.
6. Click **Save Character** if you want to add the character to the party list.
7. If image controls appear, choose a style and click **Generate Image** before saving when you want a visual reference.

Example:

```text
Generate a level 3 adventurer tied to this campaign who could work as a backup PC, rival, or hireling.
```

### Create an Encounter

1. Choose **Encounter** mode.
2. Turn **Campaign Memory** and **Party Info** on.
3. Type the encounter request.
4. Click **Send**.
5. Review the encounter card.
6. Click **Save Encounter** if it fits your session.
7. If image controls appear, choose a style and click **Generate Image** before saving when you want a visual reference.

Example:

```text
Create a medium encounter for this party involving the Ashen Knives.
```

After saving the encounter, you can open **Campaign Knowledge**, search the **Monster Library**, and click **Add Encounter** to attach SRD monsters to the plan. When it is time to run the fight, click **Start Combat** from the saved encounter.

### Run Active Combat

1. Open **Combat** in the Notes area.
2. Click **Start**, or start from a saved encounter.
3. Add PCs, NPCs, and monsters.
4. Use **Next turn** and **Previous turn** to move through initiative.
5. Use **Edit** to update HP, conditions, concentration, death saves, and notes.
6. Ask DNDMind for tactical help when you want a quick table suggestion.

Example:

```text
What should the current monster do, given the party HP and conditions?
```

### Roll Dice

Use the dice roller in the **Notes** area, or ask DNDMind to roll from the command console. Dice rolls do not need campaign context.

Example:

```text
Roll 1d20+5 for perception.
```

Expected result: DNDMind shows the roll and keeps the tool result visible.

### Recap the Campaign So Far

Use **Recap** when you want a table-ready "previously in this campaign" narration from saved memory.

1. Choose **Recap** mode.
2. Turn **Campaign Memory** on.
3. Ask for the kind of recap you need.
4. Click **Send**.
5. Check citations or memory references before reading it at the table.

Example:

```text
Recap the campaign so far and list the unresolved hooks.
```

Recap is best for saved campaign history. **Summarize** is best for turning the current session notes into a new summary.

### Summarize Session Notes

1. Paste raw notes into **My Local Sessions**.
2. Click **Save**.
3. Click **Summarize**.
4. Review the summary and extracted details.
5. Save useful summaries or cards.

Expected result: important NPCs, quests, locations, hooks, and events become easier to find later.

### Generate a Card Image

Some NPC, character, and encounter cards can include a generated image.

1. Create an NPC, character, or encounter.
2. Find the image panel on the structured card.
3. Choose a style, such as **Cinematic**, **Parchment Sketch**, **Combat Stance**, or **Anime**.
4. Click **Generate Image**.
5. Review the image.
6. Click **Regenerate Image** if you want another version.
7. Save the card after the image looks useful.

If image generation is not available, you can still save and use the card without an image.

### Search Campaign Memory

1. Choose **Auto** mode.
2. Turn **Campaign Memory** on.
3. Ask for the name, place, event, or hook you need.
4. Click **Send**.

Example:

```text
Search campaign memory for Captain Vey.
```

### Draft a Prompt with Spark

1. Choose the task mode that matches your goal.
2. Turn on the context toggles you want DNDMind to consider.
3. Click **Spark** in the command console or on a quick prompt.
4. Edit the drafted prompt if needed.
5. Click **Send**.

Spark is useful when you know the kind of help you need but want DNDMind to shape a stronger table-ready request.

### Start a Fresh Chat

Use **Clear** when the chat is long, messy, or tied to an old scene.

1. Check the active campaign.
2. Click **Clear**.
3. Confirm the message.
4. Send your next prompt.

Clearing chat does not delete your campaign, party, Campaign Knowledge, session notes, saved cards, or campaign memory. It only clears the current chat thread.

### Manage Saved Campaign Memory

Campaign Memory is where saved NPCs, quests, locations, hooks, encounters, and summaries live.

Use **Continuity** for stricter canon tracking. Use Campaign Memory for broader saved material you still want DNDMind to remember.

1. Find the Campaign Memory area on the right.
2. Open a group, such as **Saved Encounters**, **NPCs**, **Open Quests**, **Recent Locations**, or **Story Hooks**.
3. Select an item to review details.
4. Use Story Hooks to promote open threads to active, resolve them with a note, drop them, or delete them when you no longer want DNDMind to use them.
5. Delete saved encounters, NPCs, quests, or locations only when you no longer want them used as campaign memory.

Deleting a saved encounter also removes its searchable encounter memory.

Story hook statuses help you track what still matters:

- **Open** means the hook is available but not currently urgent.
- **Rumor** means the party may have heard about it, but it is not confirmed.
- **Lead** means the party has a usable next step.
- **Active** means it is important right now.
- **Resolved** means it has been answered or completed.
- **Dropped** means you no longer plan to use it.

## Good Prompt Patterns

The best prompts include names, goals, limits, and what you want back.

Try these:

- `How should I open tonight's session?`
- `What happened at Blackwater Mine?`
- `Generate a suspicious NPC connected to Captain Vey.`
- `Generate a level 3 adventurer tied to this campaign who could work as a backup PC, rival, or hireling.`
- `Create a medium encounter for this party involving the Ashen Knives.`
- `Make this encounter harder but keep it fair.`
- `Search the SRD monster library for CR 1 undead.`
- `What should the current monster do, given the party HP and conditions?`
- `Summarize these session notes and extract NPCs, quests, and hooks.`
- `Turn this recap into proposed continuity records, but do not canonize anything yet.`
- `Check whether this reveal contradicts canon: Captain Vey died before Session 4.`
- `Search campaign memory for unresolved hooks involving Captain Vey.`
- `Roll 1d20+5 for perception.`
- `Recap the campaign so far and list the unresolved hooks.`

Prompt recipe:

```text
Create [thing] for [situation], using [important names], with [tone or limits].
```

Example:

```text
Create three clues for the Blackwater Mine investigation, using Captain Vey as a hidden suspect, with a tense but table-ready tone.
```

## Table Workflows

### Before a Session

1. Review campaign memory for unresolved hooks, NPCs, and locations.
2. Check that party details are current.
3. Review **Continuity** for canon facts, rumors, theories, retcons, and contradictions.
4. Add new lore, rules, or prep notes to **Campaign Knowledge**.
5. Search the **Monster Library** if you need SRD stat blocks for planned fights.
6. Turn on **Campaign Memory**.
7. Ask for an opening scene, recap, or prep list.
8. Generate NPCs or encounters you may need.
9. Save useful cards.

### During a Session

1. Use **Auto** for general help.
2. Use **Rules** for rulings.
3. Use **Encounter** for combat design and tactical moments.
4. Use **Combat** to track initiative, HP, conditions, concentration, and death saves.
5. Use the dice roller for rolls and initiative.
6. Search memory or continuity when a name, location, clue, rumor, or canon fact returns.
7. Save important new characters, NPCs, hooks, continuity records, or encounter results.

### After a Session

1. Paste raw notes into **My Local Sessions**.
2. Click **Save**.
3. Click **Summarize**.
4. Review extracted NPCs, quests, locations, and hooks.
5. Save the summary if it is accurate.
6. Save proposed continuity for major facts, timeline events, rumors, theories, retcons, or contradictions.
7. Canonize only the records you are sure are established.
8. Add cleaned lore or rules to **Campaign Knowledge** if you want them cited later.

## Local Browser Profile

DNDMind does not require login. Your browser creates a local profile so your sessions can stay separate from another browser or incognito window.

If you open DNDMind in a different browser, use incognito mode, or clear browser storage, you may not see the same saved sessions.

Use the same browser profile during a campaign so your saved sessions are easier to find.

## Troubleshooting

### The answer has no citations

Likely cause: **Rules** is off, the rules entry is not ready, or the prompt did not need a source lookup.

Try this:

1. Turn **Rules** on.
2. Add a rules document to **Campaign Knowledge**.
3. Confirm the entry is ready to use.
4. Ask again in **Rules** mode.

### Homebrew was ignored

Likely cause: **Homebrew** is off, or the custom rule was added as the wrong document type.

Try this:

1. Turn **Homebrew** on.
2. Check that the entry was added as **Homebrew**.
3. Mention the rule name in your prompt.
4. Ask again.

### The answer forgot my story

Likely cause: **Campaign Memory** is off, or the detail has not been saved yet.

Try this:

1. Turn **Campaign Memory** on.
2. Save session notes, NPCs, quests, locations, summaries, or encounter cards.
3. Add or canonize a continuity record if the detail is an important campaign truth.
4. Ask again with the relevant name, place, or event.

### DNDMind treats a rumor like canon

Likely cause: the rumor was saved in broad campaign memory, or a continuity record was canonized too early.

Try this:

1. Open **Continuity**.
2. Search for the rumor, theory, or fact.
3. Edit the record if the wording is unclear.
4. Leave rumors and theories proposed until they are confirmed.
5. Archive or resolve records you no longer want active.

### The continuity checker shows a conflict

Likely cause: your proposed text matches an existing canon record, retcon, contradiction, or timing marker.

Try this:

1. Read the warning and the matched record title.
2. Search **Continuity** for the related names or tags.
3. Decide whether the new idea is wrong, a deliberate retcon, or a reveal that needs a clearer explanation.
4. Add a retcon or contradiction record if you want to track the change.

### The encounter ignores the party

Likely cause: **Party Info** is off, or party details are missing.

Try this:

1. Turn **Party Info** on.
2. Add each character's level, HP, AC, class, race, and notes. On phones, party details are in the **Notes** tab.
3. Ask again in **Encounter** mode.

### Combat does not match the party sheet

Likely cause: combatants are snapshots. Updating HP or conditions inside combat does not update the saved party character.

Try this:

1. Update the combatant during the fight.
2. After combat, open **Party** if you want to copy lasting HP, conditions, or notes back to a character.
3. Use character **History** for long-term progress notes.

### I cannot add a monster to an encounter or combat

Likely cause: there is no active encounter edit form, no active combat, or the monster search did not find an SRD monster.

Try this:

1. To use **Add Encounter**, open or edit an encounter plan first.
2. To use **Add Combat**, start combat first.
3. Search the Monster Library again with fewer filters.
4. Add a manual NPC or monster in **Combat** if the SRD library does not have the creature you need.

### My upload will not add

Likely cause: the file is the wrong type, too large, empty, or missing a title.

Try this:

1. Use a `.txt` or `.md` file.
2. Keep the file under 2 MB.
3. Add a clear document title.
4. Paste the text instead of uploading if that is easier.

### My generated image will not appear

Likely cause: image generation is not enabled, the image service is busy, or the card type does not support images.

Try this:

1. Save the card without an image if you need it right away.
2. Try **Generate Image** again later.
3. Ask the person running the app whether image generation is enabled.

### I cleared session memory by mistake

Likely cause: **Clear Session Memory** removed generated memory tied to the selected session.

Your raw session notes may still be there. Click **Summarize** again to rebuild session memory, then review the extracted details before saving.

### I see "No active campaigns"

Likely cause: no campaign has been created yet, or all campaigns are archived.

Try this:

1. Click **New** to create a campaign.
2. Or look under **Archived** and click **Restore**.
3. Confirm the campaign name appears at the top.

### DNDMind is using the wrong campaign

Likely cause: the active campaign is not the one you intended.

Try this:

1. Open the campaign selector.
2. Choose the correct campaign.
3. Confirm the active campaign name before sending a prompt.

### I cleared chat by mistake

Likely cause: **Clear** started a fresh conversation.

Your saved campaign material is still there. Check Campaign Memory, Session Notes, Party, and Campaign Knowledge if you need saved details.

## Helpful Terms

- **Active Campaign**: the campaign currently selected in the left sidebar.
- **Archived Campaign**: a campaign moved out of the active list but still available to restore later.
- **Campaign Knowledge**: source text added to a campaign so DNDMind can search and cite it.
- **Campaign Memory**: saved notes, NPCs, quests, locations, encounters, and summaries.
- **Canonize**: mark a proposed continuity record as established campaign truth.
- **Combat Snapshot**: a copy of party or monster state used inside active combat. Changes there do not automatically update the original party character or SRD monster.
- **Citation**: a source DNDMind used for an answer.
- **Continuity**: the stricter campaign truth layer for facts, timeline events, hooks, rumors, theories, faction developments, retcons, and contradictions.
- **Continuity Checker**: a tool that compares a recap, reveal, or new idea against saved continuity records.
- **Context Toggle**: a switch that controls which saved information DNDMind may use for the next prompt.
- **Draft**: a local browser copy of session notes while you type.
- **Local Browser Profile**: the browser-based identity used to keep sessions separate.
- **Monster Library**: searchable SRD monster stat blocks that can be copied into encounter plans or active combat.
- **Proposed Continuity**: a continuity record saved for review but not yet treated as canon.
- **Retcon**: an intentional correction to earlier campaign continuity.
- **SRD**: the System Reference Document rules content used by the built-in rules and monster references.
- **Structured Card**: a generated character, NPC, encounter, quest, location, or summary that can be saved.
- **Story Hook**: an unresolved thread, rumor, lead, or active plot point saved in campaign memory.
- **Spark**: the prompt suggestion control that drafts a request for the current mode.
- **Task Mode**: the button that tells DNDMind what kind of answer to produce.
- **Tool Result**: a visible result from an action such as a dice roll, rules search, memory search, or encounter check.
