import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CloudFog,
  Crosshair,
  FolderOpen,
  Layers,
  Maximize2,
  MessageSquare,
  Minus,
  Plus,
  Radar,
  Route,
  Tag,
  X,
} from 'lucide-react';
import {
  BattleBoardState,
  BoardToolMode,
  GridPoint,
  InteractiveElement,
  LineOfSightResult,
  ObstacleElement,
  ObstacleKind,
  TokenEntity,
  ZLayerFilter,
} from '../types/board';
import {
  buildObstacleMap,
  checkLineOfSight,
  colIndexToLabel,
  computeFogAndCoverField,
  expandObstacleCells,
  formatZCompact,
  formatZFeet,
  getLineCells,
  getZStratum,
  parseCoord,
  pointKey,
  toCoord,
} from '../utils/coordinates';

const CELL_SIZE = 28;
const RULER_PAD = 32;

const QUICK_PLAYER_CONDITIONS = [
  'Concentrating',
  'Hidden',
  'Half Cover',
  'Prone',
  'Poisoned',
  'Blessed',
];

interface BattleBoardSvgProps {
  board: BattleBoardState;
  toolMode: BoardToolMode;
  isAdminMode: boolean;
  selectedTokenId: string | null;
  selectedInteractiveId: string | null;
  showFogOfWar: boolean;
  showRanges: boolean;
  showFullTags: boolean;
  showTrails: boolean;
  showHiddenInteractives: boolean;
  showPlayerCard: boolean;
  zAxisActive: boolean;
  hasVerticalEntities: boolean;
  zLayerFilter: ZLayerFilter;
  linkedFileName?: string;
  autoRefreshSec: number;
  syncNotice?: string | null;
  onOpenDriveModal: () => void;
  onOpenMovePromptForToken: (tokenId: string) => void;
  onToggleFogOfWar: () => void;
  onToggleRanges: () => void;
  onToggleFullTags: () => void;
  onToggleTrails: () => void;
  onToggleZAxis: () => void;
  onChangeZLayerFilter: (layer: ZLayerFilter) => void;
  onSelectToken: (id: string | null) => void;
  onSelectInteractive: (id: string | null) => void;
  onUpdateToken: (id: string, patch: Partial<TokenEntity>) => void;
  onMoveToken: (tokenId: string, destCoord: string) => void;
  onAddWallLine: (fromCoord: string, toCoord: string) => void;
  onToggleDoorOrPlaceObstacle: (
    coord: string,
    existingObstacle?: ObstacleElement
  ) => void;
  onPlaceInteractive: (coord: string) => void;
  onPlaceToken: (coord: string) => void;
  onEraseAtCell: (coord: string) => void;
  onLosMeasured?: (
    fromCoord: string,
    toCoord: string,
    result: LineOfSightResult
  ) => void;
}

const FACTION_PALETTE: Record<
  TokenEntity['faction'],
  { fill: string; stroke: string; label: string; text: string }
> = {
  player: {
    fill: '#0D9488',
    stroke: '#5EEAD4',
    label: 'Player',
    text: '#F0FDFA',
  },
  ally: {
    fill: '#0284C7',
    stroke: '#7DD3FC',
    label: 'Ally',
    text: '#F0F9FF',
  },
  enemy: {
    fill: '#B91C1C',
    stroke: '#FCA5A5',
    label: 'Enemy',
    text: '#FEF2F2',
  },
  neutral: {
    fill: '#B45309',
    stroke: '#FCD34D',
    label: 'NPC',
    text: '#FFFBEB',
  },
};

const OBSTACLE_STYLES: Record<
  ObstacleKind,
  { fill: string; stroke: string; opacity: number }
> = {
  wall: { fill: '#475569', stroke: '#94A3B8', opacity: 1 },
  door: { fill: '#92400E', stroke: '#F59E0B', opacity: 1 },
  window: { fill: '#273647', stroke: '#38BDF8', opacity: 0.96 },
  pillar: { fill: '#64748B', stroke: '#CBD5E1', opacity: 1 },
  cover: { fill: '#475569', stroke: '#94A3B8', opacity: 0.78 },
  difficult: { fill: '#52442D', stroke: '#CA8A04', opacity: 0.72 },
  hazard: { fill: '#5C1F1F', stroke: '#EF4444', opacity: 0.78 },
  water: { fill: '#0E5883', stroke: '#38BDF8', opacity: 0.72 },
};

export const BattleBoardSvg: React.FC<BattleBoardSvgProps> = ({
  board,
  toolMode,
  isAdminMode,
  selectedTokenId,
  selectedInteractiveId,
  showFogOfWar,
  showRanges,
  showFullTags,
  showTrails,
  showHiddenInteractives,
  showPlayerCard,
  zAxisActive,
  hasVerticalEntities,
  zLayerFilter,
  linkedFileName,
  autoRefreshSec,
  syncNotice,
  onOpenDriveModal,
  onOpenMovePromptForToken,
  onToggleFogOfWar,
  onToggleRanges,
  onToggleFullTags,
  onToggleTrails,
  onToggleZAxis,
  onChangeZLayerFilter,
  onSelectToken,
  onSelectInteractive,
  onUpdateToken,
  onMoveToken,
  onAddWallLine,
  onToggleDoorOrPlaceObstacle,
  onPlaceInteractive,
  onPlaceToken,
  onEraseAtCell,
  onLosMeasured,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const hasAutoCenteredRef = useRef(false);

  const cols = board.grid.cols;
  const rows = board.grid.rows;
  const worldWidth = RULER_PAD * 2 + cols * CELL_SIZE;
  const worldHeight = RULER_PAD * 2 + rows * CELL_SIZE;

  // Camera state (pan + zoom)
  const [zoom, setZoom] = useState(1.1);
  const [pan, setPan] = useState({ x: 24, y: 24 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef({ clientX: 0, clientY: 0, panX: 0, panY: 0 });
  const didDragRef = useRef(false);

  // Hover & interactive tool drag states
  const [hoverCell, setHoverCell] = useState<GridPoint | null>(null);
  const [wallDragStart, setWallDragStart] = useState<GridPoint | null>(null);
  const [losAnchor, setLosAnchor] = useState<GridPoint | null>(null);
  const [shiftHeld, setShiftHeld] = useState(false);

  // Inline condition editor inside bottom-right Player Card
  const [showCondPicker, setShowCondPicker] = useState(false);
  const [customCondText, setCustomCondText] = useState('');

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  const centerOnAction = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 60 || rect.height < 60) return;

    const focusPoints: GridPoint[] = [];
    for (const t of board.tokens) {
      const p = parseCoord(t.pos);
      if (p) focusPoints.push(p);
    }
    for (const obs of board.obstacles) {
      const cells = expandObstacleCells(obs, board.grid);
      for (const c of cells) focusPoints.push(c);
    }

    if (focusPoints.length === 0) {
      const nextZoom = Math.max(
        0.55,
        Math.min(
          1.15,
          Math.min(rect.width / worldWidth, rect.height / worldHeight) * 1.1
        )
      );
      setZoom(nextZoom);
      setPan({
        x: (rect.width - worldWidth * nextZoom) / 2,
        y: (rect.height - worldHeight * nextZoom) / 2,
      });
      return;
    }

    let minX = cols;
    let maxX = 0;
    let minY = rows;
    let maxY = 0;
    for (const p of focusPoints) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const spanCols = Math.max(12, maxX - minX + 6);
    const spanRows = Math.max(10, maxY - minY + 6);
    const idealZoom = Math.min(
      (rect.width - 64) / (spanCols * CELL_SIZE),
      (rect.height - 96) / (spanRows * CELL_SIZE)
    );
    const nextZoom = Math.max(0.65, Math.min(1.45, idealZoom));

    const centerGridX = (minX + maxX + 1) / 2;
    const centerGridY = (minY + maxY + 1) / 2;
    const focusWorldX = RULER_PAD + centerGridX * CELL_SIZE;
    const focusWorldY = RULER_PAD + centerGridY * CELL_SIZE;

    setZoom(nextZoom);
    setPan({
      x: rect.width / 2 - focusWorldX * nextZoom,
      y: rect.height / 2 - focusWorldY * nextZoom,
    });
  }, [
    board.grid,
    board.obstacles,
    board.tokens,
    cols,
    rows,
    worldHeight,
    worldWidth,
  ]);

  const fitFullGrid = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 60 || rect.height < 60) return;
    const fitZoom = Math.min(
      (rect.width - 32) / worldWidth,
      (rect.height - 32) / worldHeight
    );
    const clamped = Math.max(0.32, Math.min(1.8, fitZoom));
    setZoom(clamped);
    setPan({
      x: (rect.width - worldWidth * clamped) / 2,
      y: (rect.height - worldHeight * clamped) / 2,
    });
  }, [worldHeight, worldWidth]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const tryCenter = () => {
      const rect = el.getBoundingClientRect();
      if (
        rect.width >= 60 &&
        rect.height >= 60 &&
        !hasAutoCenteredRef.current
      ) {
        hasAutoCenteredRef.current = true;
        centerOnAction();
      }
    };

    tryCenter();
    const observer = new ResizeObserver(tryCenter);
    observer.observe(el);
    return () => observer.disconnect();
  }, [centerOnAction]);

  const prevTitleRef = useRef(board.title);
  useEffect(() => {
    if (prevTitleRef.current !== board.title) {
      prevTitleRef.current = board.title;
      centerOnAction();
    }
  }, [board.title, centerOnAction]);

  const obstacleMap = useMemo(
    () => buildObstacleMap(board.obstacles, board.grid),
    [board.obstacles, board.grid]
  );

  const expandedObstacles = useMemo(() => {
    return board.obstacles.map((obs) => ({
      obs,
      cells: expandObstacleCells(obs, board.grid),
    }));
  }, [board.obstacles, board.grid]);

  const selectedToken = useMemo(
    () => board.tokens.find((t) => t.id === selectedTokenId) || null,
    [board.tokens, selectedTokenId]
  );

  const selectedInteractive = useMemo(
    () => board.interactives.find((i) => i.id === selectedInteractiveId) || null,
    [board.interactives, selectedInteractiveId]
  );

  const selectedTokenPoint = useMemo(
    () => (selectedToken ? parseCoord(selectedToken.pos) : null),
    [selectedToken]
  );

  // Determine Fog of War observer origins:
  // Selected player/ally -> solo eyes of that unit; otherwise combined party vision of all players & allies.
  const fogObservers = useMemo(() => {
    if (
      selectedToken &&
      selectedTokenPoint &&
      (selectedToken.faction === 'player' || selectedToken.faction === 'ally')
    ) {
      return [
        {
          point: selectedTokenPoint,
          radius: selectedToken.vision || 18,
          z: selectedToken.z ?? 0,
          label: selectedToken.name,
        },
      ];
    }

    const party = board.tokens.filter(
      (t) => t.faction === 'player' || t.faction === 'ally'
    );
    const sourceList = party.length > 0 ? party : board.tokens.slice(0, 1);
    const list: Array<{
      point: GridPoint;
      radius: number;
      z: number;
      label: string;
    }> = [];
    for (const t of sourceList) {
      const pt = parseCoord(t.pos);
      if (pt) {
        list.push({
          point: pt,
          radius: t.vision || 18,
          z: t.z ?? 0,
          label: t.name,
        });
      }
    }
    return list;
  }, [board.tokens, selectedToken, selectedTokenPoint]);

  // Compute Fog of War & Cover Shadow field
  const fogField = useMemo(() => {
    if (!showFogOfWar || fogObservers.length === 0) return null;
    return computeFogAndCoverField(fogObservers, board.grid, obstacleMap);
  }, [showFogOfWar, fogObservers, board.grid, obstacleMap]);

  // Helper: visibility status of any token relative to active Fog of War & Z-axis altitude/depth
  const getTokenVisibility = useCallback(
    (token: TokenEntity): 'visible' | 'cover_shadow' | 'fog' => {
      if (!fogField) return 'visible';
      if (token.faction === 'player' || token.faction === 'ally') {
        return 'visible';
      }
      const pt = parseCoord(token.pos);
      if (!pt) return 'fog';
      const tokenZ = token.z ?? 0;

      // Non-zero Z (flying or tunneling) uses direct 3D LOS check against active observers
      if (tokenZ !== 0) {
        let sawCover = false;
        for (const obs of fogObservers) {
          const obsZ = obs.z ?? 0;
          const maxR = obsZ < 0 ? Math.min(obs.radius, 4) : obs.radius;
          const dx = pt.x - obs.point.x;
          const dy = pt.y - obs.point.y;
          if (dx * dx + dy * dy > (maxR + 0.5) * (maxR + 0.5)) continue;
          const los = checkLineOfSight(
            obs.point,
            pt,
            obstacleMap,
            board.grid.cellFeet,
            obsZ,
            tokenZ
          );
          if (los.clear) {
            if (!los.inCover) return 'visible';
            sawCover = true;
          }
        }
        return sawCover ? 'cover_shadow' : 'fog';
      }

      const size = token.size || 1;
      let sawCover = false;
      for (let dy = 0; dy < size; dy++) {
        for (let dx = 0; dx < size; dx++) {
          const key = pointKey(pt.x + dx, pt.y + dy);
          if (fogField.visibleCells.has(key)) return 'visible';
          if (fogField.coverShadowCells.has(key)) sawCover = true;
        }
      }
      return sawCover ? 'cover_shadow' : 'fog';
    },
    [fogField, fogObservers, obstacleMap, board.grid.cellFeet]
  );

  // Counts of tokens by vertical stratum (used only when Z-Axis is active)
  const zStrataCounts = useMemo(() => {
    let air = 0;
    let ground = 0;
    let sub = 0;
    for (const t of board.tokens) {
      const s = getZStratum(t.z);
      if (s === 'air') air++;
      else if (s === 'sub') sub++;
      else ground++;
    }
    return { air, ground, sub };
  }, [board.tokens]);

  // Run-length encode Fog of War & Cover Shadow rects for crisp 60fps SVG rendering
  const { fogRects, coverShadowRects } = useMemo(() => {
    if (!fogField) {
      return { fogRects: null, coverShadowRects: null };
    }
    const fRects: Array<{ x: number; y: number; w: number }> = [];
    const cRects: Array<{ x: number; y: number; w: number }> = [];

    for (let y = 0; y < rows; y++) {
      let fogStart = -1;
      let covStart = -1;
      for (let x = 0; x < cols; x++) {
        const key = pointKey(x, y);
        const isVis = fogField.visibleCells.has(key);
        const isCov = !isVis && fogField.coverShadowCells.has(key);
        const isFog = !isVis && !isCov;

        if (isFog && fogStart === -1) fogStart = x;
        else if (!isFog && fogStart !== -1) {
          fRects.push({ x: fogStart, y, w: x - fogStart });
          fogStart = -1;
        }

        if (isCov && covStart === -1) covStart = x;
        else if (!isCov && covStart !== -1) {
          cRects.push({ x: covStart, y, w: x - covStart });
          covStart = -1;
        }
      }
      if (fogStart !== -1) fRects.push({ x: fogStart, y, w: cols - fogStart });
      if (covStart !== -1) cRects.push({ x: covStart, y, w: cols - covStart });
    }

    return { fogRects: fRects, coverShadowRects: cRects };
  }, [cols, rows, fogField]);

  // Active LOS sightline measurement (3D-aware when origin or hovered token has Z != 0)
  const activeLosOrigin: GridPoint | null =
    toolMode === 'los'
      ? losAnchor || selectedTokenPoint
      : shiftHeld
        ? selectedTokenPoint || fogObservers[0]?.point || null
        : null;

  const activeLosOriginZ = useMemo(() => {
    if (toolMode === 'los' && losAnchor) return 0;
    if (selectedToken) return selectedToken.z ?? 0;
    return fogObservers[0]?.z ?? 0;
  }, [toolMode, losAnchor, selectedToken, fogObservers]);

  const hoveredToken = useMemo(() => {
    if (!hoverCell) return null;
    return (
      board.tokens.find((t) => {
        const pt = parseCoord(t.pos);
        if (!pt) return false;
        const size = t.size || 1;
        return (
          hoverCell.x >= pt.x &&
          hoverCell.x < pt.x + size &&
          hoverCell.y >= pt.y &&
          hoverCell.y < pt.y + size
        );
      }) || null
    );
  }, [board.tokens, hoverCell]);

  const activeLosResult = useMemo(() => {
    if (!activeLosOrigin || !hoverCell) return null;
    const targetZ =
      hoveredToken && (isAdminMode || getTokenVisibility(hoveredToken) !== 'fog')
        ? hoveredToken.z ?? 0
        : 0;
    return checkLineOfSight(
      activeLosOrigin,
      hoverCell,
      obstacleMap,
      board.grid.cellFeet,
      activeLosOriginZ,
      targetZ
    );
  }, [
    activeLosOrigin,
    activeLosOriginZ,
    hoverCell,
    hoveredToken,
    isAdminMode,
    getTokenVisibility,
    obstacleMap,
    board.grid.cellFeet,
  ]);

  const wallPreviewCells = useMemo(() => {
    if (toolMode !== 'wall' || !wallDragStart || !hoverCell) return [];
    return getLineCells(wallDragStart, hoverCell);
  }, [toolMode, wallDragStart, hoverCell]);

  // Range ring data when selecting a Player or Ally token (with Z-axis note when elevated/burrowed)
  const activeRangeBands = useMemo(() => {
    if (
      !showRanges ||
      !selectedToken ||
      !selectedTokenPoint ||
      (selectedToken.faction !== 'player' && selectedToken.faction !== 'ally')
    ) {
      return null;
    }
    const sizeCells = selectedToken.size || 1;
    const cx = RULER_PAD + (selectedTokenPoint.x + sizeCells / 2) * CELL_SIZE;
    const cy = RULER_PAD + (selectedTokenPoint.y + sizeCells / 2) * CELL_SIZE;
    const halfToken = (sizeCells * CELL_SIZE) / 2;
    const ft = board.grid.cellFeet;
    const zVal = selectedToken.z ?? 0;
    const absZ = Math.abs(zVal);
    const zSuffix = zVal !== 0 ? ` · Z ${formatZFeet(zVal)}` : '';

    return {
      cx,
      cy,
      bands: [
        {
          id: 'melee',
          label:
            absZ > ft
              ? `MELEE · ${ft} ft (AT ${formatZFeet(zVal)})`
              : `MELEE · ${ft} ft`,
          radiusPx: halfToken + 1 * CELL_SIZE,
          stroke: absZ > ft ? '#38BDF8' : '#34D399',
          fill: absZ > ft ? 'rgba(56, 189, 248, 0.05)' : 'rgba(16, 185, 129, 0.06)',
          dash: absZ > ft ? '3 3' : undefined,
        },
        {
          id: 'close',
          label: `CLOSE · ${ft * 6} ft${zSuffix}`,
          radiusPx: halfToken + 6 * CELL_SIZE,
          stroke: '#38BDF8',
          fill: 'rgba(56, 189, 248, 0.03)',
          dash: '6 4',
        },
        {
          id: 'far',
          label: `FAR · ${ft * 12} ft`,
          radiusPx: halfToken + 12 * CELL_SIZE,
          stroke: '#F59E0B',
          fill: 'none',
          dash: '3 5',
        },
      ],
    };
  }, [showRanges, selectedToken, selectedTokenPoint, board.grid.cellFeet]);

  const clientToCell = useCallback(
    (clientX: number, clientY: number): GridPoint | null => {
      const container = containerRef.current;
      if (!container) return null;
      const rect = container.getBoundingClientRect();
      const worldX = (clientX - rect.left - pan.x) / zoom;
      const worldY = (clientY - rect.top - pan.y) / zoom;
      const gx = Math.floor((worldX - RULER_PAD) / CELL_SIZE);
      const gy = Math.floor((worldY - RULER_PAD) / CELL_SIZE);
      if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) return null;
      return { x: gx, y: gy };
    },
    [cols, pan.x, pan.y, rows, zoom]
  );

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextZoom = Math.max(0.32, Math.min(3.2, zoom * factor));
    const scaleRatio = nextZoom / zoom;

    setPan({
      x: mouseX - (mouseX - pan.x) * scaleRatio,
      y: mouseY - (mouseY - pan.y) * scaleRatio,
    });
    setZoom(nextZoom);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      setIsPanning(true);
      didDragRef.current = false;
      panStartRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        panX: pan.x,
        panY: pan.y,
      };
      return;
    }

    if (e.button !== 0) return;

    const cell = clientToCell(e.clientX, e.clientY);

    if (toolMode === 'wall' && cell) {
      setWallDragStart(cell);
      return;
    }

    setIsPanning(true);
    didDragRef.current = false;
    panStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const cell = clientToCell(e.clientX, e.clientY);
    setHoverCell(cell);

    if (isPanning) {
      const dx = e.clientX - panStartRef.current.clientX;
      const dy = e.clientY - panStartRef.current.clientY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        didDragRef.current = true;
      }
      if (didDragRef.current) {
        setPan({
          x: panStartRef.current.panX + dx,
          y: panStartRef.current.panY + dy,
        });
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const cell = clientToCell(e.clientX, e.clientY);

    if (toolMode === 'wall' && wallDragStart) {
      const endCell = cell || wallDragStart;
      onAddWallLine(
        toCoord(wallDragStart.x, wallDragStart.y),
        toCoord(endCell.x, endCell.y)
      );
      setWallDragStart(null);
      return;
    }

    const wasDragged = didDragRef.current;
    setIsPanning(false);
    didDragRef.current = false;

    if (wasDragged || !cell) return;

    const coord = toCoord(cell.x, cell.y);

    if (toolMode === 'los') {
      if (!losAnchor) {
        setLosAnchor(cell);
      } else {
        const result = checkLineOfSight(
          losAnchor,
          cell,
          obstacleMap,
          board.grid.cellFeet
        );
        if (onLosMeasured) {
          onLosMeasured(toCoord(losAnchor.x, losAnchor.y), coord, result);
        }
        setLosAnchor(cell);
      }
      return;
    }

    if (toolMode === 'erase') {
      onEraseAtCell(coord);
      return;
    }

    if (toolMode === 'obstacle') {
      const existing = obstacleMap.get(pointKey(cell.x, cell.y))?.[0]?.obstacle;
      onToggleDoorOrPlaceObstacle(coord, existing);
      return;
    }

    if (toolMode === 'interactive') {
      onPlaceInteractive(coord);
      return;
    }

    if (toolMode === 'token') {
      onPlaceToken(coord);
      return;
    }

    const clickedToken = board.tokens.find((t) => {
      const pt = parseCoord(t.pos);
      if (!pt) return false;
      const size = t.size || 1;
      return (
        cell.x >= pt.x &&
        cell.x < pt.x + size &&
        cell.y >= pt.y &&
        cell.y < pt.y + size
      );
    });

    if (clickedToken) {
      // Don't reveal fogged hidden enemy details in Player view
      if (!isAdminMode && getTokenVisibility(clickedToken) === 'fog') {
        return;
      }
      onSelectInteractive(null);
      onSelectToken(clickedToken.id);
      return;
    }

    const clickedInteractive = board.interactives.find((item) => {
      if (!showHiddenInteractives && item.visibleToPlayer === false)
        return false;
      const pt = parseCoord(item.pos);
      return pt && pt.x === cell.x && pt.y === cell.y;
    });

    if (clickedInteractive && toolMode === 'select') {
      onSelectToken(null);
      onSelectInteractive(clickedInteractive.id);
      return;
    }

    if (toolMode === 'move' && selectedToken) {
      onMoveToken(selectedToken.id, coord);
      return;
    }

    // Clicking empty cell in select mode clears selection (returning to combined party Fog of War)
    if (toolMode === 'select') {
      onSelectToken(null);
      onSelectInteractive(null);
    }
  };

  const verticalLines = useMemo(() => {
    const arr: number[] = [];
    for (let x = 0; x <= cols; x++) arr.push(x);
    return arr;
  }, [cols]);

  const horizontalLines = useMemo(() => {
    const arr: number[] = [];
    for (let y = 0; y <= rows; y++) arr.push(y);
    return arr;
  }, [rows]);

  const renderedInteractives = useMemo(
    () =>
      board.interactives.filter(
        (item) => showHiddenInteractives || item.visibleToPlayer !== false
      ),
    [board.interactives, showHiddenInteractives]
  );

  const hoveredCoord = hoverCell ? toCoord(hoverCell.x, hoverCell.y) : null;
  const hoveredObstacle = hoverCell
    ? obstacleMap.get(pointKey(hoverCell.x, hoverCell.y))?.[0]?.obstacle
    : undefined;

  const cursorClass =
    isPanning && didDragRef.current
      ? 'cursor-grabbing'
      : toolMode === 'wall' ||
          toolMode === 'obstacle' ||
          toolMode === 'interactive' ||
          toolMode === 'token' ||
          toolMode === 'los'
        ? 'cursor-crosshair'
        : toolMode === 'move' && selectedToken
          ? 'cursor-pointer'
          : 'cursor-grab';

  const handleToggleCardCondition = (cond: string) => {
    if (!selectedToken) return;
    const current = selectedToken.conditions || [];
    const next = current.includes(cond)
      ? current.filter((c) => c !== cond)
      : [...current, cond];
    onUpdateToken(selectedToken.id, { conditions: next });
  };

  const handleAddCardCondition = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedToken || !customCondText.trim()) return;
    const current = selectedToken.conditions || [];
    if (!current.includes(customCondText.trim())) {
      onUpdateToken(selectedToken.id, {
        conditions: [...current, customCondText.trim()],
      });
    }
    setCustomCondText('');
  };

  const selectedTokenVis = selectedToken
    ? getTokenVisibility(selectedToken)
    : 'visible';

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0E141B]">
      {/* Interactive SVG Canvas */}
      <div
        ref={containerRef}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          setIsPanning(false);
          setHoverCell(null);
        }}
        className={`absolute inset-0 select-none overflow-hidden ${cursorClass}`}
      >
        <svg
          width="100%"
          height="100%"
          className="block h-full w-full"
          aria-label={`${board.title} ${cols} by ${rows} tactical battle board`}
        >
          <defs>
            <marker
              id="trail-arrow-player"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#5EEAD4" />
            </marker>
            <marker
              id="trail-arrow-ally"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#7DD3FC" />
            </marker>
            <marker
              id="trail-arrow-enemy"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#FCA5A5" />
            </marker>
            <marker
              id="trail-arrow-neutral"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#FCD34D" />
            </marker>

            <pattern
              id="pattern-cover"
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="6"
                stroke="#CBD5E1"
                strokeWidth="1.5"
                strokeOpacity="0.45"
              />
            </pattern>
            {/* Subtle cool diagonal hatch for cast Cover Shadows */}
            <pattern
              id="pattern-cover-shadow"
              width="8"
              height="8"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(-45)"
            >
              <rect width="8" height="8" fill="#080E16" fillOpacity="0.38" />
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="8"
                stroke="#94A3B8"
                strokeWidth="1.2"
                strokeOpacity="0.16"
              />
            </pattern>
            <pattern
              id="pattern-hazard"
              width="7"
              height="7"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(-45)"
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="7"
                stroke="#EF4444"
                strokeWidth="1.8"
                strokeOpacity="0.6"
              />
            </pattern>
            <pattern
              id="pattern-water"
              width="10"
              height="6"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M0 3 Q2.5 1 5 3 T10 3"
                fill="none"
                stroke="#7DD3FC"
                strokeWidth="1.1"
                strokeOpacity="0.55"
              />
            </pattern>
          </defs>

          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {/* Outer Board Frame */}
            <rect
              x={0}
              y={0}
              width={worldWidth}
              height={worldHeight}
              rx={6}
              fill="#121A23"
              stroke="#334155"
              strokeWidth={1.5}
            />

            {/* Arena Floor */}
            <rect
              x={RULER_PAD}
              y={RULER_PAD}
              width={cols * CELL_SIZE}
              height={rows * CELL_SIZE}
              fill="#1A2430"
            />

            {/* Top & Bottom Chess-Like Column Labels (A..BH) */}
            {Array.from({ length: cols }, (_, x) => {
              const cx = RULER_PAD + x * CELL_SIZE + CELL_SIZE / 2;
              const isHoverCol = hoverCell?.x === x;
              const label = colIndexToLabel(x);
              return (
                <g key={`col-${x}`}>
                  <text
                    x={cx}
                    y={RULER_PAD - 10}
                    textAnchor="middle"
                    fontSize={9.5}
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight={isHoverCol ? 700 : 500}
                    fill={isHoverCol ? '#FBBF24' : '#94A3B8'}
                  >
                    {label}
                  </text>
                  <text
                    x={cx}
                    y={RULER_PAD + rows * CELL_SIZE + 19}
                    textAnchor="middle"
                    fontSize={9.5}
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight={isHoverCol ? 700 : 500}
                    fill={isHoverCol ? '#FBBF24' : '#64748B'}
                  >
                    {label}
                  </text>
                </g>
              );
            })}

            {/* Left & Right Row Numbers (1..60) */}
            {Array.from({ length: rows }, (_, y) => {
              const cy = RULER_PAD + y * CELL_SIZE + CELL_SIZE / 2 + 3.5;
              const isHoverRow = hoverCell?.y === y;
              return (
                <g key={`row-${y}`}>
                  <text
                    x={RULER_PAD - 9}
                    y={cy}
                    textAnchor="end"
                    fontSize={9.5}
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight={isHoverRow ? 700 : 500}
                    fill={isHoverRow ? '#FBBF24' : '#94A3B8'}
                  >
                    {y + 1}
                  </text>
                  <text
                    x={RULER_PAD + cols * CELL_SIZE + 9}
                    y={cy}
                    textAnchor="start"
                    fontSize={9.5}
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight={isHoverRow ? 700 : 500}
                    fill={isHoverRow ? '#FBBF24' : '#64748B'}
                  >
                    {y + 1}
                  </text>
                </g>
              );
            })}

            {/* Crisp Gridlines */}
            <g pointerEvents="none">
              {verticalLines.map((x) => {
                const isMajor = x % 5 === 0;
                return (
                  <line
                    key={`vl-${x}`}
                    x1={RULER_PAD + x * CELL_SIZE}
                    y1={RULER_PAD}
                    x2={RULER_PAD + x * CELL_SIZE}
                    y2={RULER_PAD + rows * CELL_SIZE}
                    stroke={
                      isMajor
                        ? 'rgba(148, 163, 184, 0.30)'
                        : 'rgba(148, 163, 184, 0.12)'
                    }
                    strokeWidth={isMajor ? 1.1 : 0.75}
                  />
                );
              })}
              {horizontalLines.map((y) => {
                const isMajor = y % 5 === 0;
                return (
                  <line
                    key={`hl-${y}`}
                    x1={RULER_PAD}
                    y1={RULER_PAD + y * CELL_SIZE}
                    x2={RULER_PAD + cols * CELL_SIZE}
                    y2={RULER_PAD + y * CELL_SIZE}
                    stroke={
                      isMajor
                        ? 'rgba(148, 163, 184, 0.30)'
                        : 'rgba(148, 163, 184, 0.12)'
                    }
                    strokeWidth={isMajor ? 1.1 : 0.75}
                  />
                );
              })}
            </g>

            {/* Light / Aura Radii for Interactives */}
            <g pointerEvents="none">
              {renderedInteractives.map((item) => {
                if (!item.radius || item.radius <= 0) return null;
                const pt = parseCoord(item.pos);
                if (!pt) return null;
                if (
                  fogField &&
                  !isAdminMode &&
                  !fogField.visibleCells.has(pointKey(pt.x, pt.y)) &&
                  !fogField.coverShadowCells.has(pointKey(pt.x, pt.y))
                ) {
                  return null;
                }
                const cx = RULER_PAD + (pt.x + 0.5) * CELL_SIZE;
                const cy = RULER_PAD + (pt.y + 0.5) * CELL_SIZE;
                const rPx = item.radius * CELL_SIZE;
                const isLight = item.kind === 'light';
                return (
                  <circle
                    key={`aura-${item.id}`}
                    cx={cx}
                    cy={cy}
                    r={rPx}
                    fill={
                      isLight
                        ? 'rgba(245, 158, 11, 0.10)'
                        : 'rgba(56, 189, 248, 0.08)'
                    }
                    stroke={
                      isLight
                        ? 'rgba(245, 158, 11, 0.35)'
                        : 'rgba(56, 189, 248, 0.32)'
                    }
                    strokeWidth={1}
                    strokeDasharray="4 4"
                  />
                );
              })}
            </g>

            {/* Schema Obstacles */}
            <g>
              {expandedObstacles.map(({ obs, cells }) => {
                const style = OBSTACLE_STYLES[obs.kind];
                const isOpenDoor = obs.kind === 'door' && obs.state === 'open';
                const isLockedDoor = obs.kind === 'door' && obs.state === 'locked';
                return (
                  <g key={obs.id}>
                    {cells.map((pt, idx) => {
                      const xPx = RULER_PAD + pt.x * CELL_SIZE;
                      const yPx = RULER_PAD + pt.y * CELL_SIZE;

                      if (obs.kind === 'pillar') {
                        return (
                          <g key={`${obs.id}-${idx}`}>
                            <circle
                              cx={xPx + CELL_SIZE / 2}
                              cy={yPx + CELL_SIZE / 2}
                              r={CELL_SIZE * 0.41}
                              fill={style.fill}
                              stroke={style.stroke}
                              strokeWidth={1.6}
                            />
                            <circle
                              cx={xPx + CELL_SIZE / 2}
                              cy={yPx + CELL_SIZE / 2}
                              r={CELL_SIZE * 0.16}
                              fill="#1E293B"
                            />
                          </g>
                        );
                      }

                      if (obs.kind === 'door') {
                        return (
                          <g key={`${obs.id}-${idx}`}>
                            <rect
                              x={xPx + 2}
                              y={yPx + 2}
                              width={CELL_SIZE - 4}
                              height={CELL_SIZE - 4}
                              rx={2}
                              fill={
                                isOpenDoor
                                  ? 'rgba(146,64,14,0.22)'
                                  : style.fill
                              }
                              stroke={isLockedDoor ? '#F87171' : style.stroke}
                              strokeWidth={1.6}
                              strokeDasharray={isOpenDoor ? '3 3' : undefined}
                            />
                            {!isOpenDoor && (
                              <line
                                x1={xPx + 5}
                                y1={yPx + CELL_SIZE / 2}
                                x2={xPx + CELL_SIZE - 5}
                                y2={yPx + CELL_SIZE / 2}
                                stroke="#FDE68A"
                                strokeWidth={2.2}
                              />
                            )}
                          </g>
                        );
                      }

                      if (obs.kind === 'window') {
                        return (
                          <g key={`${obs.id}-${idx}`}>
                            <rect
                              x={xPx + 1}
                              y={yPx + 1}
                              width={CELL_SIZE - 2}
                              height={CELL_SIZE - 2}
                              fill="#334155"
                              stroke="#94A3B8"
                              strokeWidth={1}
                            />
                            <rect
                              x={xPx + 4}
                              y={yPx + 9}
                              width={CELL_SIZE - 8}
                              height={CELL_SIZE - 18}
                              fill="#0EA5E9"
                              fillOpacity={0.4}
                              stroke="#7DD3FC"
                              strokeWidth={1}
                            />
                          </g>
                        );
                      }

                      return (
                        <g key={`${obs.id}-${idx}`}>
                          <rect
                            x={xPx + 0.5}
                            y={yPx + 0.5}
                            width={CELL_SIZE - 1}
                            height={CELL_SIZE - 1}
                            fill={style.fill}
                            fillOpacity={style.opacity}
                            stroke={style.stroke}
                            strokeWidth={obs.kind === 'wall' ? 1.1 : 0.9}
                          />
                          {obs.kind === 'wall' && (
                            <rect
                              x={xPx + 4}
                              y={yPx + 4}
                              width={CELL_SIZE - 8}
                              height={CELL_SIZE - 8}
                              fill="#334155"
                              fillOpacity={0.65}
                            />
                          )}
                          {obs.kind === 'cover' && (
                            <rect
                              x={xPx + 1}
                              y={yPx + 1}
                              width={CELL_SIZE - 2}
                              height={CELL_SIZE - 2}
                              fill="url(#pattern-cover)"
                            />
                          )}
                          {obs.kind === 'hazard' && (
                            <rect
                              x={xPx + 1}
                              y={yPx + 1}
                              width={CELL_SIZE - 2}
                              height={CELL_SIZE - 2}
                              fill="url(#pattern-hazard)"
                            />
                          )}
                          {obs.kind === 'water' && (
                            <rect
                              x={xPx + 1}
                              y={yPx + 1}
                              width={CELL_SIZE - 2}
                              height={CELL_SIZE - 2}
                              fill="url(#pattern-water)"
                            />
                          )}
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </g>

            {/* Cover Shadow Layer — soft cast shadow behind cover/windows from player token */}
            {coverShadowRects && coverShadowRects.length > 0 && (
              <g pointerEvents="none">
                {coverShadowRects.map((run, idx) => (
                  <rect
                    key={`cov-${idx}`}
                    x={RULER_PAD + run.x * CELL_SIZE}
                    y={RULER_PAD + run.y * CELL_SIZE}
                    width={run.w * CELL_SIZE}
                    height={CELL_SIZE}
                    fill="url(#pattern-cover-shadow)"
                  />
                ))}
              </g>
            )}

            {/* Fog of War Shroud — deep shadow outside unobstructed player vision */}
            {fogRects && (
              <g pointerEvents="none">
                {fogRects.map((run, idx) => (
                  <rect
                    key={`fog-${idx}`}
                    x={RULER_PAD + run.x * CELL_SIZE}
                    y={RULER_PAD + run.y * CELL_SIZE}
                    width={run.w * CELL_SIZE}
                    height={CELL_SIZE}
                    fill="#060A10"
                    fillOpacity={isAdminMode ? 0.42 : 0.72}
                  />
                ))}
              </g>
            )}

            {/* Range Rings (Melee / Close / Far + Feet) when selecting a Player or Ally */}
            {activeRangeBands && (
              <g pointerEvents="none">
                {[...activeRangeBands.bands].reverse().map((band) => (
                  <g key={band.id}>
                    <circle
                      cx={activeRangeBands.cx}
                      cy={activeRangeBands.cy}
                      r={band.radiusPx}
                      fill={band.fill}
                      stroke={band.stroke}
                      strokeWidth={band.id === 'melee' ? 1.5 : 1.2}
                      strokeOpacity={0.78}
                      strokeDasharray={band.dash}
                    />
                    <text
                      x={activeRangeBands.cx}
                      y={activeRangeBands.cy - band.radiusPx - 4}
                      textAnchor="middle"
                      fontSize={8}
                      fontWeight={600}
                      fontFamily="JetBrains Mono, monospace"
                      fill={band.stroke}
                      style={{
                        paintOrder: 'stroke',
                        stroke: '#0C1219',
                        strokeWidth: 3.5,
                      }}
                    >
                      {band.label}
                    </text>
                  </g>
                ))}
              </g>
            )}

            {/* Wall Drag Preview */}
            {wallPreviewCells.length > 0 && (
              <g pointerEvents="none">
                {wallPreviewCells.map((pt, idx) => (
                  <rect
                    key={`wprev-${idx}`}
                    x={RULER_PAD + pt.x * CELL_SIZE + 1}
                    y={RULER_PAD + pt.y * CELL_SIZE + 1}
                    width={CELL_SIZE - 2}
                    height={CELL_SIZE - 2}
                    fill="#F59E0B"
                    fillOpacity={0.38}
                    stroke="#FBBF24"
                    strokeWidth={1.3}
                  />
                ))}
              </g>
            )}

            {/* Interactive Elements */}
            <g>
              {renderedInteractives.map((item) => {
                const pt = parseCoord(item.pos);
                if (!pt) return null;
                const inFog =
                  Boolean(fogField) &&
                  !fogField!.visibleCells.has(pointKey(pt.x, pt.y)) &&
                  !fogField!.coverShadowCells.has(pointKey(pt.x, pt.y));

                const cx = RULER_PAD + (pt.x + 0.5) * CELL_SIZE;
                const cy = RULER_PAD + (pt.y + 0.5) * CELL_SIZE;
                const isSelected = selectedInteractiveId === item.id;
                const glyph = inFog && !isAdminMode ? '?' : getInteractiveGlyph(item);
                const strokeColor =
                  inFog && !isAdminMode
                    ? '#475569'
                    : item.kind === 'trap'
                      ? '#F87171'
                      : item.kind === 'light'
                        ? '#FBBF24'
                        : item.kind === 'objective' || item.kind === 'portal'
                          ? '#38BDF8'
                          : '#E2E8F0';

                return (
                  <g
                    key={item.id}
                    opacity={
                      inFog && !isAdminMode
                        ? 0.38
                        : item.visibleToPlayer === false
                          ? 0.55
                          : 1
                    }
                    onClick={(e) => {
                      if (inFog && !isAdminMode) return;
                      if (toolMode === 'select') {
                        e.stopPropagation();
                        onSelectToken(null);
                        onSelectInteractive(item.id);
                      }
                    }}
                    className={inFog && !isAdminMode ? '' : 'cursor-pointer'}
                  >
                    <rect
                      x={cx - 9}
                      y={cy - 9}
                      width={18}
                      height={18}
                      rx={3}
                      fill="#151E28"
                      stroke={isSelected ? '#F59E0B' : strokeColor}
                      strokeWidth={isSelected ? 2 : 1.4}
                      strokeDasharray={inFog && !isAdminMode ? '2 2' : undefined}
                    />
                    <text
                      x={cx}
                      y={cy + 3.5}
                      textAnchor="middle"
                      fontSize={9}
                      fontWeight={700}
                      fontFamily="JetBrains Mono, monospace"
                      fill={strokeColor}
                    >
                      {glyph}
                    </text>
                    {showFullTags && (!inFog || isAdminMode) && (
                      <text
                        x={cx}
                        y={cy + 19}
                        textAnchor="middle"
                        fontSize={8}
                        fontFamily="Plus Jakarta Sans, sans-serif"
                        fill="#E2E8F0"
                        style={{
                          paintOrder: 'stroke',
                          stroke: '#0F1419',
                          strokeWidth: 3,
                        }}
                      >
                        {item.name}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>

            {/* Token Movement Trails */}
            {showTrails && (
              <g pointerEvents="none">
                {board.tokens.map((token) => {
                  const vis = getTokenVisibility(token);
                  if (vis === 'fog' && !isAdminMode) return null;

                  const trailCoords =
                    token.path && token.path.length >= 2
                      ? token.path
                      : token.prevPos && token.prevPos !== token.pos
                        ? [token.prevPos, token.pos]
                        : [];
                  if (trailCoords.length < 2) return null;

                  const pts = trailCoords
                    .map((c) => parseCoord(c))
                    .filter((p): p is GridPoint => Boolean(p));
                  if (pts.length < 2) return null;

                  const sizeOffset = ((token.size || 1) * CELL_SIZE) / 2;
                  const polyPoints = pts
                    .map(
                      (p) =>
                        `${RULER_PAD + p.x * CELL_SIZE + sizeOffset},${
                          RULER_PAD + p.y * CELL_SIZE + sizeOffset
                        }`
                    )
                    .join(' ');
                  const palette = FACTION_PALETTE[token.faction];
                  const first = pts[0];

                  return (
                    <g
                      key={`trail-${token.id}`}
                      opacity={vis === 'cover_shadow' ? 0.55 : 1}
                    >
                      <circle
                        cx={RULER_PAD + first.x * CELL_SIZE + sizeOffset}
                        cy={RULER_PAD + first.y * CELL_SIZE + sizeOffset}
                        r={5}
                        fill="none"
                        stroke={palette.stroke}
                        strokeWidth={1.4}
                        strokeDasharray="2 2"
                        opacity={0.78}
                      />
                      <polyline
                        points={polyPoints}
                        fill="none"
                        stroke={palette.stroke}
                        strokeWidth={1.9}
                        strokeDasharray="5 4"
                        strokeOpacity={0.85}
                        markerEnd={`url(#trail-arrow-${token.faction})`}
                      />
                    </g>
                  );
                })}
              </g>
            )}

            {/* Dynamic Tokens (with Fog Shadow Silhouettes & Cover Shadows) */}
            <g>
              {board.tokens.map((token) => {
                const pt = parseCoord(token.pos);
                if (!pt) return null;

                const vis = getTokenVisibility(token);
                const isShadowedSilhouette = vis === 'fog' && !isAdminMode;
                const isInCoverShadow = vis === 'cover_shadow';
                const tokenZ = token.z ?? 0;
                const isFlying = tokenZ > 0;
                const isTunneling = tokenZ < 0;
                const stratum = getZStratum(tokenZ);
                const isSelected = selectedTokenId === token.id;
                const isLayerDimmed =
                  zAxisActive &&
                  zLayerFilter !== 'all' &&
                  stratum !== zLayerFilter &&
                  !isSelected;

                const sizeCells = token.size || 1;
                const spanPx = sizeCells * CELL_SIZE;
                const xPx = RULER_PAD + pt.x * CELL_SIZE;
                const yPx = RULER_PAD + pt.y * CELL_SIZE;
                const cx = xPx + spanPx / 2;
                const cy = yPx + spanPx / 2;
                const radius = spanPx * 0.4;

                // Shadow Silhouette for entities outside LOS in Fog of War
                if (isShadowedSilhouette) {
                  return (
                    <g
                      key={token.id}
                      opacity={isLayerDimmed ? 0.14 : 0.42}
                      pointerEvents="none"
                    >
                      <circle
                        cx={cx + 2}
                        cy={cy + 3}
                        r={radius + 1}
                        fill="#020509"
                        fillOpacity={0.7}
                      />
                      <circle
                        cx={cx}
                        cy={cy}
                        r={radius}
                        fill="#131B24"
                        stroke={isTunneling ? '#B45309' : '#475569'}
                        strokeWidth={1.3}
                        strokeDasharray="3 2"
                      />
                      <text
                        x={cx}
                        y={cy + 3.5}
                        textAnchor="middle"
                        fontSize={10}
                        fontWeight={700}
                        fontFamily="JetBrains Mono, monospace"
                        fill={isTunneling ? '#D97706' : '#64748B'}
                      >
                        {isTunneling ? '▼' : '?'}
                      </text>
                    </g>
                  );
                }

                // Vertical visual offset for flying tokens (leaves grounded shadow + tether on true floor square)
                const liftPx = isFlying
                  ? Math.min(12, Math.max(5, Math.round(tokenZ / 3)))
                  : 0;
                const drawCy = cy - liftPx;
                const drawYPx = yPx - liftPx;

                const palette = FACTION_PALETTE[token.faction];
                const fillHex = token.color || palette.fill;
                const isActiveTurn = board.activeTurnId === token.id;
                const hpRatio = Math.max(
                  0,
                  Math.min(1, token.hp / Math.max(1, token.maxHp))
                );
                const isDown = token.hp <= 0;
                const zCompact = formatZCompact(tokenZ);

                const condList = [
                  ...(isInCoverShadow ? ['IN COVER'] : []),
                  ...(token.conditions || []),
                ];
                const condLine = condList
                  .slice(0, 2)
                  .map((c) => `[${c}]`)
                  .join(' ');
                const tagEntries = token.tags
                  ? Object.entries(token.tags).slice(0, 2)
                  : [];
                const tagLine = tagEntries
                  .map(([k, v]) => `${k}:${v}`)
                  .join(' · ');

                const headerText = zCompact
                  ? `${token.name} · ${token.pos} ${zCompact}`
                  : `${token.name} · ${token.pos}`;

                const extraLines =
                  (condLine ? 1 : 0) + (tagLine ? 1 : 0);
                const tagBoxHeight = 25 + extraLines * 10.5;
                const tagBoxWidth = Math.max(
                  104,
                  Math.min(
                    228,
                    Math.max(
                      headerText.length * 5.6,
                      (`HP ${token.hp}/${token.maxHp}` +
                        (token.ac !== undefined ? ` · AC ${token.ac}` : ''))
                        .length * 5.7,
                      condLine.length * 5.3,
                      tagLine.length * 5.2
                    ) + 14
                  )
                );

                const baseOpacity = isLayerDimmed
                  ? 0.24
                  : isDown
                    ? 0.5
                    : isTunneling
                      ? 0.78
                      : isInCoverShadow
                        ? 0.84
                        : 1;

                return (
                  <g
                    key={token.id}
                    onClick={(e) => {
                      if (toolMode === 'select' || toolMode === 'move') {
                        e.stopPropagation();
                        onSelectInteractive(null);
                        onSelectToken(token.id);
                      }
                    }}
                    className="cursor-pointer"
                    opacity={baseOpacity}
                  >
                    {/* Flying Ground Anchor Shadow + Vertical Altitude Tether */}
                    {isFlying ? (
                      <g pointerEvents="none">
                        <ellipse
                          cx={cx}
                          cy={cy + 2}
                          rx={radius * 0.82}
                          ry={radius * 0.42}
                          fill="#02060B"
                          fillOpacity={0.58}
                        />
                        <circle
                          cx={cx}
                          cy={cy}
                          r={2}
                          fill="#38BDF8"
                          fillOpacity={0.85}
                        />
                        <line
                          x1={cx}
                          y1={cy}
                          x2={cx}
                          y2={drawCy + radius * 0.6}
                          stroke="#38BDF8"
                          strokeWidth={1.3}
                          strokeDasharray="2 2"
                          strokeOpacity={0.9}
                        />
                      </g>
                    ) : isTunneling ? (
                      /* Tunneling / Subterranean Burrow Ring */
                      <circle
                        cx={cx}
                        cy={cy}
                        r={radius + 3.5}
                        fill="rgba(180, 83, 9, 0.14)"
                        stroke="#F59E0B"
                        strokeWidth={1.4}
                        strokeDasharray="3 2"
                        pointerEvents="none"
                      />
                    ) : (
                      /* Standard Ground Cast Drop Shadow */
                      <circle
                        cx={cx + (isInCoverShadow ? 3.5 : 1.5)}
                        cy={cy + (isInCoverShadow ? 4 : 2)}
                        r={radius + (isInCoverShadow ? 2 : 0)}
                        fill="#02060B"
                        fillOpacity={isInCoverShadow ? 0.65 : 0.35}
                        pointerEvents="none"
                      />
                    )}

                    {(isSelected || isActiveTurn) && (
                      <circle
                        cx={cx}
                        cy={drawCy}
                        r={radius + 4}
                        fill="none"
                        stroke={isSelected ? '#F59E0B' : '#38BDF8'}
                        strokeWidth={isSelected ? 2.2 : 1.6}
                        strokeDasharray={
                          isActiveTurn && !isSelected ? '4 3' : undefined
                        }
                      />
                    )}

                    {token.faction === 'enemy' ? (
                      <polygon
                        points={`${cx},${drawCy - radius} ${cx + radius},${drawCy} ${cx},${drawCy + radius} ${cx - radius},${drawCy}`}
                        fill={fillHex}
                        stroke={
                          isFlying
                            ? '#7DD3FC'
                            : isTunneling
                              ? '#F59E0B'
                              : isInCoverShadow
                                ? '#94A3B8'
                                : palette.stroke
                        }
                        strokeWidth={1.8}
                        strokeDasharray={isTunneling ? '3 2' : undefined}
                      />
                    ) : token.faction === 'ally' ? (
                      <polygon
                        points={getHexagonPoints(cx, drawCy, radius)}
                        fill={fillHex}
                        stroke={isFlying ? '#7DD3FC' : palette.stroke}
                        strokeWidth={1.8}
                        strokeDasharray={isTunneling ? '3 2' : undefined}
                      />
                    ) : token.faction === 'neutral' ? (
                      <rect
                        x={cx - radius * 0.85}
                        y={drawCy - radius * 0.85}
                        width={radius * 1.7}
                        height={radius * 1.7}
                        rx={3}
                        fill={fillHex}
                        stroke={
                          isFlying
                            ? '#7DD3FC'
                            : isInCoverShadow
                              ? '#94A3B8'
                              : palette.stroke
                        }
                        strokeWidth={1.8}
                        strokeDasharray={isTunneling ? '3 2' : undefined}
                      />
                    ) : (
                      <circle
                        cx={cx}
                        cy={drawCy}
                        r={radius}
                        fill={fillHex}
                        stroke={isFlying ? '#7DD3FC' : palette.stroke}
                        strokeWidth={1.8}
                        strokeDasharray={isTunneling ? '3 2' : undefined}
                      />
                    )}

                    <text
                      x={cx}
                      y={drawCy + 3.5}
                      textAnchor="middle"
                      fontSize={sizeCells > 1 ? 12 : 9.5}
                      fontWeight={700}
                      fontFamily="JetBrains Mono, monospace"
                      fill={palette.text}
                      pointerEvents="none"
                    >
                      {token.label}
                    </text>

                    {/* Compact Elevation/Depth Marker directly above lifted/burrowed token */}
                    {zCompact && (
                      <text
                        x={cx}
                        y={drawCy - radius - 3.5}
                        textAnchor="middle"
                        fontSize={7.5}
                        fontWeight={700}
                        fontFamily="JetBrains Mono, monospace"
                        fill={isFlying ? '#38BDF8' : '#F59E0B'}
                        style={{
                          paintOrder: 'stroke',
                          stroke: '#0B1118',
                          strokeWidth: 3,
                        }}
                        pointerEvents="none"
                      >
                        {zCompact}
                      </text>
                    )}

                    {/* HP Bar */}
                    <rect
                      x={xPx + 2}
                      y={drawYPx + spanPx - 4}
                      width={spanPx - 4}
                      height={3.5}
                      rx={1.5}
                      fill="#0B1015"
                      stroke="#1E293B"
                      strokeWidth={0.5}
                      pointerEvents="none"
                    />
                    <rect
                      x={xPx + 2.5}
                      y={drawYPx + spanPx - 3.5}
                      width={Math.max(0, (spanPx - 5) * hpRatio)}
                      height={2.5}
                      rx={1}
                      fill={
                        hpRatio > 0.5
                          ? '#10B981'
                          : hpRatio > 0.25
                            ? '#F59E0B'
                            : '#EF4444'
                      }
                      pointerEvents="none"
                    />

                    {/* Text Tag with HP, Conditions, Z-Elevation & Active Context */}
                    {showFullTags ? (
                      <g pointerEvents="none">
                        <rect
                          x={xPx + spanPx + 4}
                          y={drawYPx - 2}
                          width={tagBoxWidth}
                          height={tagBoxHeight}
                          rx={4}
                          fill="#0E151D"
                          fillOpacity={0.94}
                          stroke={
                            isSelected
                              ? '#F59E0B'
                              : isFlying
                                ? '#0284C7'
                                : isTunneling
                                  ? '#B45309'
                                  : isInCoverShadow
                                    ? '#64748B'
                                    : '#3B4B5E'
                          }
                          strokeWidth={1}
                        />
                        <text
                          x={xPx + spanPx + 9}
                          y={drawYPx + 8.5}
                          fontSize={8.5}
                          fontWeight={600}
                          fontFamily="Plus Jakarta Sans, sans-serif"
                          fill="#F8FAFC"
                        >
                          {token.name} · {token.pos}
                          {zCompact && (
                            <tspan
                              fill={isFlying ? '#38BDF8' : '#F59E0B'}
                              fontFamily="JetBrains Mono, monospace"
                              fontSize={7.8}
                            >
                              {' '}
                              {zCompact}
                            </tspan>
                          )}
                        </text>
                        <text
                          x={xPx + spanPx + 9}
                          y={drawYPx + 18.5}
                          fontSize={8}
                          fontFamily="JetBrains Mono, monospace"
                          fill={
                            hpRatio > 0.5
                              ? '#6EE7B7'
                              : hpRatio > 0.25
                                ? '#FCD34D'
                                : '#FCA5A5'
                          }
                        >
                          HP {token.hp}/{token.maxHp}
                          {token.ac !== undefined ? ` · AC ${token.ac}` : ''}
                        </text>
                        {condLine && (
                          <text
                            x={xPx + spanPx + 9}
                            y={drawYPx + 29}
                            fontSize={7.5}
                            fontWeight={600}
                            fontFamily="JetBrains Mono, monospace"
                            fill="#FBBF24"
                          >
                            {condLine.slice(0, 34)}
                          </text>
                        )}
                        {tagLine && (
                          <text
                            x={xPx + spanPx + 9}
                            y={drawYPx + (condLine ? 39.5 : 29)}
                            fontSize={7.5}
                            fontFamily="JetBrains Mono, monospace"
                            fill="#94A3B8"
                          >
                            {tagLine.slice(0, 34)}
                          </text>
                        )}
                      </g>
                    ) : (
                      <text
                        x={cx}
                        y={drawYPx - (zCompact ? 12 : 4)}
                        textAnchor="middle"
                        fontSize={8.5}
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight={600}
                        fill="#F1F5F9"
                        style={{
                          paintOrder: 'stroke',
                          stroke: '#0F1419',
                          strokeWidth: 3,
                        }}
                        pointerEvents="none"
                      >
                        {token.hp}/{token.maxHp}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>

            {/* Hover Cell Outline */}
            {hoverCell && (
              <rect
                x={RULER_PAD + hoverCell.x * CELL_SIZE + 0.5}
                y={RULER_PAD + hoverCell.y * CELL_SIZE + 0.5}
                width={CELL_SIZE - 1}
                height={CELL_SIZE - 1}
                fill={
                  toolMode === 'move' && selectedToken
                    ? 'rgba(245, 158, 11, 0.16)'
                    : 'rgba(226, 232, 240, 0.10)'
                }
                stroke={
                  toolMode === 'move' && selectedToken ? '#F59E0B' : '#CBD5E1'
                }
                strokeWidth={1.3}
                pointerEvents="none"
              />
            )}

            {/* Direct Line-of-Sight Measurement Ray */}
            {activeLosOrigin && hoverCell && activeLosResult && (
              <g pointerEvents="none">
                <line
                  x1={RULER_PAD + (activeLosOrigin.x + 0.5) * CELL_SIZE}
                  y1={RULER_PAD + (activeLosOrigin.y + 0.5) * CELL_SIZE}
                  x2={RULER_PAD + (hoverCell.x + 0.5) * CELL_SIZE}
                  y2={RULER_PAD + (hoverCell.y + 0.5) * CELL_SIZE}
                  stroke={
                    !activeLosResult.clear
                      ? '#EF4444'
                      : activeLosResult.inCover
                        ? '#F59E0B'
                        : '#10B981'
                  }
                  strokeWidth={2.2}
                  strokeDasharray={activeLosResult.clear ? '6 3' : '4 4'}
                />
                {activeLosResult.blockedAt && (
                  <g>
                    <rect
                      x={
                        RULER_PAD + activeLosResult.blockedAt.x * CELL_SIZE + 2
                      }
                      y={
                        RULER_PAD + activeLosResult.blockedAt.y * CELL_SIZE + 2
                      }
                      width={CELL_SIZE - 4}
                      height={CELL_SIZE - 4}
                      fill="rgba(239, 68, 68, 0.28)"
                      stroke="#EF4444"
                      strokeWidth={1.8}
                    />
                    <line
                      x1={
                        RULER_PAD + activeLosResult.blockedAt.x * CELL_SIZE + 6
                      }
                      y1={
                        RULER_PAD + activeLosResult.blockedAt.y * CELL_SIZE + 6
                      }
                      x2={
                        RULER_PAD +
                        (activeLosResult.blockedAt.x + 1) * CELL_SIZE -
                        6
                      }
                      y2={
                        RULER_PAD +
                        (activeLosResult.blockedAt.y + 1) * CELL_SIZE -
                        6
                      }
                      stroke="#FCA5A5"
                      strokeWidth={2}
                    />
                    <line
                      x1={
                        RULER_PAD +
                        (activeLosResult.blockedAt.x + 1) * CELL_SIZE -
                        6
                      }
                      y1={
                        RULER_PAD + activeLosResult.blockedAt.y * CELL_SIZE + 6
                      }
                      x2={
                        RULER_PAD + activeLosResult.blockedAt.x * CELL_SIZE + 6
                      }
                      y2={
                        RULER_PAD +
                        (activeLosResult.blockedAt.y + 1) * CELL_SIZE -
                        6
                      }
                      stroke="#FCA5A5"
                      strokeWidth={2}
                    />
                  </g>
                )}
              </g>
            )}
          </g>
        </svg>
      </div>

      {/* Minimal Floating Player Controls — Top Left */}
      <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap items-center gap-2">
        <div className="pointer-events-auto flex items-center gap-1 rounded-md border border-slate-700/80 bg-[#141C24]/92 p-1 shadow-lg backdrop-blur-sm">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.32, +(z * 0.85).toFixed(2)))}
            title="Zoom out"
            aria-label="Zoom out"
            className="rounded p-1.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[42px] text-center font-mono-tabular text-xs font-medium text-slate-200">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3.2, +(z * 1.18).toFixed(2)))}
            title="Zoom in"
            aria-label="Zoom in"
            className="rounded p-1.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <div className="mx-0.5 h-4 w-px bg-slate-700" />
          <button
            type="button"
            onClick={centerOnAction}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-1 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <Crosshair className="h-3.5 w-3.5" />
            Center
          </button>
          <button
            type="button"
            onClick={fitFullGrid}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-1 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Fit {cols}×{rows}
          </button>
        </div>

        <div className="pointer-events-auto flex items-center gap-1 rounded-md border border-slate-700/80 bg-[#141C24]/92 p-1 shadow-lg backdrop-blur-sm">
          <button
            type="button"
            onClick={onToggleFogOfWar}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              showFogOfWar
                ? 'bg-amber-500/20 text-amber-300'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            <CloudFog className="h-3.5 w-3.5" />
            Fog & Shadows
          </button>
          <button
            type="button"
            onClick={onToggleRanges}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              showRanges
                ? 'bg-amber-500/20 text-amber-300'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            <Radar className="h-3.5 w-3.5" />
            Ranges
          </button>
          <button
            type="button"
            onClick={onToggleFullTags}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              showFullTags
                ? 'bg-amber-500/20 text-amber-300'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            Stat Tags
          </button>
          <button
            type="button"
            onClick={onToggleTrails}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              showTrails
                ? 'bg-amber-500/20 text-amber-300'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            <Route className="h-3.5 w-3.5" />
            Trails
          </button>
          <button
            type="button"
            onClick={onToggleZAxis}
            title={
              hasVerticalEntities
                ? 'Z-Axis active (flying or tunneling units on board)'
                : 'Enable Z-Axis for flying or tunneling'
            }
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              zAxisActive
                ? 'bg-sky-500/20 text-sky-300'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Z-Axis
          </button>
        </div>

        {/* Conditional Z-Strata Filter Rail — appears ONLY when Z-Axis is active */}
        {zAxisActive && (
          <div className="pointer-events-auto flex items-center gap-1 rounded-md border border-sky-500/35 bg-[#141C24]/92 p-1 shadow-lg backdrop-blur-sm">
            {(
              [
                { id: 'all', label: 'All Z' },
                {
                  id: 'air',
                  label:
                    zStrataCounts.air > 0
                      ? `▲ Air (${zStrataCounts.air})`
                      : '▲ Air',
                },
                { id: 'ground', label: 'Ground' },
                {
                  id: 'sub',
                  label:
                    zStrataCounts.sub > 0
                      ? `▼ Tunnel (${zStrataCounts.sub})`
                      : '▼ Tunnel',
                },
              ] as Array<{ id: ZLayerFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeZLayerFilter(opt.id)}
                className={`whitespace-nowrap rounded px-2 py-1 font-mono-tabular text-[11px] font-medium transition-colors ${
                  zLayerFilter === opt.id
                    ? opt.id === 'air'
                      ? 'bg-sky-500/25 text-sky-200'
                      : opt.id === 'sub'
                        ? 'bg-amber-500/25 text-amber-200'
                        : 'bg-slate-700 text-slate-100'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bottom-Left Coordinate, Scene, Fog Perspective & Drive File Readout */}
      <div className="pointer-events-auto absolute bottom-3 left-3 z-20 flex max-w-[calc(100%-24px)] flex-wrap items-center gap-x-2.5 gap-y-1 rounded-md border border-slate-700/80 bg-[#141C24]/92 px-3.5 py-2 text-xs text-slate-300 shadow-lg backdrop-blur-sm">
        <span className="font-mono-tabular font-semibold text-amber-300">
          {hoveredCoord || '—'}
        </span>
        <span aria-hidden="true" className="text-slate-600">
          ·
        </span>
        <span className="font-medium text-slate-100">{board.title}</span>
        <span aria-hidden="true" className="text-slate-600">
          ·
        </span>
        <span className="font-mono-tabular text-slate-400">
          Round {board.round} · {cols}×{rows}
        </span>
        {showFogOfWar && fogObservers.length > 0 && (
          <>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span className="text-slate-300">
              Vision:{' '}
              {fogObservers.length === 1
                ? fogObservers[0].label
                : `Party (${fogObservers.length})`}
            </span>
          </>
        )}
        <span aria-hidden="true" className="text-slate-600">
          ·
        </span>
        <button
          type="button"
          onClick={onOpenDriveModal}
          className="inline-flex items-center gap-1 text-slate-300 transition-colors hover:text-amber-300"
        >
          <FolderOpen className="h-3 w-3 text-amber-400" />
          <span>{linkedFileName || 'Local Map (Link Drive)'}</span>
          {autoRefreshSec > 0 && (
            <span className="font-mono-tabular text-slate-400">
              ({autoRefreshSec}s)
            </span>
          )}
        </button>

        {hoveredObstacle && (
          <>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span className="text-slate-200">
              {hoveredObstacle.name || hoveredObstacle.kind}
              {hoveredObstacle.state ? ` (${hoveredObstacle.state})` : ''}
            </span>
          </>
        )}

        {activeLosResult && activeLosOrigin && hoveredCoord && (
          <>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span
              className={`font-mono-tabular font-medium ${
                !activeLosResult.clear
                  ? 'text-red-400'
                  : activeLosResult.inCover
                    ? 'text-amber-300'
                    : 'text-emerald-400'
              }`}
            >
              {toCoord(activeLosOrigin.x, activeLosOrigin.y)} → {hoveredCoord}:{' '}
              {activeLosResult.distanceFeet} ft (
              {getRangeBandLabel(activeLosResult.distanceFeet, board.grid.cellFeet)}
              {activeLosResult.verticalDeltaFeet !== 0
                ? `, ΔZ ${formatZFeet(activeLosResult.verticalDeltaFeet)}`
                : ''}
              ){' '}
              {!activeLosResult.clear
                ? `· Blocked @ ${activeLosResult.blockedAt?.coord}`
                : activeLosResult.inCover
                  ? `· In Cover (${activeLosResult.coverAt?.obstacleName})`
                  : '· Clear LOS'}
            </span>
          </>
        )}

        {syncNotice && (
          <>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span className="text-emerald-400">{syncNotice}</span>
          </>
        )}
      </div>

      {/* Compact Player-View Entity Card — Bottom Right */}
      {showPlayerCard && (selectedToken || selectedInteractive) && (
        <div className="pointer-events-auto absolute bottom-3 right-3 z-20 w-76 rounded-md border border-slate-700/80 bg-[#141C24]/95 p-4 shadow-2xl backdrop-blur-sm">
          {selectedToken ? (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-display text-sm font-semibold text-slate-100">
                    {selectedToken.name}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono-tabular text-xs text-slate-400">
                    <span>{FACTION_PALETTE[selectedToken.faction].label}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-300">{selectedToken.pos}</span>
                    {(selectedToken.z ?? 0) !== 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            (selectedToken.z ?? 0) > 0
                              ? 'font-semibold text-sky-400'
                              : 'font-semibold text-amber-400'
                          }
                        >
                          {formatZCompact(selectedToken.z)}
                        </span>
                      </>
                    )}
                    {selectedToken.initiative !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>INIT {selectedToken.initiative}</span>
                      </>
                    )}
                    {selectedToken.ac !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>AC {selectedToken.ac}</span>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowCondPicker(false);
                    onSelectToken(null);
                  }}
                  aria-label="Close token info"
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Range Bands readout for selected Player or Ally */}
              {(selectedToken.faction === 'player' ||
                selectedToken.faction === 'ally') && (
                <div className="flex flex-wrap items-center gap-x-2 border-y border-slate-800 py-1.5 font-mono-tabular text-[11px]">
                  <span className="text-emerald-400">
                    Melee {board.grid.cellFeet} ft
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-sky-400">
                    Close {board.grid.cellFeet * 6} ft
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-amber-400">
                    Far {board.grid.cellFeet * 12} ft
                  </span>
                </div>
              )}

              {/* Optional Z-Axis Elevation / Depth Controls — visible only when active or unit is flying/tunneling */}
              {(zAxisActive || (selectedToken.z ?? 0) !== 0) && (
                <div className="space-y-1.5 border-b border-slate-800 pb-2.5">
                  <div className="flex items-center justify-between font-mono-tabular text-[11px]">
                    <span className="text-slate-400">Z Elevation / Depth</span>
                    <span
                      className={
                        (selectedToken.z ?? 0) > 0
                          ? 'font-semibold text-sky-400'
                          : (selectedToken.z ?? 0) < 0
                            ? 'font-semibold text-amber-400'
                            : 'text-slate-400'
                      }
                    >
                      {(selectedToken.z ?? 0) > 0
                        ? `Flying ${formatZFeet(selectedToken.z)}`
                        : (selectedToken.z ?? 0) < 0
                          ? `Tunneling ${formatZFeet(selectedToken.z)}`
                          : 'Ground (0 ft)'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {[-10, -5, 0, 5, 10].map((step) => (
                      <button
                        key={step}
                        type="button"
                        onClick={() => {
                          const cur = selectedToken.z ?? 0;
                          const nextZ =
                            step === 0
                              ? 0
                              : Math.max(-500, Math.min(500, cur + step));
                          onUpdateToken(selectedToken.id, {
                            prevZ: cur,
                            z: nextZ === 0 ? undefined : nextZ,
                          });
                        }}
                        className="flex-1 rounded border border-slate-700 bg-[#0F1419] py-0.5 font-mono-tabular text-[11px] text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-800"
                      >
                        {step === 0 ? '0 ft' : step > 0 ? `+${step}` : step}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Cover Shadow Status for visible targets */}
              {selectedTokenVis === 'cover_shadow' && (
                <div className="font-mono-tabular text-[11px] font-medium text-amber-300">
                  Target is currently in Cover Shadow from active vision
                </div>
              )}

              {/* HP */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">HP</span>
                  <span className="font-mono-tabular font-semibold text-slate-100">
                    {selectedToken.hp} / {selectedToken.maxHp}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full ${
                      selectedToken.hp / Math.max(1, selectedToken.maxHp) > 0.5
                        ? 'bg-emerald-500'
                        : selectedToken.hp / Math.max(1, selectedToken.maxHp) >
                            0.25
                          ? 'bg-amber-500'
                          : 'bg-red-500'
                    }`}
                    style={{
                      width: `${Math.max(
                        0,
                        Math.min(
                          100,
                          (selectedToken.hp / Math.max(1, selectedToken.maxHp)) *
                            100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>

              {/* Condition Tags Tracking */}
              <div className="space-y-1.5 border-t border-slate-800 pt-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-400">Conditions</span>
                  <button
                    type="button"
                    onClick={() => setShowCondPicker((v) => !v)}
                    className="font-medium text-amber-400 hover:text-amber-300"
                  >
                    {showCondPicker ? 'Done' : '+ Tag'}
                  </button>
                </div>
                {selectedToken.conditions &&
                selectedToken.conditions.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono-tabular text-[11px] text-amber-300">
                    {selectedToken.conditions.map((cond, idx) => (
                      <span
                        key={cond}
                        className="inline-flex items-center gap-1"
                      >
                        {idx > 0 && (
                          <span aria-hidden="true" className="mr-1 text-slate-600">
                            ·
                          </span>
                        )}
                        <span>[{cond}]</span>
                        <button
                          type="button"
                          onClick={() => handleToggleCardCondition(cond)}
                          aria-label={`Remove ${cond}`}
                          className="text-slate-500 hover:text-red-400"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500">None active</div>
                )}

                {showCondPicker && (
                  <div className="mt-1.5 space-y-2 rounded border border-slate-800 bg-[#0F1419] p-2">
                    <div className="flex flex-wrap gap-1">
                      {QUICK_PLAYER_CONDITIONS.map((cond) => {
                        const has = (selectedToken.conditions || []).includes(
                          cond
                        );
                        return (
                          <button
                            key={cond}
                            type="button"
                            onClick={() => handleToggleCardCondition(cond)}
                            className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
                              has
                                ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                                : 'border-slate-700 text-slate-300 hover:border-slate-500'
                            }`}
                          >
                            {cond}
                          </button>
                        );
                      })}
                    </div>
                    <form onSubmit={handleAddCardCondition} className="flex gap-1">
                      <input
                        type="text"
                        value={customCondText}
                        onChange={(e) => setCustomCondText(e.target.value)}
                        placeholder="Custom condition..."
                        className="min-w-0 flex-1 rounded border border-slate-700 bg-[#141B23] px-2 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700"
                      >
                        Add
                      </button>
                    </form>
                  </div>
                )}
              </div>

              {/* Resource / Active Context Tags */}
              {selectedToken.tags &&
                Object.keys(selectedToken.tags).length > 0 && (
                  <div className="space-y-1 border-t border-slate-800 pt-2 font-mono-tabular text-[11px] text-slate-300">
                    {Object.entries(selectedToken.tags).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-2">
                        <span className="text-slate-400">{k}</span>
                        <span className="truncate text-slate-100">
                          {String(v)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

              {selectedToken.notes && (
                <p className="border-t border-slate-800 pt-2 text-xs leading-relaxed text-slate-400">
                  {selectedToken.notes}
                </p>
              )}

              <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-2.5">
                {!zAxisActive && (selectedToken.z ?? 0) === 0 ? (
                  <button
                    type="button"
                    onClick={onToggleZAxis}
                    className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium text-sky-400 hover:text-sky-300"
                  >
                    <Layers className="h-3 w-3" />
                    Fly / Tunnel
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-500">
                    Hold Shift to check LOS
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onOpenMovePromptForToken(selectedToken.id)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-500/20"
                >
                  <MessageSquare className="h-3 w-3" />
                  Move Prompt
                </button>
              </div>
            </div>
          ) : selectedInteractive ? (
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-display text-sm font-semibold text-slate-100">
                    {selectedInteractive.name}
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-xs text-slate-400">
                    {selectedInteractive.kind} · {selectedInteractive.pos} ·{' '}
                    {selectedInteractive.state}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectInteractive(null)}
                  aria-label="Close object info"
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {selectedInteractive.tags &&
                Object.keys(selectedInteractive.tags).length > 0 && (
                  <div className="space-y-1 border-t border-slate-800 pt-2 font-mono-tabular text-[11px] text-slate-300">
                    {Object.entries(selectedInteractive.tags).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-2">
                        <span className="text-slate-400">{k}</span>
                        <span className="text-slate-100">{String(v)}</span>
                      </div>
                    ))}
                  </div>
                )}
              {selectedInteractive.notes && (
                <p className="border-t border-slate-800 pt-2 text-xs leading-relaxed text-slate-400">
                  {selectedInteractive.notes}
                </p>
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};

function getRangeBandLabel(distanceFeet: number, cellFeet: number): string {
  if (distanceFeet <= cellFeet) return 'Melee';
  if (distanceFeet <= cellFeet * 6) return 'Close';
  if (distanceFeet <= cellFeet * 12) return 'Far';
  return 'Distant';
}

function getHexagonPoints(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 6;
    pts.push(
      `${(cx + r * Math.cos(angle)).toFixed(1)},${(
        cy +
        r * Math.sin(angle)
      ).toFixed(1)}`
    );
  }
  return pts.join(' ');
}

function getInteractiveGlyph(item: InteractiveElement): string {
  switch (item.kind) {
    case 'chest':
      return 'CH';
    case 'trap':
      return 'TR';
    case 'lever':
      return 'LV';
    case 'light':
      return 'LT';
    case 'portal':
      return 'PT';
    case 'clue':
      return 'CL';
    default:
      return 'OB';
  }
}
