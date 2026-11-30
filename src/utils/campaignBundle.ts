import { BattleBoardState } from '../types/board';
import { parseBattleBoardDocument } from './parser';

export interface CampaignBundle {
  format: 'gridkeeper-campaign-bundle';
  bundleVersion: '1.0';
  exportedAt: string;
  files?: {
    boardName?: string;
    questName?: string;
    gmSecretName?: string;
  };
  board: BattleBoardState;
  questTracker: string;
  gmSecrets: string;
}

export interface CampaignSnapshot {
  id: string;
  label: string;
  createdAt: string;
  board: BattleBoardState;
  questText: string;
  gmSecretText: string;
}

export const PLACEHOLDER_QUEST_TRACKER_MD = `# [CAMPAIGN TITLE] — Quest Tracker & Party Notes

> **How to use this template:** Keep everything in this file **player-visible**. Replace bracketed \`[PLACEHOLDER]\` entries with real campaign details, or let your LLM GM update it in Google Drive after each scene.

## Current Location & Status
- **Location:** [TOWN / DUNGEON NAME — e.g., Alderford Market Square]
- **In-Game Date / Time:** [DAY & TIME — e.g., Day 4, Late Dusk, Light Rain]
- **Immediate Goal:** [WHAT THE PARTY IS DOING RIGHT NOW]

## Active Quests
- [ ] **[PRIMARY QUEST TITLE]** — [Objective summary, target coordinate/location, and promised reward]
- [ ] **[SIDE QUEST TITLE]** — [NPC who gave it, current lead, and next step]
- [x] **[COMPLETED QUEST TITLE]** — [Short reminder of how it was resolved]

## Party Inventory & Gold
- **Shared Gold:** [AMOUNT — e.g., 85 gp, 12 sp]
- **Key Quest Items:**
  - **[ITEM NAME]** — [What it unlocks or where it was found]
  - **[CONSUMABLE / TOOL]** — [Charges or quantity remaining, e.g., Healing Potion x2]
- **Supplies & Rations:** [Rations: 4 days | Torches: 3 | Rope: 50 ft]

## Known NPCs & Factions
- **[NPC NAME] ([ROLE / FACTION])** — [Location, attitude toward party, and what they know]
- **[ALLY / CONTACT NAME]** — [Favor owed, contact method, or current whereabouts]

## Clues & Map Reminders
- **[CLUE OR LANDMARK @ COORD]** — [e.g., Lever at R10 controls the gate at U15-U17]
- **[HAZARD OR RULE REMINDER]** — [e.g., Tar pool at R16-S17 ignites on fire damage]

## Recent Session Log
- **Session [N]:** [2-3 sentence recap of major choices and cliffhanger]
`;

export const PLACEHOLDER_GM_SECRETS_MD = `# [CAMPAIGN TITLE] — GM Secrets & Hidden Plans (SPOILER SEALED)

> **GM ONLY:** This file stays hidden behind a spoiler curtain in Gridkeeper unless the player clicks **Sneak a Peek**. Never copy secrets from here into \`quest-tracker.md\` or visible token notes until discovered in play.

## Hidden Plot & Escalation Clocks
- **[MAIN THREAT CLOCK (1 / 4 segments)]** — [What happens when the clock fills, and what advances it]
- **[SECRET TWIST / TRUE CAUSE]** — [What is really going on behind the current quest]

## Unrevealed Traps, Secret Doors & DCs
- **[TRAP NAME @ COORD, e.g. T16]** — Detect DC [14] (Perception) | Disarm DC [13] | Trigger & Effect: [DEX DC 13 or 2d6 damage]
- **[SECRET DOOR / PASSAGE @ COORD, e.g. AA12]** — Search DC [15] | Leads to: [Hidden chamber or tunnel at Z = -10 ft]

## Enemy Tactics & Reinforcements
- **[ENEMY / BOSS NAME @ COORD]** — [Opening tactic, preferred cover, and retreat/surrender HP threshold]
- **[REINFORCEMENT TRIGGER]** — [Round or alarm condition that brings reinforcements onto the board, including spawn coordinates & Z elevation]

## Hidden Loot & Secret Rewards
- **[CHEST / CACHE @ COORD, e.g. Y10]** — Lock DC [15] | Contents: [Gold, magic item, or hidden letter]

## NPC True Motives
- **[NPC NAME]** — Public facade: [Helpful merchant] | True agenda: [Secretly reporting party movements to faction X]
`;

/**
 * Complete all-fields placeholder BattleBoardState demonstrating every schema property
 * so players and LLM GMs know exactly what goes where.
 */
export function createPlaceholderBoardTemplate(): BattleBoardState {
  const now = new Date().toISOString();

  return {
    schemaVersion: '1.0',
    title: '[SCENE TITLE — All-Fields Schema Template]',
    round: 1,
    activeTurnId: 'pc-placeholder-1',
    grid: {
      cols: 60,
      rows: 60,
      cellFeet: 5,
      coordinateOrigin: 'top-left',
    },
    notes:
      '[SCENE NOTES — Weather, lighting, terrain rules, and public encounter context shown to the player and LLM GM.]',
    tokens: [
      {
        id: 'pc-placeholder-1',
        name: '[PLAYER NAME — Hero]',
        label: 'PC1',
        faction: 'player',
        pos: 'L15',
        prevPos: 'J15',
        path: ['H15', 'J15', 'L15'],
        size: 1,
        hp: 30,
        maxHp: 36,
        ac: 16,
        initiative: 18,
        speed: 30,
        vision: 20,
        facing: 'E',
        conditions: ['Concentrating', '[CONDITION_TAG]'],
        tags: {
          Ammo: '[16 Arrows]',
          Slots: '[2/4 Spells]',
          Gold: '[45 gp]',
          Light: '[Torch 30ft]',
        },
        notes:
          '[PLAYER NOTES — Public equipment, stance, or reminders tracked in active context.]',
        color: '#38BDF8',
      },
      {
        id: 'ally-placeholder-fly',
        name: '[ALLY NAME — Flying Scout]',
        label: 'AL1',
        faction: 'ally',
        pos: 'N12',
        z: 20,
        prevPos: 'K12',
        prevZ: 10,
        path: ['K12', 'N12'],
        size: 1,
        hp: 14,
        maxHp: 14,
        ac: 13,
        initiative: 20,
        speed: 50,
        vision: 24,
        facing: 'SE',
        conditions: ['Airborne'],
        tags: {
          Role: '[Scout / Familiar]',
          Clearance: '[Sees over 15ft walls]',
        },
        notes:
          '[Z-AXIS EXAMPLE (+20 ft) — Positive z = flying elevation in feet. Omit z or set 0 for ground.]',
        color: '#34D399',
      },
      {
        id: 'npc-placeholder-1',
        name: '[NEUTRAL NPC — Guide]',
        label: 'NP1',
        faction: 'neutral',
        pos: 'K18',
        prevPos: 'J18',
        path: ['J18', 'K18'],
        size: 1,
        hp: 12,
        maxHp: 12,
        ac: 11,
        initiative: 11,
        speed: 30,
        vision: 14,
        facing: 'E',
        conditions: ['Cautious'],
        tags: {
          Role: '[Merchant / Guide]',
          Attitude: '[Friendly]',
        },
        notes: '[NEUTRAL TOKEN — Non-combatant NPC, townsperson, or hostage.]',
        color: '#FBBF24',
      },
      {
        id: 'enemy-placeholder-boss',
        name: '[ENEMY BOSS — Large 2x2]',
        label: 'EB1',
        faction: 'enemy',
        pos: 'T15',
        prevPos: 'V15',
        path: ['V15', 'T15'],
        size: 2,
        hp: 52,
        maxHp: 64,
        ac: 17,
        initiative: 14,
        speed: 25,
        vision: 18,
        facing: 'W',
        conditions: ['Half Cover'],
        tags: {
          Weapon: '[Halberd 10ft]',
          Morale: '[Steadfast]',
        },
        notes:
          '[LARGE TOKEN EXAMPLE — size: 2 occupies a 2x2 footprint anchored at pos.]',
        color: '#F87171',
      },
      {
        id: 'enemy-placeholder-sub',
        name: '[ENEMY — Tunneling Burrower]',
        label: 'ET2',
        faction: 'enemy',
        pos: 'Q19',
        z: -10,
        prevPos: 'S19',
        prevZ: -10,
        path: ['S19', 'Q19'],
        size: 1,
        hp: 22,
        maxHp: 22,
        ac: 14,
        initiative: 12,
        speed: 20,
        vision: 12,
        facing: 'NW',
        conditions: ['Burrowed'],
        tags: {
          Sense: '[Tremorsense 30ft]',
          Depth: '[10ft underground]',
        },
        notes:
          '[Z-AXIS EXAMPLE (-10 ft) — Negative z = underground/tunneling depth in feet.]',
        color: '#FB7185',
      },
    ],
    obstacles: [
      {
        id: 'obs-wall-rect',
        name: '[WALL — Hollow Rect Room]',
        kind: 'wall',
        shape: 'rect',
        from: 'I10',
        to: 'W22',
        hollow: true,
        blocksLos: true,
        blocksMove: true,
        heightFt: 15,
        notes:
          '[RECT SHAPE — from/to with hollow: true draws a 4-wall room perimeter.]',
      },
      {
        id: 'obs-wall-line',
        name: '[WALL — Interior Partition Line]',
        kind: 'wall',
        shape: 'line',
        from: 'P10',
        to: 'P14',
        blocksLos: true,
        blocksMove: true,
        heightFt: 15,
        notes: '[LINE SHAPE — Straight or diagonal wall from -> to.]',
      },
      {
        id: 'obs-door-1',
        name: '[DOOR — Closed / Toggleable]',
        kind: 'door',
        shape: 'cells',
        cells: ['P15', 'P16'],
        blocksLos: true,
        blocksMove: true,
        heightFt: 10,
        state: 'closed',
        notes:
          '[DOOR STATE — "open" | "closed" | "locked" | "broken". Open sets blocksLos/blocksMove false.]',
      },
      {
        id: 'obs-window-1',
        name: '[WINDOW — Clear LOS, Blocks Move]',
        kind: 'window',
        shape: 'cells',
        cells: ['P18'],
        blocksLos: false,
        blocksMove: true,
        heightFt: 5,
        state: 'closed',
        notes: '[WINDOW — Lets sightlines and ranged attacks pass through.]',
      },
      {
        id: 'obs-pillar-1',
        name: '[PILLAR — Solid LOS Blocker]',
        kind: 'pillar',
        shape: 'cells',
        cells: ['M14', 'M17'],
        blocksLos: true,
        blocksMove: true,
        heightFt: 15,
        notes: '[CELLS SHAPE — List individual coordinates in cells array.]',
      },
      {
        id: 'obs-cover-1',
        name: '[COVER — Low Barricade (5 ft)]',
        kind: 'cover',
        shape: 'cells',
        cells: ['R14', 'R15'],
        blocksLos: false,
        blocksMove: true,
        heightFt: 5,
        notes: '[COVER — Casts cover shadow without fully blocking LOS.]',
      },
      {
        id: 'obs-difficult-1',
        name: '[DIFFICULT TERRAIN — Rubble]',
        kind: 'difficult',
        shape: 'cells',
        cells: ['N16', 'O16'],
        blocksLos: false,
        blocksMove: false,
        heightFt: 0,
        notes: '[DIFFICULT — Half movement speed; clear sightlines.]',
      },
      {
        id: 'obs-water-1',
        name: '[WATER — Stream / Pool]',
        kind: 'water',
        shape: 'rect',
        from: 'S11',
        to: 'U12',
        hollow: false,
        blocksLos: false,
        blocksMove: false,
        heightFt: 0,
        notes: '[SOLID RECT — hollow: false fills every square in the rectangle.]',
      },
      {
        id: 'obs-hazard-1',
        name: '[HAZARD — Fire / Acid Zone]',
        kind: 'hazard',
        shape: 'cells',
        cells: ['S18', 'T18'],
        blocksLos: false,
        blocksMove: false,
        heightFt: 0,
        notes: '[HAZARD — Deals damage or applies condition on entry.]',
      },
    ],
    interactives: [
      {
        id: 'int-light-1',
        name: '[LIGHT — Brazier / Lantern]',
        kind: 'light',
        pos: 'N15',
        state: 'lit',
        visibleToPlayer: true,
        radius: 5,
        tags: { Illumination: '[Bright 25ft]', Fuel: '[4 hrs]' },
        notes: '[LIGHT — Renders warm illumination aura of radius squares.]',
      },
      {
        id: 'int-lever-1',
        name: '[LEVER — Gate Switch]',
        kind: 'lever',
        pos: 'O12',
        state: 'up',
        visibleToPlayer: true,
        tags: { Controls: '[Door P15-P16]' },
        notes: '[LEVER — Action to pull; toggles linked obstacle state.]',
      },
      {
        id: 'int-chest-1',
        name: '[CHEST — Locked Supply Crate]',
        kind: 'chest',
        pos: 'V11',
        state: 'locked',
        visibleToPlayer: true,
        tags: { LockDC: 15, Loot: '[See GM Secrets]' },
        notes: '[CHEST — state: "locked" | "closed" | "open" | "looted".]',
      },
      {
        id: 'int-trap-hidden',
        name: '[TRAP — Hidden Pressure Plate]',
        kind: 'trap',
        pos: 'Q16',
        state: 'armed',
        visibleToPlayer: false,
        tags: { DetectDC: 14, Damage: '[2d6 piercing]' },
        notes:
          '[HIDDEN INTERACTIVE — visibleToPlayer: false hides this from the player map until revealed or viewed in Admin.]',
      },
      {
        id: 'int-clue-1',
        name: '[CLUE — Torn Ledger Page]',
        kind: 'clue',
        pos: 'L19',
        state: 'unread',
        visibleToPlayer: true,
        tags: { Topic: '[Smuggler Route]' },
        notes: '[CLUE — Investigate to add details to Quest Tracker.]',
      },
      {
        id: 'int-portal-1',
        name: '[PORTAL — Elevated Balcony Rift]',
        kind: 'portal',
        pos: 'V20',
        z: 15,
        state: 'active',
        visibleToPlayer: true,
        radius: 2,
        tags: { Destination: '[Upper Sanctum]' },
        notes: '[ELEVATED INTERACTIVE — Optional z places object at +15 ft.]',
      },
      {
        id: 'int-objective-1',
        name: '[OBJECTIVE — Waystone Beacon]',
        kind: 'objective',
        pos: 'U15',
        state: 'dormant',
        visibleToPlayer: true,
        radius: 3,
        tags: { Goal: '[Channel for 1 round]' },
        notes: '[OBJECTIVE — Primary mission target on this map.]',
      },
    ],
    log: [
      {
        id: 'log-placeholder-1',
        round: 1,
        actor: '[PLAYER NAME — Hero]',
        action: '[Moved J15 -> L15 (10 ft) — Example movement log entry]',
        from: 'J15',
        to: 'L15',
        timestamp: now,
      },
      {
        id: 'log-placeholder-2',
        round: 1,
        actor: 'GM',
        action: '[Loaded All-Fields Placeholder Template for schema reference]',
        timestamp: now,
      },
    ],
    updatedAt: now,
    updatedBy: 'gm',
  };
}

export function createPlaceholderCampaignBundle(): CampaignBundle {
  return {
    format: 'gridkeeper-campaign-bundle',
    bundleVersion: '1.0',
    exportedAt: new Date().toISOString(),
    files: {
      boardName: 'battle-board-template.json',
      questName: 'quest-tracker-template.md',
      gmSecretName: 'gm-secrets-template.md',
    },
    board: createPlaceholderBoardTemplate(),
    questTracker: PLACEHOLDER_QUEST_TRACKER_MD,
    gmSecrets: PLACEHOLDER_GM_SECRETS_MD,
  };
}

export function buildCampaignBundle(params: {
  board: BattleBoardState;
  questText: string;
  gmSecretText: string;
  boardFileName?: string;
  questFileName?: string;
  gmSecretFileName?: string;
}): CampaignBundle {
  return {
    format: 'gridkeeper-campaign-bundle',
    bundleVersion: '1.0',
    exportedAt: new Date().toISOString(),
    files: {
      boardName: params.boardFileName || 'battle-board-state.json',
      questName: params.questFileName || 'quest-tracker.md',
      gmSecretName: params.gmSecretFileName || 'gm-secrets.md',
    },
    board: params.board,
    questTracker: params.questText,
    gmSecrets: params.gmSecretText,
  };
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = 'text/plain;charset=utf-8'
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function slugifyFilename(input: string, fallback: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || fallback;
}

export interface ParsedCampaignImport {
  ok: boolean;
  board?: BattleBoardState;
  questTracker?: string;
  gmSecrets?: string;
  loadedParts: string[];
  error?: string;
}

/**
 * Parse a single JSON file — either a full Gridkeeper Campaign Bundle (board + quests + gmSecrets)
 * or a standalone BattleBoardState JSON document.
 */
export function parseSingleBundleOrBoard(rawText: string): ParsedCampaignImport {
  if (!rawText || !rawText.trim()) {
    return { ok: false, loadedParts: [], error: 'Selected file is empty.' };
  }

  let parsed: unknown;
  try {
    const trimmed = rawText.replace(/^\uFEFF/, '').trim();
    const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const jsonStr = fence && fence[1] ? fence[1].trim() : trimmed;
    parsed = JSON.parse(jsonStr);
  } catch {
    // Fallback to tolerant board parser
    const boardRes = parseBattleBoardDocument(rawText);
    if (boardRes.ok && boardRes.state) {
      return {
        ok: true,
        board: boardRes.state,
        loadedParts: ['Battle Board'],
      };
    }
    return {
      ok: false,
      loadedParts: [],
      error: boardRes.error || 'Could not parse JSON campaign file.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      loadedParts: [],
      error: 'Campaign file must be a JSON object.',
    };
  }

  const obj = parsed as Record<string, unknown>;
  const isBundle =
    obj.format === 'gridkeeper-campaign-bundle' ||
    (obj.board && typeof obj.board === 'object');

  if (isBundle) {
    const loadedParts: string[] = [];
    let board: BattleBoardState | undefined;
    if (obj.board && typeof obj.board === 'object') {
      const boardRes = parseBattleBoardDocument(JSON.stringify(obj.board));
      if (!boardRes.ok || !boardRes.state) {
        return {
          ok: false,
          loadedParts: [],
          error: `Campaign bundle board is invalid: ${boardRes.error}`,
        };
      }
      board = boardRes.state;
      loadedParts.push('Battle Board');
    }

    const questTracker =
      typeof obj.questTracker === 'string'
        ? obj.questTracker
        : typeof obj.quests === 'string'
          ? obj.quests
          : undefined;
    if (questTracker !== undefined) {
      loadedParts.push('Quest Tracker');
    }

    const gmSecrets =
      typeof obj.gmSecrets === 'string'
        ? obj.gmSecrets
        : typeof obj.secrets === 'string'
          ? obj.secrets
          : undefined;
    if (gmSecrets !== undefined) {
      loadedParts.push('GM Secrets (sealed)');
    }

    if (loadedParts.length === 0) {
      return {
        ok: false,
        loadedParts: [],
        error: 'Campaign bundle contained no recognized board or Markdown documents.',
      };
    }

    return {
      ok: true,
      board,
      questTracker,
      gmSecrets,
      loadedParts,
    };
  }

  // Standalone battle board JSON
  const boardRes = parseBattleBoardDocument(rawText);
  if (!boardRes.ok || !boardRes.state) {
    return {
      ok: false,
      loadedParts: [],
      error: boardRes.error || 'Invalid Battle Board JSON.',
    };
  }

  return {
    ok: true,
    board: boardRes.state,
    loadedParts: ['Battle Board'],
  };
}

/**
 * Smart multi-file loader: accepts either a single exported Campaign Bundle (.json)
 * OR 1-3 separate files (.json board + .md/.txt quest tracker + .md/.txt GM secrets).
 */
export function parseMultiFileCampaignImport(
  files: Array<{ name: string; text: string }>
): ParsedCampaignImport {
  if (files.length === 0) {
    return { ok: false, loadedParts: [], error: 'No files selected.' };
  }

  if (files.length === 1) {
    const single = files[0];
    const isMarkdown = /\.(md|markdown)$/i.test(single.name);
    if (!isMarkdown) {
      const bundleAttempt = parseSingleBundleOrBoard(single.text);
      if (bundleAttempt.ok) return bundleAttempt;
    }
    // Single .md or .txt note file
    const looksSecret =
      /secret|gm[-_\s]?note|spoiler|hidden/i.test(single.name) ||
      /^#\s+.*gm\s+secret/im.test(single.text);
    return looksSecret
      ? {
          ok: true,
          gmSecrets: single.text,
          loadedParts: ['GM Secrets (sealed)'],
        }
      : {
          ok: true,
          questTracker: single.text,
          loadedParts: ['Quest Tracker'],
        };
  }

  let board: BattleBoardState | undefined;
  let questTracker: string | undefined;
  let gmSecrets: string | undefined;
  const loadedParts: string[] = [];

  for (const file of files) {
    const lowerName = file.name.toLowerCase();
    const looksJson =
      lowerName.endsWith('.json') || file.text.trim().startsWith('{');

    if (looksJson) {
      const res = parseSingleBundleOrBoard(file.text);
      if (res.ok) {
        if (res.board && !board) {
          board = res.board;
          if (!loadedParts.includes('Battle Board')) {
            loadedParts.push('Battle Board');
          }
        }
        if (res.questTracker !== undefined && questTracker === undefined) {
          questTracker = res.questTracker;
          if (!loadedParts.includes('Quest Tracker')) {
            loadedParts.push('Quest Tracker');
          }
        }
        if (res.gmSecrets !== undefined && gmSecrets === undefined) {
          gmSecrets = res.gmSecrets;
          if (!loadedParts.includes('GM Secrets (sealed)')) {
            loadedParts.push('GM Secrets (sealed)');
          }
        }
        continue;
      }
    }

    const looksSecret =
      /secret|gm[-_\s]?note|spoiler|hidden/i.test(lowerName) ||
      /^#\s+.*gm\s+secret/im.test(file.text);

    if (looksSecret && gmSecrets === undefined) {
      gmSecrets = file.text;
      loadedParts.push('GM Secrets (sealed)');
    } else if (questTracker === undefined) {
      questTracker = file.text;
      loadedParts.push('Quest Tracker');
    } else if (gmSecrets === undefined) {
      gmSecrets = file.text;
      loadedParts.push('GM Secrets (sealed)');
    }
  }

  if (loadedParts.length === 0) {
    return {
      ok: false,
      loadedParts: [],
      error: 'None of the selected files could be recognized as a board JSON or Markdown note.',
    };
  }

  return {
    ok: true,
    board,
    questTracker,
    gmSecrets,
    loadedParts,
  };
}
