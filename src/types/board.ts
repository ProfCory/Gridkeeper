export type TokenFaction = 'player' | 'ally' | 'enemy' | 'neutral';

export type CardinalFacing = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';

export interface TokenEntity {
  id: string;
  name: string;
  label: string;
  faction: TokenFaction;
  pos: string; // Chess-like coordinate e.g. "K14" or "AA32"
  z?: number; // Optional vertical elevation/depth in feet (>0 flying, <0 tunneling, 0/undefined = ground)
  prevPos?: string;
  prevZ?: number;
  path?: string[];
  size?: number; // Grid cells per side (1 = 1x1, 2 = 2x2, 3 = 3x3)
  hp: number;
  maxHp: number;
  ac?: number;
  initiative?: number;
  speed?: number; // Feet per round (e.g. 30 = 6 cells)
  vision?: number; // Vision radius in grid cells (default 18)
  facing?: CardinalFacing;
  conditions?: string[];
  tags?: Record<string, string | number>; // Freeform trackable context tags (Ammo, SpellSlots, Focus, etc.)
  notes?: string;
  color?: string;
}

export type ObstacleKind =
  | 'wall'
  | 'door'
  | 'window'
  | 'pillar'
  | 'cover'
  | 'difficult'
  | 'hazard'
  | 'water';

export type ObstacleShape = 'line' | 'rect' | 'cells';

export interface ObstacleElement {
  id: string;
  name?: string;
  kind: ObstacleKind;
  shape: ObstacleShape;
  from?: string;
  to?: string;
  hollow?: boolean;
  cells?: string[];
  blocksLos: boolean;
  blocksMove: boolean;
  heightFt?: number; // Optional vertical height in feet for 3D flying LOS clearance (default 15 for walls/pillars/doors, 5 for cover/windows)
  state?: 'open' | 'closed' | 'locked' | 'broken';
  notes?: string;
}

export type InteractiveKind =
  | 'chest'
  | 'trap'
  | 'lever'
  | 'light'
  | 'portal'
  | 'clue'
  | 'objective';

export interface InteractiveElement {
  id: string;
  name: string;
  kind: InteractiveKind;
  pos: string;
  z?: number; // Optional elevation/depth in feet (0/undefined = ground)
  state: string;
  visibleToPlayer?: boolean;
  radius?: number; // Light or aura radius in grid cells
  tags?: Record<string, string | number>;
  notes?: string;
}

export interface MovementLogEntry {
  id: string;
  round: number;
  actor: string;
  action: string;
  from?: string;
  to?: string;
  timestamp: string;
}

export interface GridConfig {
  cols: number;
  rows: number;
  cellFeet: number;
  coordinateOrigin: 'top-left';
}

export interface BattleBoardState {
  schemaVersion: string;
  title: string;
  round: number;
  activeTurnId?: string;
  grid: GridConfig;
  notes?: string;
  tokens: TokenEntity[];
  obstacles: ObstacleElement[];
  interactives: InteractiveElement[];
  log: MovementLogEntry[];
  updatedAt?: string;
  updatedBy?: string;
}

export type BoardToolMode =
  | 'select'
  | 'move'
  | 'los'
  | 'wall'
  | 'obstacle'
  | 'interactive'
  | 'token'
  | 'erase';

export type InspectorTab = 'entities' | 'tools' | 'prompt' | 'schema';

export type ZLayerFilter = 'all' | 'air' | 'ground' | 'sub';

export interface DriveFileSummary {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface GridPoint {
  x: number; // 0-indexed column
  y: number; // 0-indexed row
}

export interface LineOfSightResult {
  clear: boolean;
  inCover: boolean;
  distanceCells: number;
  distanceFeet: number;
  euclideanFeet: number;
  verticalDeltaFeet: number;
  rayCells: GridPoint[];
  coverAt?: {
    coord: string;
    obstacleName: string;
  };
  blockedAt?: {
    coord: string;
    x: number;
    y: number;
    obstacleName: string;
    obstacleKind: ObstacleKind;
  };
}
