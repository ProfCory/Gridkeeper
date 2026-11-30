import {
  GridConfig,
  GridPoint,
  LineOfSightResult,
  ObstacleElement,
  ObstacleKind,
} from '../types/board';

/**
 * Convert 0-based column index to chess/spreadsheet column letters:
 * 0 -> "A", 25 -> "Z", 26 -> "AA", 59 -> "BH"
 */
export function colIndexToLabel(col: number): string {
  if (col < 0) return 'A';
  let n = col + 1;
  let label = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

/**
 * Convert column letter string ("A".."BH") to 0-based column index.
 */
export function labelToColIndex(label: string): number {
  const clean = label.trim().toUpperCase();
  if (!/^[A-Z]+$/.test(clean)) return -1;
  let result = 0;
  for (let i = 0; i < clean.length; i++) {
    result = result * 26 + (clean.charCodeAt(i) - 64);
  }
  return result - 1;
}

/**
 * Convert 0-based (x, y) grid coordinates to chess-like notation ("A1".."BH60").
 */
export function toCoord(x: number, y: number): string {
  return `${colIndexToLabel(x)}${y + 1}`;
}

/**
 * Parse chess-like coordinate string ("K14", "AA32") into 0-based { x, y }.
 */
export function parseCoord(coord: string | undefined | null): GridPoint | null {
  if (!coord || typeof coord !== 'string') return null;
  const match = coord.trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
  if (!match) return null;
  const x = labelToColIndex(match[1]);
  const y = parseInt(match[2], 10) - 1;
  if (x < 0 || y < 0 || Number.isNaN(y)) return null;
  return { x, y };
}

export function pointKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function isInBounds(x: number, y: number, grid: GridConfig): boolean {
  return x >= 0 && y >= 0 && x < grid.cols && y < grid.rows;
}

/**
 * Bresenham's line algorithm returning every grid cell along a segment (inclusive).
 */
export function getLineCells(a: GridPoint, b: GridPoint): GridPoint[] {
  const points: GridPoint[] = [];
  let x0 = a.x;
  let y0 = a.y;
  const x1 = b.x;
  const y1 = b.y;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    points.push({ x: x0, y: y0 });
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
  return points;
}

/**
 * Expand an ObstacleElement (line, rect, or cells) into concrete grid points.
 */
export function expandObstacleCells(
  obstacle: ObstacleElement,
  grid: GridConfig
): GridPoint[] {
  const raw: GridPoint[] = [];

  if (obstacle.shape === 'cells' && Array.isArray(obstacle.cells)) {
    for (const c of obstacle.cells) {
      const p = parseCoord(c);
      if (p && isInBounds(p.x, p.y, grid)) raw.push(p);
    }
  } else if (obstacle.shape === 'line') {
    const start = parseCoord(obstacle.from);
    const end = parseCoord(obstacle.to || obstacle.from);
    if (start && end) {
      for (const p of getLineCells(start, end)) {
        if (isInBounds(p.x, p.y, grid)) raw.push(p);
      }
    }
  } else if (obstacle.shape === 'rect') {
    const start = parseCoord(obstacle.from);
    const end = parseCoord(obstacle.to || obstacle.from);
    if (start && end) {
      const minX = Math.max(0, Math.min(start.x, end.x));
      const maxX = Math.min(grid.cols - 1, Math.max(start.x, end.x));
      const minY = Math.max(0, Math.min(start.y, end.y));
      const maxY = Math.min(grid.rows - 1, Math.max(start.y, end.y));
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          if (
            !obstacle.hollow ||
            x === minX ||
            x === maxX ||
            y === minY ||
            y === maxY
          ) {
            raw.push({ x, y });
          }
        }
      }
    }
  }

  return raw;
}

export interface CellObstacleInfo {
  obstacle: ObstacleElement;
  blocksLos: boolean;
  blocksMove: boolean;
}

/**
 * Build a fast lookup map of cellKey ("x,y") -> obstacles occupying that cell.
 */
export function buildObstacleMap(
  obstacles: ObstacleElement[],
  grid: GridConfig
): Map<string, CellObstacleInfo[]> {
  const map = new Map<string, CellObstacleInfo[]>();
  for (const obs of obstacles) {
    const isOpenDoor = obs.kind === 'door' && obs.state === 'open';
    const isBroken = obs.state === 'broken';
    const effectiveBlocksLos = isOpenDoor || isBroken ? false : obs.blocksLos;
    const effectiveBlocksMove = isOpenDoor || isBroken ? false : obs.blocksMove;

    const cells = expandObstacleCells(obs, grid);
    for (const pt of cells) {
      const key = pointKey(pt.x, pt.y);
      const list = map.get(key);
      const entry: CellObstacleInfo = {
        obstacle: obs,
        blocksLos: effectiveBlocksLos,
        blocksMove: effectiveBlocksMove,
      };
      if (list) {
        list.push(entry);
      } else {
        map.set(key, [entry]);
      }
    }
  }
  return map;
}

/**
 * Format vertical elevation/depth in feet ("+20 ft", "-10 ft", "0 ft").
 */
export function formatZFeet(z?: number): string {
  const val = z ?? 0;
  if (val > 0) return `+${val} ft`;
  if (val < 0) return `${val} ft`;
  return '0 ft';
}

/**
 * Compact Z-axis marker for map tags & rosters ("▲+20ft", "▼-10ft", or empty for ground).
 */
export function formatZCompact(z?: number): string {
  const val = z ?? 0;
  if (val > 0) return `▲+${val}ft`;
  if (val < 0) return `▼${val}ft`;
  return '';
}

/**
 * Return vertical stratum classification for filtering & styling.
 */
export function getZStratum(z?: number): 'air' | 'ground' | 'sub' {
  const val = z ?? 0;
  if (val > 0) return 'air';
  if (val < 0) return 'sub';
  return 'ground';
}

/**
 * Default obstacle height in feet used when checking elevated (flying) sightlines.
 */
export function getObstacleHeightFt(obs: ObstacleElement): number {
  if (typeof obs.heightFt === 'number' && Number.isFinite(obs.heightFt)) {
    return obs.heightFt;
  }
  switch (obs.kind) {
    case 'wall':
    case 'pillar':
    case 'door':
      return 15;
    case 'window':
    case 'cover':
      return 5;
    default:
      return 0;
  }
}

/**
 * Check if a cell blocks line of sight at a given ray altitude (in feet) and return the first blocking obstacle.
 */
export function getLosBlockerAt(
  x: number,
  y: number,
  obstacleMap: Map<string, CellObstacleInfo[]>,
  rayZ = 0
): { obstacleName: string; obstacleKind: ObstacleKind } | null {
  const entries = obstacleMap.get(pointKey(x, y));
  if (!entries) return null;
  for (const entry of entries) {
    if (entry.blocksLos) {
      const heightFt = getObstacleHeightFt(entry.obstacle);
      // Flying ray clears obstacle if strictly above its height
      if (rayZ > heightFt) continue;
      return {
        obstacleName: entry.obstacle.name || entry.obstacle.kind,
        obstacleKind: entry.obstacle.kind,
      };
    }
  }
  return null;
}

/**
 * Check if a cell grants cover at a given ray altitude without blocking line of sight.
 */
export function getCoverAt(
  x: number,
  y: number,
  obstacleMap: Map<string, CellObstacleInfo[]>,
  rayZ = 0
): { obstacleName: string; obstacleKind: ObstacleKind } | null {
  const entries = obstacleMap.get(pointKey(x, y));
  if (!entries) return null;
  for (const entry of entries) {
    if (
      !entry.blocksLos &&
      (entry.obstacle.kind === 'cover' || entry.obstacle.kind === 'window')
    ) {
      const heightFt = getObstacleHeightFt(entry.obstacle);
      if (rayZ > heightFt) continue;
      return {
        obstacleName: entry.obstacle.name || entry.obstacle.kind,
        obstacleKind: entry.obstacle.kind,
      };
    }
  }
  return null;
}

/**
 * Supercover / fine-step raycast from center of cell A to center of cell B,
 * with optional Z-axis elevation/depth (flying clears lower walls/cover; tunneling is blocked by earth).
 */
export function checkLineOfSight(
  from: GridPoint,
  to: GridPoint,
  obstacleMap: Map<string, CellObstacleInfo[]>,
  cellFeet: number,
  fromZ = 0,
  toZ = 0
): LineOfSightResult {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dzFeet = toZ - fromZ;
  const absDzFeet = Math.abs(dzFeet);
  const horizCells = Math.max(Math.abs(dx), Math.abs(dy));
  const horizFeet = horizCells * cellFeet;
  const distanceFeet = Math.max(horizFeet, absDzFeet);
  const distanceCells = Math.ceil(distanceFeet / Math.max(1, cellFeet));
  const euclideanFeet = Math.round(
    Math.hypot(Math.hypot(dx, dy) * cellFeet, absDzFeet)
  );

  const rayCells = getLineCells(from, to);

  // Subterranean earth blocks LOS between underground (<0) and surface/air (>=0)
  if ((fromZ < 0 && toZ >= 0) || (fromZ >= 0 && toZ < 0)) {
    return {
      clear: false,
      inCover: false,
      distanceCells,
      distanceFeet,
      euclideanFeet,
      verticalDeltaFeet: dzFeet,
      rayCells,
      blockedAt: {
        coord: toCoord(to.x, to.y),
        x: to.x,
        y: to.y,
        obstacleName: 'Subterranean earth',
        obstacleKind: 'wall',
      },
    };
  }

  // Separate subterranean strata (>10 ft depth separation) block LOS through rock
  if (fromZ < 0 && toZ < 0 && absDzFeet > 10) {
    return {
      clear: false,
      inCover: false,
      distanceCells,
      distanceFeet,
      euclideanFeet,
      verticalDeltaFeet: dzFeet,
      rayCells,
      blockedAt: {
        coord: toCoord(to.x, to.y),
        x: to.x,
        y: to.y,
        obstacleName: `Rock stratum (${absDzFeet} ft vertical gap)`,
        obstacleKind: 'wall',
      },
    };
  }

  const steps = Math.max(Math.abs(dx), Math.abs(dy)) * 4;
  if (steps === 0) {
    return {
      clear: true,
      inCover: false,
      distanceCells,
      distanceFeet,
      euclideanFeet,
      verticalDeltaFeet: dzFeet,
      rayCells,
    };
  }

  let prevCx = from.x;
  let prevCy = from.y;
  let firstCover: { coord: string; obstacleName: string } | undefined;

  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const sampleX = from.x + 0.5 + dx * t;
    const sampleY = from.y + 0.5 + dy * t;
    const rayZ = fromZ + dzFeet * t;
    const cx = Math.floor(sampleX);
    const cy = Math.floor(sampleY);

    if (cx === from.x && cy === from.y) continue;
    if (cx === to.x && cy === to.y) break;

    if (cx !== prevCx && cy !== prevCy) {
      const b1 = getLosBlockerAt(cx, prevCy, obstacleMap, rayZ);
      const b2 = getLosBlockerAt(prevCx, cy, obstacleMap, rayZ);
      if (b1 && b2) {
        return {
          clear: false,
          inCover: false,
          distanceCells,
          distanceFeet,
          euclideanFeet,
          verticalDeltaFeet: dzFeet,
          rayCells,
          blockedAt: {
            coord: toCoord(cx, prevCy),
            x: cx,
            y: prevCy,
            obstacleName: b1.obstacleName,
            obstacleKind: b1.obstacleKind,
          },
        };
      }
    }

    const blocker = getLosBlockerAt(cx, cy, obstacleMap, rayZ);
    if (blocker) {
      return {
        clear: false,
        inCover: false,
        distanceCells,
        distanceFeet,
        euclideanFeet,
        verticalDeltaFeet: dzFeet,
        rayCells,
        blockedAt: {
          coord: toCoord(cx, cy),
          x: cx,
          y: cy,
          obstacleName: blocker.obstacleName,
          obstacleKind: blocker.obstacleKind,
        },
      };
    }

    if (!firstCover) {
      const cover = getCoverAt(cx, cy, obstacleMap, rayZ);
      if (cover) {
        firstCover = {
          coord: toCoord(cx, cy),
          obstacleName: cover.obstacleName,
        };
      }
    }

    prevCx = cx;
    prevCy = cy;
  }

  // Also mark cover if the target cell itself sits inside a cover tile at target elevation
  if (!firstCover) {
    const targetCover = getCoverAt(to.x, to.y, obstacleMap, toZ);
    if (targetCover) {
      firstCover = {
        coord: toCoord(to.x, to.y),
        obstacleName: targetCover.obstacleName,
      };
    }
  }

  return {
    clear: true,
    inCover: Boolean(firstCover),
    coverAt: firstCover,
    distanceCells,
    distanceFeet,
    euclideanFeet,
    verticalDeltaFeet: dzFeet,
    rayCells,
  };
}

export interface FogAndCoverField {
  visibleCells: Set<string>;
  coverShadowCells: Set<string>;
}

/**
 * Compute unobstructed visible cells AND cover-shadowed cells from one or more observer origins.
 * Respects optional observer elevation (flying sees over lower walls; tunneling observers see local burrow radius).
 */
export function computeFogAndCoverField(
  observers: Array<{ point: GridPoint; radius: number; z?: number }>,
  grid: GridConfig,
  obstacleMap: Map<string, CellObstacleInfo[]>
): FogAndCoverField {
  const visibleCells = new Set<string>();
  const coverShadowCells = new Set<string>();

  for (const obs of observers) {
    const origin = obs.point;
    const obsZ = obs.z ?? 0;
    // Tunneling observers have reduced subterranean sight on the burrow plane
    const effectiveRadius =
      obsZ < 0 ? Math.min(obs.radius, 4) : obs.radius;
    const r = Math.max(
      1,
      Math.min(effectiveRadius, Math.max(grid.cols, grid.rows))
    );
    const rSq = (r + 0.5) * (r + 0.5);
    const targetPlaneZ = obsZ < 0 ? obsZ : 0;

    const minX = Math.max(0, origin.x - r);
    const maxX = Math.min(grid.cols - 1, origin.x + r);
    const minY = Math.max(0, origin.y - r);
    const maxY = Math.min(grid.rows - 1, origin.y + r);

    visibleCells.add(pointKey(origin.x, origin.y));

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dx = x - origin.x;
        const dy = y - origin.y;
        if (dx * dx + dy * dy > rSq) continue;
        if (dx === 0 && dy === 0) continue;

        const key = pointKey(x, y);
        if (visibleCells.has(key)) continue;

        const los = checkLineOfSight(
          origin,
          { x, y },
          obstacleMap,
          grid.cellFeet,
          obsZ,
          targetPlaneZ
        );
        if (los.clear) {
          if (los.inCover) {
            coverShadowCells.add(key);
          } else {
            visibleCells.add(key);
            coverShadowCells.delete(key);
          }
        }
      }
    }
  }

  return { visibleCells, coverShadowCells };
}

/**
 * Legacy single-origin visible set helper (union of clear + cover-shadowed visible cells).
 */
export function computeVisibleCells(
  origin: GridPoint,
  radius: number,
  grid: GridConfig,
  obstacleMap: Map<string, CellObstacleInfo[]>
): Set<string> {
  const field = computeFogAndCoverField([{ point: origin, radius }], grid, obstacleMap);
  const combined = new Set(field.visibleCells);
  for (const c of field.coverShadowCells) combined.add(c);
  return combined;
}

/**
 * Compute cardinal direction label from point A to point B.
 */
export function getDirectionLabel(from: GridPoint, to: GridPoint): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return 'in place';
  const vertical = dy < 0 ? 'N' : dy > 0 ? 'S' : '';
  const horizontal = dx > 0 ? 'E' : dx < 0 ? 'W' : '';
  return `${vertical}${horizontal}`;
}
