import {
  BattleBoardState,
  InteractiveElement,
  MovementLogEntry,
  ObstacleElement,
  TokenEntity,
} from '../types/board';
import { parseCoord } from './coordinates';

/**
 * Extract JSON text safely from a raw Drive file or Google Doc.
 * Handles markdown ```json fences, BOM characters, smart quotes from Docs, and trailing commas.
 */
export function extractJsonString(rawText: string): string {
  let text = rawText.replace(/^\uFEFF/, '').trim();

  // Extract fenced JSON block if an LLM wrote prose + ```json ... ``` in a Google Doc
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    text = fenceMatch[1].trim();
  } else {
    // Fallback: slice from first '{' to last '}' if surrounded by notes
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      text = text.slice(firstBrace, lastBrace + 1);
    }
  }

  // Normalize smart quotes that Google Docs occasionally auto-inserts
  text = text
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'");

  // Strip trailing commas before } or ] (common LLM JSON quirk)
  text = text.replace(/,\s*([}\]])/g, '$1');

  return text;
}

export interface ParseResult {
  ok: boolean;
  state?: BattleBoardState;
  error?: string;
}

/**
 * Parse and normalize a JSON-like battle board document into a strict BattleBoardState.
 */
export function parseBattleBoardDocument(rawText: string): ParseResult {
  if (!rawText || !rawText.trim()) {
    return { ok: false, error: 'Document is empty.' };
  }

  let parsed: unknown;
  try {
    const cleaned = extractJsonString(rawText);
    parsed = JSON.parse(cleaned);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid JSON syntax.';
    return {
      ok: false,
      error: `Could not parse JSON: ${message}`,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Root document must be a JSON object.' };
  }

  const obj = parsed as Record<string, unknown>;
  const rawGrid = (obj.grid && typeof obj.grid === 'object'
    ? obj.grid
    : {}) as Record<string, unknown>;

  const cols = clampInt(rawGrid.cols, 10, 120, 60);
  const rows = clampInt(rawGrid.rows, 10, 120, 60);
  const cellFeet = clampInt(rawGrid.cellFeet, 1, 100, 5);

  const tokens: TokenEntity[] = Array.isArray(obj.tokens)
    ? obj.tokens
        .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
        .map((t, index) => {
          const name = typeof t.name === 'string' && t.name.trim() ? t.name.trim() : `Unit ${index + 1}`;
          const posStr = typeof t.pos === 'string' && parseCoord(t.pos) ? t.pos.trim().toUpperCase() : 'A1';
          const prevPos =
            typeof t.prevPos === 'string' && parseCoord(t.prevPos)
              ? t.prevPos.trim().toUpperCase()
              : undefined;
          const maxHp = Math.max(1, toNumber(t.maxHp, toNumber(t.hp, 20)));
          const hp = Math.max(0, toNumber(t.hp, maxHp));
          const faction = isFaction(t.faction) ? t.faction : 'neutral';

          const rawZ = t.z ?? t.elevation ?? t.altitude;
          const parsedZ =
            rawZ !== undefined && rawZ !== null && rawZ !== ''
              ? clampInt(rawZ, -500, 500, 0)
              : 0;
          const parsedPrevZ =
            t.prevZ !== undefined && t.prevZ !== null && t.prevZ !== ''
              ? clampInt(t.prevZ, -500, 500, 0)
              : undefined;

          return {
            id: typeof t.id === 'string' && t.id.trim() ? t.id.trim() : `token-${index + 1}`,
            name,
            label:
              typeof t.label === 'string' && t.label.trim()
                ? t.label.trim().slice(0, 3).toUpperCase()
                : name.slice(0, 2).toUpperCase(),
            faction,
            pos: posStr,
            ...(parsedZ !== 0 ? { z: parsedZ } : {}),
            prevPos,
            ...(parsedPrevZ !== undefined ? { prevZ: parsedPrevZ } : {}),
            path: Array.isArray(t.path)
              ? t.path
                  .filter((p): p is string => typeof p === 'string' && Boolean(parseCoord(p)))
                  .map((p) => p.trim().toUpperCase())
              : undefined,
            size: clampInt(t.size, 1, 4, 1),
            hp,
            maxHp,
            ac: t.ac !== undefined ? toNumber(t.ac, 10) : undefined,
            initiative:
              t.initiative !== undefined ? toNumber(t.initiative, 10) : undefined,
            speed: t.speed !== undefined ? toNumber(t.speed, 30) : 30,
            vision: clampInt(t.vision, 2, 60, 18),
            facing: isFacing(t.facing) ? t.facing : undefined,
            conditions: Array.isArray(t.conditions)
              ? t.conditions.filter((c): c is string => typeof c === 'string' && Boolean(c.trim()))
              : [],
            tags: sanitizeTags(t.tags),
            notes: typeof t.notes === 'string' ? t.notes : undefined,
            color: typeof t.color === 'string' ? t.color : undefined,
          };
        })
    : [];

  const obstacles: ObstacleElement[] = Array.isArray(obj.obstacles)
    ? obj.obstacles
        .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
        .map((o, index) => {
          const kind = isObstacleKind(o.kind) ? o.kind : 'wall';
          const shape =
            o.shape === 'line' || o.shape === 'rect' || o.shape === 'cells'
              ? o.shape
              : Array.isArray(o.cells)
                ? 'cells'
                : 'line';
          const defaultBlocksLos = kind === 'wall' || kind === 'pillar' || kind === 'door';
          const defaultBlocksMove =
            kind === 'wall' || kind === 'pillar' || kind === 'door' || kind === 'window';

          return {
            id: typeof o.id === 'string' && o.id.trim() ? o.id.trim() : `obs-${index + 1}`,
            name: typeof o.name === 'string' ? o.name : undefined,
            kind,
            shape,
            from: typeof o.from === 'string' ? o.from.trim().toUpperCase() : undefined,
            to: typeof o.to === 'string' ? o.to.trim().toUpperCase() : undefined,
            hollow: Boolean(o.hollow),
            cells: Array.isArray(o.cells)
              ? o.cells
                  .filter((c): c is string => typeof c === 'string' && Boolean(parseCoord(c)))
                  .map((c) => c.trim().toUpperCase())
              : undefined,
            blocksLos: typeof o.blocksLos === 'boolean' ? o.blocksLos : defaultBlocksLos,
            blocksMove: typeof o.blocksMove === 'boolean' ? o.blocksMove : defaultBlocksMove,
            ...(o.heightFt !== undefined
              ? { heightFt: clampInt(o.heightFt, 0, 500, 15) }
              : {}),
            state:
              o.state === 'open' ||
              o.state === 'closed' ||
              o.state === 'locked' ||
              o.state === 'broken'
                ? o.state
                : kind === 'door'
                  ? 'closed'
                  : undefined,
            notes: typeof o.notes === 'string' ? o.notes : undefined,
          };
        })
    : [];

  const interactives: InteractiveElement[] = Array.isArray(obj.interactives)
    ? obj.interactives
        .filter((el): el is Record<string, unknown> => Boolean(el && typeof el === 'object'))
        .map((el, index) => {
          const itemZ =
            el.z !== undefined && el.z !== null && el.z !== ''
              ? clampInt(el.z, -500, 500, 0)
              : 0;
          return {
            id: typeof el.id === 'string' && el.id.trim() ? el.id.trim() : `int-${index + 1}`,
            name:
              typeof el.name === 'string' && el.name.trim()
                ? el.name.trim()
                : `Object ${index + 1}`,
            kind: isInteractiveKind(el.kind) ? el.kind : 'objective',
            pos:
              typeof el.pos === 'string' && parseCoord(el.pos)
                ? el.pos.trim().toUpperCase()
                : 'A1',
            ...(itemZ !== 0 ? { z: itemZ } : {}),
            state: typeof el.state === 'string' ? el.state : 'idle',
            visibleToPlayer:
              typeof el.visibleToPlayer === 'boolean' ? el.visibleToPlayer : true,
            radius: el.radius !== undefined ? clampInt(el.radius, 0, 30, 0) : undefined,
            tags: sanitizeTags(el.tags),
            notes: typeof el.notes === 'string' ? el.notes : undefined,
          };
        })
    : [];

  const log: MovementLogEntry[] = Array.isArray(obj.log)
    ? obj.log
        .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
        .map((entry, index) => ({
          id: typeof entry.id === 'string' ? entry.id : `log-${index + 1}`,
          round: clampInt(entry.round, 1, 9999, 1),
          actor: typeof entry.actor === 'string' ? entry.actor : 'GM',
          action: typeof entry.action === 'string' ? entry.action : 'Updated board',
          from: typeof entry.from === 'string' ? entry.from.toUpperCase() : undefined,
          to: typeof entry.to === 'string' ? entry.to.toUpperCase() : undefined,
          timestamp:
            typeof entry.timestamp === 'string'
              ? entry.timestamp
              : new Date().toISOString(),
        }))
    : [];

  const normalized: BattleBoardState = {
    schemaVersion: typeof obj.schemaVersion === 'string' ? obj.schemaVersion : '1.0',
    title:
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim()
        : 'Untitled Battle Board',
    round: clampInt(obj.round, 1, 9999, 1),
    activeTurnId: typeof obj.activeTurnId === 'string' ? obj.activeTurnId : undefined,
    grid: {
      cols,
      rows,
      cellFeet,
      coordinateOrigin: 'top-left',
    },
    notes: typeof obj.notes === 'string' ? obj.notes : '',
    tokens,
    obstacles,
    interactives,
    log,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
    updatedBy: typeof obj.updatedBy === 'string' ? obj.updatedBy : 'player',
  };

  return { ok: true, state: normalized };
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? Math.round(val) : parseInt(String(val), 10);
  if (Number.isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function toNumber(val: unknown, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function isFaction(val: unknown): val is TokenEntity['faction'] {
  return val === 'player' || val === 'ally' || val === 'enemy' || val === 'neutral';
}

function isFacing(val: unknown): val is NonNullable<TokenEntity['facing']> {
  return (
    val === 'N' ||
    val === 'NE' ||
    val === 'E' ||
    val === 'SE' ||
    val === 'S' ||
    val === 'SW' ||
    val === 'W' ||
    val === 'NW'
  );
}

function isObstacleKind(val: unknown): val is ObstacleElement['kind'] {
  return (
    val === 'wall' ||
    val === 'door' ||
    val === 'window' ||
    val === 'pillar' ||
    val === 'cover' ||
    val === 'difficult' ||
    val === 'hazard' ||
    val === 'water'
  );
}

function isInteractiveKind(val: unknown): val is InteractiveElement['kind'] {
  return (
    val === 'chest' ||
    val === 'trap' ||
    val === 'lever' ||
    val === 'light' ||
    val === 'portal' ||
    val === 'clue' ||
    val === 'objective'
  );
}

function sanitizeTags(val: unknown): Record<string, string | number> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return {};
  const result: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (typeof v === 'string' || typeof v === 'number') {
      result[k] = v;
    } else if (typeof v === 'boolean') {
      result[k] = v ? 'Yes' : 'No';
    }
  }
  return result;
}

export type StarterPresetId = 'watchtower' | 'town' | 'corridor' | 'blank';

export function createStarterBoard(preset: StarterPresetId = 'watchtower'): BattleBoardState {
  const now = new Date().toISOString();

  if (preset === 'town') {
    return {
      schemaVersion: '1.0',
      title: 'Alderford — Market Square & Tavern',
      round: 1,
      activeTurnId: 'hero-lyra',
      grid: { cols: 60, rows: 60, cellFeet: 5, coordinateOrigin: 'top-left' },
      notes:
        'Late afternoon in Alderford Market Square. Lanterns are being lit outside the Copper Kettle Tavern (I10-O16). Town watch patrols the east gate.',
      tokens: [
        {
          id: 'hero-lyra',
          name: 'Lyra Vance',
          label: 'LV',
          faction: 'player',
          pos: 'Q16',
          size: 1,
          hp: 34,
          maxHp: 34,
          ac: 16,
          speed: 30,
          vision: 22,
          conditions: [],
          tags: { Gold: '42 gp', Arrows: 18, Status: 'Unarmed' },
          notes: 'Just stepped onto the cobblestone plaza.',
        },
        {
          id: 'npc-innkeeper',
          name: 'Maren (Innkeeper)',
          label: 'MK',
          faction: 'neutral',
          pos: 'L13',
          size: 1,
          hp: 12,
          maxHp: 12,
          ac: 10,
          speed: 30,
          vision: 12,
          conditions: [],
          tags: { Role: 'Tavern Owner', Mood: 'Helpful' },
        },
        {
          id: 'npc-smith',
          name: 'Dorin (Blacksmith)',
          label: 'DS',
          faction: 'neutral',
          pos: 'X13',
          size: 1,
          hp: 26,
          maxHp: 26,
          ac: 13,
          speed: 30,
          vision: 14,
          conditions: [],
          tags: { Shop: 'Forge Open' },
        },
        {
          id: 'ally-guard',
          name: 'Watch Sergeant Hale',
          label: 'SH',
          faction: 'ally',
          pos: 'U20',
          prevPos: 'W20',
          path: ['W20', 'U20'],
          size: 1,
          hp: 32,
          maxHp: 32,
          ac: 16,
          speed: 30,
          vision: 18,
          conditions: ['On Patrol'],
          tags: { Alert: 'Calm' },
        },
        {
          id: 'enemy-pickpocket',
          name: 'Hooded Figure',
          label: 'HF',
          faction: 'enemy',
          pos: 'M21',
          prevPos: 'J22',
          path: ['J22', 'M21'],
          size: 1,
          hp: 18,
          maxHp: 18,
          ac: 14,
          speed: 35,
          vision: 16,
          conditions: ['Watching Plaza'],
          tags: { Disguise: 'Merchant Cloak' },
        },
      ],
      obstacles: [
        {
          id: 'tavern-walls',
          name: 'Copper Kettle Tavern',
          kind: 'wall',
          shape: 'rect',
          from: 'I10',
          to: 'O16',
          hollow: true,
          blocksLos: true,
          blocksMove: true,
        },
        {
          id: 'tavern-door',
          name: 'Tavern Front Door',
          kind: 'door',
          shape: 'cells',
          cells: ['O13'],
          blocksLos: false,
          blocksMove: false,
          state: 'open',
        },
        {
          id: 'tavern-windows',
          name: 'Tavern Windows',
          kind: 'window',
          shape: 'cells',
          cells: ['O11', 'O15', 'L16'],
          blocksLos: false,
          blocksMove: true,
        },
        {
          id: 'smithy-walls',
          name: 'Alderford Smithy',
          kind: 'wall',
          shape: 'rect',
          from: 'V10',
          to: 'AA15',
          hollow: true,
          blocksLos: true,
          blocksMove: true,
        },
        {
          id: 'smithy-door',
          name: 'Forge Archway',
          kind: 'door',
          shape: 'cells',
          cells: ['V13'],
          blocksLos: false,
          blocksMove: false,
          state: 'open',
        },
        {
          id: 'guardhouse-walls',
          name: 'South Guardhouse',
          kind: 'wall',
          shape: 'rect',
          from: 'T22',
          to: 'Z26',
          hollow: true,
          blocksLos: true,
          blocksMove: true,
        },
        {
          id: 'guardhouse-door',
          name: 'Guardhouse Door',
          kind: 'door',
          shape: 'cells',
          cells: ['V22'],
          blocksLos: true,
          blocksMove: true,
          state: 'closed',
        },
        {
          id: 'fountain-water',
          name: 'Town Fountain',
          kind: 'water',
          shape: 'rect',
          from: 'R14',
          to: 'S15',
          hollow: false,
          blocksLos: false,
          blocksMove: true,
        },
        {
          id: 'market-stalls',
          name: 'Market Stalls',
          kind: 'cover',
          shape: 'cells',
          cells: ['P19', 'Q19', 'R19', 'N20', 'N21'],
          blocksLos: false,
          blocksMove: true,
        },
      ],
      interactives: [
        {
          id: 'int-noticeboard',
          name: 'Bounty Notice Board',
          kind: 'clue',
          pos: 'P15',
          state: 'posted',
          visibleToPlayer: true,
          tags: { Notices: 3 },
          notes: 'Contains missing caravan flyer and curfew notice.',
        },
        {
          id: 'int-lantern-1',
          name: 'Tavern Lantern',
          kind: 'light',
          pos: 'P13',
          state: 'lit',
          visibleToPlayer: true,
          radius: 5,
        },
        {
          id: 'int-forge-hearth',
          name: 'Smithy Forge',
          kind: 'light',
          pos: 'Y12',
          state: 'lit',
          visibleToPlayer: true,
          radius: 4,
        },
      ],
      log: [
        {
          id: 'log-town-1',
          round: 1,
          actor: 'GM',
          action: 'Loaded Alderford Market Square (60x60 town map).',
          timestamp: now,
        },
      ],
      updatedAt: now,
      updatedBy: 'gm',
    };
  }

  if (preset === 'blank') {
    return {
      schemaVersion: '1.0',
      title: 'Open 60x60 Tactical Field',
      round: 1,
      activeTurnId: 'hero-1',
      grid: { cols: 60, rows: 60, cellFeet: 5, coordinateOrigin: 'top-left' },
      notes: 'Blank 60x60 line-of-sight grid ready for solo play or LLM GM setup.',
      tokens: [
        {
          id: 'hero-1',
          name: 'Vanguard',
          label: 'VG',
          faction: 'player',
          pos: 'M14',
          size: 1,
          hp: 34,
          maxHp: 34,
          ac: 16,
          speed: 30,
          vision: 18,
          conditions: [],
          tags: { Torch: 'Lit', Rations: 4 },
        },
      ],
      obstacles: [],
      interactives: [],
      log: [
        {
          id: 'log-init',
          round: 1,
          actor: 'System',
          action: 'Initialized blank 60x60 tactical grid.',
          timestamp: now,
        },
      ],
      updatedAt: now,
      updatedBy: 'player',
    };
  }

  if (preset === 'corridor') {
    return {
      schemaVersion: '1.0',
      title: 'Vault Corridor Ambush',
      round: 1,
      activeTurnId: 'pc-kael',
      grid: { cols: 60, rows: 60, cellFeet: 5, coordinateOrigin: 'top-left' },
      notes:
        'Narrow subterranean approach toward the sealed vault. Smoke drifts from the eastern alcove.',
      tokens: [
        {
          id: 'pc-kael',
          name: 'Kaelen Ward',
          label: 'KW',
          faction: 'player',
          pos: 'H15',
          prevPos: 'F15',
          path: ['F15', 'H15'],
          size: 1,
          hp: 42,
          maxHp: 42,
          ac: 18,
          speed: 30,
          vision: 16,
          conditions: ['Shield Raised'],
          tags: { Stamina: '3/3', Lantern: 'Hooded' },
          notes: 'Holding front line with polearm.',
        },
        {
          id: 'enemy-crossbow',
          name: 'Vault Marksman',
          label: 'M1',
          faction: 'enemy',
          pos: 'U14',
          size: 1,
          hp: 19,
          maxHp: 19,
          ac: 14,
          speed: 30,
          vision: 18,
          conditions: ['Half Cover'],
          tags: { Bolts: 11, Alert: 'Spotted party' },
        },
        {
          id: 'enemy-warden',
          name: 'Iron Sentinel',
          label: 'IS',
          faction: 'enemy',
          pos: 'S16',
          prevPos: 'T16',
          path: ['T16', 'S16'],
          size: 2,
          hp: 58,
          maxHp: 64,
          ac: 17,
          speed: 20,
          vision: 12,
          conditions: [],
          tags: { Armor: 'Plated', Weakpoint: 'Rear Hinge' },
        },
      ],
      obstacles: [
        {
          id: 'corridor-north',
          name: 'North Vault Wall',
          kind: 'wall',
          shape: 'line',
          from: 'E12',
          to: 'Z12',
          blocksLos: true,
          blocksMove: true,
        },
        {
          id: 'corridor-south',
          name: 'South Vault Wall',
          kind: 'wall',
          shape: 'line',
          from: 'E19',
          to: 'Z19',
          blocksLos: true,
          blocksMove: true,
        },
        {
          id: 'vault-west-wall',
          name: 'Entry Bulkhead',
          kind: 'wall',
          shape: 'line',
          from: 'E12',
          to: 'E19',
          blocksLos: true,
          blocksMove: true,
        },
        {
          id: 'vault-east-wall',
          name: 'Vault Chamber Wall',
          kind: 'wall',
          shape: 'line',
          from: 'Z12',
          to: 'Z19',
          blocksLos: true,
          blocksMove: true,
        },
        {
          id: 'pillar-1',
          name: 'Cracked Column',
          kind: 'pillar',
          shape: 'cells',
          cells: ['L14', 'L17', 'P14', 'P17'],
          blocksLos: true,
          blocksMove: true,
        },
        {
          id: 'barricade-1',
          name: 'Overturned Cart',
          kind: 'cover',
          shape: 'line',
          from: 'T13',
          to: 'T15',
          blocksLos: false,
          blocksMove: true,
          notes: 'Provides half cover without breaking sightlines.',
        },
        {
          id: 'door-vault',
          name: 'Reinforced Vault Door',
          kind: 'door',
          shape: 'cells',
          cells: ['Z15', 'Z16'],
          blocksLos: true,
          blocksMove: true,
          state: 'locked',
        },
      ],
      interactives: [
        {
          id: 'trap-wire',
          name: 'Tripwire Dart Rig',
          kind: 'trap',
          pos: 'N15',
          state: 'armed',
          visibleToPlayer: true,
          tags: { DetectDC: 14, Damage: '2d6 piercing' },
        },
        {
          id: 'lever-gate',
          name: 'Counterweight Lever',
          kind: 'lever',
          pos: 'W13',
          state: 'up',
          visibleToPlayer: true,
          notes: 'Unlocks the Reinforced Vault Door at Z15-Z16.',
        },
      ],
      log: [
        {
          id: 'log-c1',
          round: 1,
          actor: 'Kaelen Ward',
          action: 'Advanced F15 -> H15 (10 ft)',
          from: 'F15',
          to: 'H15',
          timestamp: now,
        },
        {
          id: 'log-c2',
          round: 1,
          actor: 'Iron Sentinel',
          action: 'Stepped T16 -> S16 to guard barricade',
          from: 'T16',
          to: 'S16',
          timestamp: now,
        },
      ],
      updatedAt: now,
      updatedBy: 'gm',
    };
  }

  // Default: The Sunken Watchtower (60x60 with active sector in H6..AE28)
  return {
    schemaVersion: '1.0',
    title: 'Sunken Watchtower — Courtyard & Crypt',
    round: 3,
    activeTurnId: 'hero-lyra',
    grid: {
      cols: 60,
      rows: 60,
      cellFeet: 5,
      coordinateOrigin: 'top-left',
    },
    notes:
      'Rain falls over the ruined watchtower courtyard. The eastern crypt gate (U16) is sealed; the iron winch at R10 releases the bars.',
    tokens: [
      {
        id: 'hero-lyra',
        name: 'Lyra Vance',
        label: 'LV',
        faction: 'player',
        pos: 'L15',
        prevPos: 'I17',
        path: ['I17', 'J16', 'L15'],
        size: 1,
        hp: 29,
        maxHp: 34,
        ac: 16,
        initiative: 19,
        speed: 30,
        vision: 20,
        facing: 'E',
        conditions: ['Concentrating'],
        tags: { Arrows: 14, Slots: '2/4', Torch: 'Lit' },
        notes: 'Scouted courtyard edge; clear shot toward brazier.',
      },
      {
        id: 'hero-bram',
        name: 'Bram Stone',
        label: 'BS',
        faction: 'player',
        pos: 'N18',
        prevPos: 'K18',
        path: ['K18', 'N18'],
        size: 1,
        hp: 41,
        maxHp: 46,
        ac: 18,
        initiative: 13,
        speed: 25,
        vision: 14,
        facing: 'NE',
        conditions: ['Second Wind Used'],
        tags: { Shield: '+2 AC', Potions: 2 },
        notes: 'Advancing along south wall rubble.',
      },
      {
        id: 'ally-pip',
        name: 'Pip (Owl Familiar)',
        label: 'OW',
        faction: 'ally',
        pos: 'Q11',
        z: 20,
        prevPos: 'M11',
        path: ['M11', 'Q11'],
        size: 1,
        hp: 4,
        maxHp: 4,
        ac: 12,
        initiative: 21,
        speed: 60,
        vision: 24,
        conditions: ['Airborne'],
        tags: { Sight: 'Over 15ft walls' },
      },
      {
        id: 'enemy-archer',
        name: 'Ashbound Archer',
        label: 'A1',
        faction: 'enemy',
        pos: 'T13',
        prevPos: 'V12',
        path: ['V12', 'T13'],
        size: 1,
        hp: 16,
        maxHp: 22,
        ac: 14,
        initiative: 16,
        speed: 30,
        vision: 18,
        facing: 'W',
        conditions: ['Half Cover'],
        tags: { Quiver: 8, Morale: 'Steady' },
      },
      {
        id: 'enemy-stalker',
        name: 'Crypt Stalker',
        label: 'CS',
        faction: 'enemy',
        pos: 'R20',
        prevPos: 'T22',
        path: ['T22', 'R20'],
        size: 1,
        hp: 24,
        maxHp: 28,
        ac: 15,
        initiative: 15,
        speed: 35,
        vision: 16,
        facing: 'NW',
        conditions: ['Stealthed'],
        tags: { Venom: 'Charged' },
        notes: 'Flanking behind the broken south pillar.',
      },
      {
        id: 'enemy-captain',
        name: 'Warden Husk',
        label: 'WH',
        faction: 'enemy',
        pos: 'X16',
        size: 2,
        hp: 54,
        maxHp: 60,
        ac: 17,
        initiative: 9,
        speed: 20,
        vision: 15,
        facing: 'W',
        conditions: ['Guarding Gate'],
        tags: { Aura: '10 ft Chill' },
      },
    ],
    obstacles: [
      {
        id: 'wall-north-outer',
        name: 'North Courtyard Wall',
        kind: 'wall',
        shape: 'line',
        from: 'H8',
        to: 'AA8',
        blocksLos: true,
        blocksMove: true,
      },
      {
        id: 'wall-south-outer',
        name: 'South Courtyard Wall',
        kind: 'wall',
        shape: 'line',
        from: 'H24',
        to: 'AA24',
        blocksLos: true,
        blocksMove: true,
      },
      {
        id: 'wall-west-upper',
        name: 'West Gatehouse North',
        kind: 'wall',
        shape: 'line',
        from: 'H8',
        to: 'H14',
        blocksLos: true,
        blocksMove: true,
      },
      {
        id: 'wall-west-lower',
        name: 'West Gatehouse South',
        kind: 'wall',
        shape: 'line',
        from: 'H18',
        to: 'H24',
        blocksLos: true,
        blocksMove: true,
      },
      {
        id: 'wall-crypt-upper',
        name: 'Inner Sanctum North Wall',
        kind: 'wall',
        shape: 'line',
        from: 'U8',
        to: 'U14',
        blocksLos: true,
        blocksMove: true,
      },
      {
        id: 'wall-crypt-lower',
        name: 'Inner Sanctum South Wall',
        kind: 'wall',
        shape: 'line',
        from: 'U18',
        to: 'U24',
        blocksLos: true,
        blocksMove: true,
      },
      {
        id: 'wall-east-back',
        name: 'Sanctum Rear Wall',
        kind: 'wall',
        shape: 'line',
        from: 'AA8',
        to: 'AA24',
        blocksLos: true,
        blocksMove: true,
      },
      {
        id: 'door-crypt-gate',
        name: 'Iron Crypt Portcullis',
        kind: 'door',
        shape: 'cells',
        cells: ['U15', 'U16', 'U17'],
        blocksLos: true,
        blocksMove: true,
        state: 'closed',
        notes: 'Controlled by the iron winch at R10 or DC 16 Athletics.',
      },
      {
        id: 'window-slits',
        name: 'Arrow Slit Embrasures',
        kind: 'window',
        shape: 'cells',
        cells: ['U11', 'U21'],
        blocksLos: false,
        blocksMove: true,
        notes: 'Allows line of sight and ranged fire; blocks passage.',
      },
      {
        id: 'pillars-courtyard',
        name: 'Weathered Stone Pillars',
        kind: 'pillar',
        shape: 'cells',
        cells: ['N12', 'N20', 'Q15', 'Q19'],
        blocksLos: true,
        blocksMove: true,
      },
      {
        id: 'cover-rubble',
        name: 'Collapsed Masonry',
        kind: 'cover',
        shape: 'cells',
        cells: ['O16', 'O17', 'S13', 'S14'],
        blocksLos: false,
        blocksMove: false,
        notes: 'Half cover; does not block line of sight.',
      },
      {
        id: 'trench-flooded',
        name: 'Flooded Drainage Trench',
        kind: 'water',
        shape: 'line',
        from: 'P9',
        to: 'P13',
        blocksLos: false,
        blocksMove: false,
        notes: 'Difficult terrain (2x movement cost).',
      },
      {
        id: 'hazard-oil',
        name: 'Slick Tar Pool',
        kind: 'hazard',
        shape: 'rect',
        from: 'R16',
        to: 'S17',
        hollow: false,
        blocksLos: false,
        blocksMove: false,
        notes: 'Ignites on fire damage.',
      },
    ],
    interactives: [
      {
        id: 'int-brazier',
        name: 'Courtyard Brazier',
        kind: 'light',
        pos: 'P16',
        state: 'lit',
        visibleToPlayer: true,
        radius: 6,
        tags: { Illumination: 'Bright 30 ft' },
      },
      {
        id: 'int-winch',
        name: 'Portcullis Winch',
        kind: 'lever',
        pos: 'R10',
        state: 'locked',
        visibleToPlayer: true,
        tags: { LinkedTo: 'U15-U17 Gate' },
        notes: '1 action to crank open the Iron Crypt Portcullis.',
      },
      {
        id: 'int-chest',
        name: 'Watchman Supply Chest',
        kind: 'chest',
        pos: 'Y10',
        state: 'locked',
        visibleToPlayer: true,
        tags: { LockDC: 15 },
      },
      {
        id: 'int-trap',
        name: 'Flagstone Spike Trap',
        kind: 'trap',
        pos: 'T16',
        state: 'armed',
        visibleToPlayer: true,
        tags: { DetectDC: 14, Save: 'DEX 13' },
      },
      {
        id: 'int-shrine',
        name: 'Sunken Waystone',
        kind: 'objective',
        pos: 'Y16',
        state: 'dormant',
        visibleToPlayer: true,
        radius: 3,
        tags: { Goal: 'Activate with Sigil' },
      },
    ],
    log: [
      {
        id: 'log-1',
        round: 2,
        actor: 'Ashbound Archer',
        action: 'Moved V12 -> T13 behind collapsed masonry (10 ft)',
        from: 'V12',
        to: 'T13',
        timestamp: now,
      },
      {
        id: 'log-2',
        round: 2,
        actor: 'Crypt Stalker',
        action: 'Flanked T22 -> R20 and entered stealth (10 ft)',
        from: 'T22',
        to: 'R20',
        timestamp: now,
      },
      {
        id: 'log-3',
        round: 3,
        actor: 'Lyra Vance',
        action: 'Moved I17 -> L15 (15 ft) with clear sightline to P16',
        from: 'I17',
        to: 'L15',
        timestamp: now,
      },
    ],
    updatedAt: now,
    updatedBy: 'gm',
  };
}
