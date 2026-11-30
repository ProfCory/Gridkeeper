import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CloudUpload,
  Copy,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileUp,
  Hand,
  History,
  LayoutTemplate,
  MapPin,
  Move,
  Plus,
  RotateCcw,
  Ruler,
  Shield,
  Square,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  BattleBoardState,
  BoardToolMode,
  InspectorTab,
  InteractiveElement,
  InteractiveKind,
  ObstacleKind,
  TokenEntity,
  TokenFaction,
} from '../types/board';
import {
  buildObstacleMap,
  checkLineOfSight,
  formatZCompact,
  formatZFeet,
  parseCoord,
} from '../utils/coordinates';
import {
  buildActiveContextSnapshot,
  buildLlmSchemaInstructions,
  buildMovementPrompt,
} from '../utils/prompts';
import { StarterPresetId } from '../utils/parser';
import { CampaignSnapshot } from '../utils/campaignBundle';

interface InspectorPanelProps {
  drawerMode: 'admin' | 'prompt';
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  onClose: () => void;
  board: BattleBoardState;
  toolMode: BoardToolMode;
  onChangeToolMode: (mode: BoardToolMode) => void;
  placeObstacleKind: ObstacleKind;
  onChangePlaceObstacleKind: (kind: ObstacleKind) => void;
  placeInteractiveKind: InteractiveKind;
  onChangePlaceInteractiveKind: (kind: InteractiveKind) => void;
  placeTokenFaction: TokenFaction;
  onChangePlaceTokenFaction: (faction: TokenFaction) => void;
  selectedTokenId: string | null;
  selectedInteractiveId: string | null;
  onSelectToken: (id: string | null) => void;
  onSelectInteractive: (id: string | null) => void;
  onUpdateToken: (id: string, patch: Partial<TokenEntity>) => void;
  onMoveToken: (id: string, destCoord: string) => void;
  onDeleteToken: (id: string) => void;
  onSetActiveTurn: (id: string) => void;
  onUpdateBoardMeta: (patch: Partial<BattleBoardState>) => void;
  onUpdateInteractive: (id: string, patch: Partial<InteractiveElement>) => void;
  onDeleteInteractive: (id: string) => void;
  onToggleDoorState: (obstacleId: string) => void;
  onDeleteObstacle: (obstacleId: string) => void;
  onApplyRawJson: (raw: string) => { ok: boolean; error?: string };
  onRequestLoadPreset: (preset: StarterPresetId) => void;
  showHiddenInteractives: boolean;
  onToggleHiddenInteractives: () => void;
  zAxisActive: boolean;
  onEnableZAxis: () => void;
  driveFileName?: string;
  questFileName?: string;
  gmSecretFileName?: string;
  canSaveToDrive: boolean;
  hasUnsavedDriveEdits: boolean;
  onRequestSaveToDrive: () => void;
  lastMoveInfo: {
    actorId: string;
    fromCoord: string;
    toCoord: string;
  } | null;
  snapshots: CampaignSnapshot[];
  onSaveSnapshot: (label?: string) => void;
  onRequestRestoreSnapshot: (snapshotId: string) => void;
  onExportAll: () => void;
  onLoadAllFiles: (files: FileList) => void;
  onRequestLoadPlaceholderTemplateAll: () => void;
  onDownloadPlaceholderTemplate: () => void;
}

const FACTION_LABEL: Record<TokenFaction, string> = {
  player: 'PC',
  ally: 'Ally',
  enemy: 'Enemy',
  neutral: 'Neutral',
};

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  drawerMode,
  activeTab,
  onChangeTab,
  onClose,
  board,
  toolMode,
  onChangeToolMode,
  placeObstacleKind,
  onChangePlaceObstacleKind,
  placeInteractiveKind,
  onChangePlaceInteractiveKind,
  placeTokenFaction,
  onChangePlaceTokenFaction,
  selectedTokenId,
  selectedInteractiveId,
  onSelectToken,
  onSelectInteractive,
  onUpdateToken,
  onMoveToken,
  onDeleteToken,
  onSetActiveTurn,
  onUpdateBoardMeta,
  onUpdateInteractive,
  onDeleteInteractive,
  onToggleDoorState,
  onDeleteObstacle,
  onApplyRawJson,
  onRequestLoadPreset,
  showHiddenInteractives,
  onToggleHiddenInteractives,
  zAxisActive,
  onEnableZAxis,
  driveFileName,
  questFileName,
  gmSecretFileName,
  canSaveToDrive,
  hasUnsavedDriveEdits,
  onRequestSaveToDrive,
  lastMoveInfo,
  snapshots,
  onSaveSnapshot,
  onRequestRestoreSnapshot,
  onExportAll,
  onLoadAllFiles,
  onRequestLoadPlaceholderTemplateAll,
  onDownloadPlaceholderTemplate,
}) => {
  const [newTagKey, setNewTagKey] = useState('');
  const [newTagVal, setNewTagVal] = useState('');
  const [newCondition, setNewCondition] = useState('');
  const [coordInput, setCoordInput] = useState('');
  const [showAdminZRow, setShowAdminZRow] = useState(false);

  // Prompt builder states
  const [plannedDestCoord, setPlannedDestCoord] = useState<string>('');
  const [plannedDestZ, setPlannedDestZ] = useState<string>('');
  const [showPromptZInput, setShowPromptZInput] = useState(false);
  const [promptTargetId, setPromptTargetId] = useState<string>('');
  const [promptActionNote, setPromptActionNote] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // JSON editor states
  const [jsonDraft, setJsonDraft] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [jsonAppliedMsg, setJsonAppliedMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const loadAllInputRef = useRef<HTMLInputElement>(null);

  const selectedToken = useMemo(
    () => board.tokens.find((t) => t.id === selectedTokenId) || null,
    [board.tokens, selectedTokenId]
  );

  const selectedInteractive = useMemo(
    () => board.interactives.find((i) => i.id === selectedInteractiveId) || null,
    [board.interactives, selectedInteractiveId]
  );

  useEffect(() => {
    if (selectedToken) {
      setCoordInput(selectedToken.pos);
    }
  }, [selectedToken]);

  useEffect(() => {
    if (activeTab === 'schema') {
      setJsonDraft(JSON.stringify(board, null, 2));
      setJsonError(null);
    }
  }, [activeTab, board]);

  const obstacleMap = useMemo(
    () => buildObstacleMap(board.obstacles, board.grid),
    [board.obstacles, board.grid]
  );

  const losMatrix = useMemo(() => {
    if (!selectedToken) return [];
    const origin = parseCoord(selectedToken.pos);
    if (!origin) return [];
    const originZ = selectedToken.z ?? 0;
    return board.tokens
      .filter((t) => t.id !== selectedToken.id)
      .map((other) => {
        const dest = parseCoord(other.pos);
        if (!dest) return null;
        return {
          token: other,
          los: checkLineOfSight(
            origin,
            dest,
            obstacleMap,
            board.grid.cellFeet,
            originZ,
            other.z ?? 0
          ),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [selectedToken, board.tokens, obstacleMap, board.grid.cellFeet]);

  const promptActor =
    selectedToken ||
    board.tokens.find((t) => t.id === lastMoveInfo?.actorId) ||
    board.tokens[0] ||
    null;

  const generatedMovePrompt = useMemo(() => {
    if (!promptActor) return 'Select or add a token to generate a movement prompt.';
    const validPlanned =
      plannedDestCoord.trim() && parseCoord(plannedDestCoord.trim())
        ? plannedDestCoord.trim().toUpperCase()
        : null;
    const parsedPlannedZ =
      plannedDestZ.trim() !== '' && Number.isFinite(Number(plannedDestZ.trim()))
        ? Math.max(-500, Math.min(500, Math.round(Number(plannedDestZ.trim()))))
        : undefined;
    const fromCoord = validPlanned
      ? promptActor.pos
      : lastMoveInfo && lastMoveInfo.actorId === promptActor.id
        ? lastMoveInfo.fromCoord
        : promptActor.prevPos || promptActor.pos;
    const toCoord = validPlanned || promptActor.pos;
    const fromZ =
      parsedPlannedZ !== undefined
        ? promptActor.z ?? 0
        : promptActor.prevZ ?? promptActor.z ?? 0;
    const toZ = parsedPlannedZ !== undefined ? parsedPlannedZ : promptActor.z ?? 0;
    const targetToken =
      board.tokens.find((t) => t.id === promptTargetId) || null;
    return buildMovementPrompt({
      board,
      actor: promptActor,
      fromCoord,
      toCoord,
      fromZ,
      toZ,
      targetToken,
      actionNote: promptActionNote,
      driveFileName,
    });
  }, [
    board,
    promptActor,
    plannedDestCoord,
    plannedDestZ,
    lastMoveInfo,
    promptTargetId,
    promptActionNote,
    driveFileName,
  ]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Fallback textarea copy for restricted iframe clipboard contexts
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    }
  };

  const handleCoordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedToken) return;
    const parsed = parseCoord(coordInput);
    if (
      parsed &&
      parsed.x < board.grid.cols &&
      parsed.y < board.grid.rows
    ) {
      onMoveToken(selectedToken.id, coordInput.trim().toUpperCase());
    }
  };

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedToken || !newTagKey.trim()) return;
    const nextTags = {
      ...(selectedToken.tags || {}),
      [newTagKey.trim()]: newTagVal.trim() || 'Active',
    };
    onUpdateToken(selectedToken.id, { tags: nextTags });
    setNewTagKey('');
    setNewTagVal('');
  };

  const handleRemoveTag = (key: string) => {
    if (!selectedToken || !selectedToken.tags) return;
    const nextTags = { ...selectedToken.tags };
    delete nextTags[key];
    onUpdateToken(selectedToken.id, { tags: nextTags });
  };

  const handleAddCondition = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedToken || !newCondition.trim()) return;
    const current = selectedToken.conditions || [];
    if (!current.includes(newCondition.trim())) {
      onUpdateToken(selectedToken.id, {
        conditions: [...current, newCondition.trim()],
      });
    }
    setNewCondition('');
  };

  const handleRemoveCondition = (cond: string) => {
    if (!selectedToken) return;
    onUpdateToken(selectedToken.id, {
      conditions: (selectedToken.conditions || []).filter((c) => c !== cond),
    });
  };

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(board, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${board.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'battle-board'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLocalImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setJsonDraft(content);
      const res = onApplyRawJson(content);
      if (res.ok) {
        setJsonError(null);
        setJsonAppliedMsg(`Imported "${file.name}"`);
        setTimeout(() => setJsonAppliedMsg(null), 2500);
      } else {
        setJsonError(res.error || 'Could not parse imported file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <aside className="flex h-full w-full flex-col border-l border-slate-700/80 bg-[#141B23] shadow-2xl">
      {/* Drawer Header */}
      <div className="shrink-0 border-b border-slate-800 px-5 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-100">
              {drawerMode === 'admin'
                ? 'GM & Admin Controls'
                : 'Chat Movement Prompt'}
            </h2>
            <p className="text-[11px] text-slate-400">
              {drawerMode === 'admin'
                ? 'Edit entities, map obstacles, or raw JSON state'
                : 'Copy chess-coordinate moves for your LLM GM'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {drawerMode === 'admin' && (
          <div className="mt-3 space-y-2.5">
            <div className="grid grid-cols-3 gap-1 rounded-md bg-[#0F1419] p-1">
              {(
                [
                  { id: 'entities', label: 'Entities' },
                  { id: 'tools', label: 'Board Tools' },
                  { id: 'schema', label: 'JSON' },
                ] as Array<{ id: InspectorTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangeTab(tab.id)}
                  className={`whitespace-nowrap rounded px-2 py-1.5 text-xs font-medium transition-colors ${
                    activeTab === tab.id
                      ? 'bg-slate-800 text-amber-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {canSaveToDrive && (
              <button
                type="button"
                onClick={onRequestSaveToDrive}
                className={`flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  hasUnsavedDriveEdits
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'border-slate-700 bg-[#0F1419] text-slate-300 hover:border-slate-500 hover:text-white'
                }`}
              >
                <CloudUpload className="h-3.5 w-3.5" />
                {hasUnsavedDriveEdits
                  ? 'Save Admin Edits to Drive'
                  : 'Save Current State to Drive'}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-5">
        {/* ================= ENTITIES TAB ================= */}
        {drawerMode === 'admin' && activeTab === 'entities' && (
          <div className="space-y-6">
            {/* Encounter Title & Round Controls */}
            <section className="space-y-3 border-b border-slate-800 pb-5">
              <div className="flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={board.title}
                  onChange={(e) => onUpdateBoardMeta({ title: e.target.value })}
                  aria-label="Encounter title"
                  className="min-w-0 flex-1 bg-transparent font-display text-base font-semibold text-slate-100 focus:border-b focus:border-amber-500 focus:outline-none"
                />
                <div className="flex shrink-0 items-center gap-1 rounded-md border border-slate-700 bg-[#0F1419] px-1.5 py-1">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateBoardMeta({ round: Math.max(1, board.round - 1) })
                    }
                    className="rounded px-1.5 py-0.5 text-xs text-slate-300 hover:bg-slate-800"
                    aria-label="Previous round"
                  >
                    −
                  </button>
                  <span className="px-1 font-mono-tabular text-xs font-semibold text-amber-300">
                    R{board.round}
                  </span>
                  <button
                    type="button"
                    onClick={() => onUpdateBoardMeta({ round: board.round + 1 })}
                    className="rounded px-1.5 py-0.5 text-xs text-slate-300 hover:bg-slate-800"
                    aria-label="Next round"
                  >
                    +
                  </button>
                </div>
              </div>
              <textarea
                rows={2}
                value={board.notes || ''}
                onChange={(e) => onUpdateBoardMeta({ notes: e.target.value })}
                placeholder="Active scene context notes for solo play and LLM GM..."
                className="w-full resize-none rounded-md border border-slate-800 bg-[#0F1419] px-3 py-2 text-xs leading-relaxed text-slate-300 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </section>

            {/* Selected Token Inspector */}
            {selectedToken ? (
              <section className="space-y-4 border-b border-slate-800 pb-6">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <input
                      type="text"
                      value={selectedToken.name}
                      onChange={(e) =>
                        onUpdateToken(selectedToken.id, { name: e.target.value })
                      }
                      aria-label="Token name"
                      className="w-full bg-transparent font-display text-base font-semibold text-slate-100 focus:border-b focus:border-amber-500 focus:outline-none"
                    />
                    <div className="mt-1 flex items-center gap-2 font-mono-tabular text-xs text-slate-400">
                      <span>{selectedToken.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{FACTION_LABEL[selectedToken.faction]}</span>
                      {selectedToken.prevPos && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {selectedToken.prevPos} → {selectedToken.pos}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onSetActiveTurn(selectedToken.id)}
                      className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        board.activeTurnId === selectedToken.id
                          ? 'bg-sky-500/20 text-sky-300'
                          : 'border border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {board.activeTurnId === selectedToken.id
                        ? 'Active Turn'
                        : 'Set Turn'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteToken(selectedToken.id)}
                      aria-label="Delete selected token"
                      className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-500/15 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Coordinate Move + Basic Attributes */}
                <div className="grid grid-cols-4 gap-2">
                  <form onSubmit={handleCoordSubmit} className="col-span-1">
                    <label className="block text-[11px] font-medium text-slate-400">
                      Pos
                    </label>
                    <div className="mt-1 flex">
                      <input
                        type="text"
                        value={coordInput}
                        onChange={(e) => setCoordInput(e.target.value.toUpperCase())}
                        onBlur={handleCoordSubmit}
                        className="w-full rounded-md border border-slate-700 bg-[#0F1419] px-2 py-1.5 font-mono-tabular text-xs font-semibold text-amber-300 focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  </form>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400">
                      Init
                    </label>
                    <input
                      type="number"
                      value={selectedToken.initiative ?? ''}
                      onChange={(e) =>
                        onUpdateToken(selectedToken.id, {
                          initiative:
                            e.target.value === ''
                              ? undefined
                              : Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full rounded-md border border-slate-700 bg-[#0F1419] px-2 py-1.5 font-mono-tabular text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400">
                      AC
                    </label>
                    <input
                      type="number"
                      value={selectedToken.ac ?? ''}
                      onChange={(e) =>
                        onUpdateToken(selectedToken.id, {
                          ac: e.target.value === '' ? undefined : Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full rounded-md border border-slate-700 bg-[#0F1419] px-2 py-1.5 font-mono-tabular text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400">
                      Vision
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={60}
                      value={selectedToken.vision ?? 18}
                      onChange={(e) =>
                        onUpdateToken(selectedToken.id, {
                          vision: Math.max(2, Math.min(60, Number(e.target.value) || 18)),
                        })
                      }
                      className="mt-1 w-full rounded-md border border-slate-700 bg-[#0F1419] px-2 py-1.5 font-mono-tabular text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Optional Z-Axis (Flying / Tunneling) — shown only when active or needed */}
                {zAxisActive || showAdminZRow || (selectedToken.z ?? 0) !== 0 ? (
                  <div className="space-y-2 rounded-md border border-slate-800 bg-[#0F1419] p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">
                        Z-Axis (Fly / Tunnel)
                      </span>
                      <span
                        className={`font-mono-tabular font-semibold ${
                          (selectedToken.z ?? 0) > 0
                            ? 'text-sky-400'
                            : (selectedToken.z ?? 0) < 0
                              ? 'text-amber-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {(selectedToken.z ?? 0) > 0
                          ? `Flying ${formatZFeet(selectedToken.z)}`
                          : (selectedToken.z ?? 0) < 0
                            ? `Tunneling ${formatZFeet(selectedToken.z)}`
                            : 'Ground (0 ft)'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {[-10, -5, 0, 5, 10].map((step) => (
                        <button
                          key={step}
                          type="button"
                          onClick={() => {
                            const cur = selectedToken.z ?? 0;
                            const nextZ = step === 0 ? 0 : Math.max(-500, Math.min(500, cur + step));
                            onUpdateToken(selectedToken.id, {
                              prevZ: cur,
                              z: nextZ === 0 ? undefined : nextZ,
                            });
                          }}
                          className="flex-1 rounded border border-slate-700 py-1 font-mono-tabular text-[11px] font-medium text-slate-200 transition-colors hover:bg-slate-800"
                        >
                          {step === 0 ? '0 ft' : step > 0 ? `+${step}` : step}
                        </button>
                      ))}
                      <input
                        type="number"
                        step={5}
                        min={-500}
                        max={500}
                        value={selectedToken.z ?? 0}
                        onChange={(e) => {
                          const raw = Number(e.target.value);
                          const val = Number.isFinite(raw)
                            ? Math.max(-500, Math.min(500, Math.round(raw)))
                            : 0;
                          onUpdateToken(selectedToken.id, {
                            prevZ: selectedToken.z ?? 0,
                            z: val === 0 ? undefined : val,
                          });
                        }}
                        aria-label="Z elevation in feet"
                        className="w-16 rounded border border-slate-700 bg-[#141B23] px-2 py-1 text-right font-mono-tabular text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>Ground plane (Z inactive)</span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAdminZRow(true);
                        onEnableZAxis();
                      }}
                      className="font-medium text-sky-400 hover:text-sky-300"
                    >
                      + Set Elevation / Depth (Z)
                    </button>
                  </div>
                )}

                {/* HP Controls */}
                <div className="space-y-2 rounded-md border border-slate-800 bg-[#0F1419] p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-300">Hit Points</span>
                    <span className="font-mono-tabular font-semibold text-slate-100">
                      {selectedToken.hp} / {selectedToken.maxHp}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full transition-all duration-150 ${
                        selectedToken.hp / Math.max(1, selectedToken.maxHp) > 0.5
                          ? 'bg-emerald-500'
                          : selectedToken.hp / Math.max(1, selectedToken.maxHp) > 0.25
                            ? 'bg-amber-500'
                            : 'bg-red-500'
                      }`}
                      style={{
                        width: `${Math.max(
                          0,
                          Math.min(100, (selectedToken.hp / Math.max(1, selectedToken.maxHp)) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-1.5 pt-1">
                    {[-5, -1, 1, 5].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        onClick={() =>
                          onUpdateToken(selectedToken.id, {
                            hp: Math.max(
                              0,
                              Math.min(selectedToken.maxHp, selectedToken.hp + delta)
                            ),
                          })
                        }
                        className="flex-1 rounded border border-slate-700 py-1 font-mono-tabular text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800"
                      >
                        {delta > 0 ? `+${delta}` : delta}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Faction, Size & Glyph */}
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400">
                      Faction
                    </label>
                    <select
                      value={selectedToken.faction}
                      onChange={(e) =>
                        onUpdateToken(selectedToken.id, {
                          faction: e.target.value as TokenFaction,
                        })
                      }
                      className="mt-1 w-full rounded-md border border-slate-700 bg-[#0F1419] px-2 py-1.5 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                    >
                      <option value="player">Player</option>
                      <option value="ally">Ally</option>
                      <option value="enemy">Enemy</option>
                      <option value="neutral">Neutral</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400">
                      Size
                    </label>
                    <select
                      value={selectedToken.size || 1}
                      onChange={(e) =>
                        onUpdateToken(selectedToken.id, {
                          size: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full rounded-md border border-slate-700 bg-[#0F1419] px-2 py-1.5 font-mono-tabular text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                    >
                      <option value={1}>1×1 (Med)</option>
                      <option value={2}>2×2 (Lrg)</option>
                      <option value={3}>3×3 (Huge)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400">
                      Glyph
                    </label>
                    <input
                      type="text"
                      maxLength={3}
                      value={selectedToken.label}
                      onChange={(e) =>
                        onUpdateToken(selectedToken.id, {
                          label: e.target.value.toUpperCase(),
                        })
                      }
                      className="mt-1 w-full rounded-md border border-slate-700 bg-[#0F1419] px-2 py-1.5 font-mono-tabular text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Custom Text Tags for Active Context */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-200">
                    Tracked Text Tags (Active Context)
                  </div>
                  {selectedToken.tags && Object.keys(selectedToken.tags).length > 0 && (
                    <div className="divide-y divide-slate-800/80 rounded-md border border-slate-800 bg-[#0F1419]">
                      {Object.entries(selectedToken.tags).map(([k, v]) => (
                        <div
                          key={k}
                          className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
                        >
                          <div className="min-w-0 truncate font-mono-tabular">
                            <span className="text-slate-400">{k}:</span>{' '}
                            <span className="text-slate-100">{String(v)}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveTag(k)}
                            aria-label={`Remove tag ${k}`}
                            className="text-slate-500 hover:text-red-400"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <form onSubmit={handleAddTag} className="flex gap-1.5">
                    <input
                      type="text"
                      value={newTagKey}
                      onChange={(e) => setNewTagKey(e.target.value)}
                      placeholder="Key (e.g. Arrows)"
                      className="w-1/2 rounded-md border border-slate-700 bg-[#0F1419] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={newTagVal}
                      onChange={(e) => setNewTagVal(e.target.value)}
                      placeholder="Value (14)"
                      className="w-1/2 rounded-md border border-slate-700 bg-[#0F1419] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      aria-label="Add context tag"
                      className="shrink-0 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-100 hover:bg-slate-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </form>
                </div>

                {/* Condition Tags */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-200">
                    Condition Tags
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {[
                      'Concentrating',
                      'Hidden',
                      'Half Cover',
                      'Prone',
                      'Poisoned',
                      'Blessed',
                      'Blinded',
                      'Stunned',
                    ].map((preset) => {
                      const active = (selectedToken.conditions || []).includes(preset);
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            const current = selectedToken.conditions || [];
                            onUpdateToken(selectedToken.id, {
                              conditions: active
                                ? current.filter((c) => c !== preset)
                                : [...current, preset],
                            });
                          }}
                          className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
                            active
                              ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                              : 'border-slate-700 bg-[#0F1419] text-slate-400 hover:border-slate-500 hover:text-slate-200'
                          }`}
                        >
                          {preset}
                        </button>
                      );
                    })}
                  </div>
                  {selectedToken.conditions && selectedToken.conditions.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-tabular text-xs text-amber-300">
                      {selectedToken.conditions.map((cond) => (
                        <span key={cond} className="inline-flex items-center gap-1">
                          <span>[{cond}]</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveCondition(cond)}
                            aria-label={`Remove condition ${cond}`}
                            className="text-slate-500 hover:text-red-400"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <form onSubmit={handleAddCondition} className="flex gap-1.5">
                    <input
                      type="text"
                      value={newCondition}
                      onChange={(e) => setNewCondition(e.target.value)}
                      placeholder="Add condition (e.g. Poisoned, Prone)"
                      className="flex-1 rounded-md border border-slate-700 bg-[#0F1419] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="whitespace-nowrap rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                    >
                      Add
                    </button>
                  </form>
                </div>

                {/* Quick Move Mode Trigger */}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onChangeToolMode('move')}
                    className={`flex-1 whitespace-nowrap rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                      toolMode === 'move'
                        ? 'bg-amber-500 text-slate-950'
                        : 'border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                    }`}
                  >
                    {toolMode === 'move'
                      ? 'Click Grid Cell to Move'
                      : 'Move Token on Grid'}
                  </button>
                  {selectedToken.path && selectedToken.path.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateToken(selectedToken.id, {
                          prevPos: undefined,
                          path: [selectedToken.pos],
                        })
                      }
                      className="whitespace-nowrap rounded-md border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                    >
                      Clear Trail
                    </button>
                  )}
                </div>
              </section>
            ) : selectedInteractive ? (
              <section className="space-y-3 border-b border-slate-800 pb-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-display text-base font-semibold text-slate-100">
                      {selectedInteractive.name}
                    </div>
                    <div className="mt-0.5 font-mono-tabular text-xs text-slate-400">
                      {selectedInteractive.kind} · {selectedInteractive.pos}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteInteractive(selectedInteractive.id)}
                    aria-label="Delete interactive object"
                    className="rounded p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400">
                      State
                    </label>
                    <input
                      type="text"
                      value={selectedInteractive.state}
                      onChange={(e) =>
                        onUpdateInteractive(selectedInteractive.id, {
                          state: e.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-md border border-slate-700 bg-[#0F1419] px-2.5 py-1.5 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400">
                      Radius (sq)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={selectedInteractive.radius ?? 0}
                      onChange={(e) =>
                        onUpdateInteractive(selectedInteractive.id, {
                          radius: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="mt-1 w-full rounded-md border border-slate-700 bg-[#0F1419] px-2.5 py-1.5 font-mono-tabular text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={selectedInteractive.visibleToPlayer !== false}
                    onChange={(e) =>
                      onUpdateInteractive(selectedInteractive.id, {
                        visibleToPlayer: e.target.checked,
                      })
                    }
                    className="h-3.5 w-3.5 accent-amber-500"
                  />
                  Visible to player on map
                </label>
                <textarea
                  rows={2}
                  value={selectedInteractive.notes || ''}
                  onChange={(e) =>
                    onUpdateInteractive(selectedInteractive.id, {
                      notes: e.target.value,
                    })
                  }
                  placeholder="Interactive rules or trigger notes..."
                  className="w-full resize-none rounded-md border border-slate-800 bg-[#0F1419] px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                />
              </section>
            ) : (
              <p className="text-xs text-slate-400">
                Select a token or interactive element on the grid or roster below to edit stats, tags, and position.
              </p>
            )}

            {/* Token Roster */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200">
                  Active Roster ({board.tokens.length})
                </h3>
                <button
                  type="button"
                  onClick={() => onChangeToolMode('token')}
                  className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-amber-400 hover:text-amber-300"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Place Token
                </button>
              </div>
              <div className="divide-y divide-slate-800/80 rounded-md border border-slate-800 bg-[#0F1419]">
                {board.tokens.length === 0 ? (
                  <div className="px-3 py-5 text-center text-xs text-slate-500">
                    No tokens on board.
                  </div>
                ) : (
                  board.tokens.map((t) => {
                    const isSelected = selectedTokenId === t.id;
                    const isTurn = board.activeTurnId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          onSelectInteractive(null);
                          onSelectToken(t.id);
                        }}
                        className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors ${
                          isSelected
                            ? 'bg-amber-500/12 text-slate-100'
                            : 'hover:bg-slate-800/50 text-slate-300'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 truncate text-xs font-semibold text-slate-100">
                            <span className="truncate">{t.name}</span>
                            {isTurn && (
                              <span className="font-mono-tabular text-[11px] font-medium text-sky-400">
                                Turn
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 font-mono-tabular text-[11px] text-slate-400">
                            <span>{FACTION_LABEL[t.faction]}</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-300">{t.pos}</span>
                            {(t.z ?? 0) !== 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={
                                    (t.z ?? 0) > 0
                                      ? 'text-sky-400'
                                      : 'text-amber-400'
                                  }
                                >
                                  {formatZCompact(t.z)}
                                </span>
                              </>
                            )}
                            {t.ac !== undefined && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>AC {t.ac}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-mono-tabular text-xs">
                          <div
                            className={
                              t.hp <= 0
                                ? 'text-red-400'
                                : t.hp <= t.maxHp * 0.35
                                  ? 'text-amber-400'
                                  : 'text-emerald-400'
                            }
                          >
                            {t.hp}/{t.maxHp}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            {/* Interactive Elements List */}
            {board.interactives.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-200">
                    Interactive Elements ({board.interactives.length})
                  </h3>
                  <button
                    type="button"
                    onClick={onToggleHiddenInteractives}
                    className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-slate-400 hover:text-slate-200"
                  >
                    {showHiddenInteractives ? (
                      <>
                        <Eye className="h-3.5 w-3.5" />
                        GM View
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-3.5 w-3.5" />
                        Player View
                      </>
                    )}
                  </button>
                </div>
                <div className="divide-y divide-slate-800/80 rounded-md border border-slate-800 bg-[#0F1419]">
                  {board.interactives.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectToken(null);
                        onSelectInteractive(item.id);
                      }}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                        selectedInteractiveId === item.id
                          ? 'bg-amber-500/12 text-slate-100'
                          : 'hover:bg-slate-800/50 text-slate-300'
                      }`}
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-medium text-slate-100">
                          {item.name}
                        </span>
                        <span className="ml-2 font-mono-tabular text-[11px] text-slate-400">
                          {item.pos} · {item.state}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono-tabular text-[11px] text-slate-400">
                        {item.kind}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Recent Movement Log */}
            {board.log.length > 0 && (
              <section className="space-y-2 border-t border-slate-800 pt-5">
                <h3 className="text-xs font-semibold text-slate-200">
                  Recent Movement Log
                </h3>
                <ul className="space-y-2 text-xs text-slate-400">
                  {board.log.slice(-6).reverse().map((entry) => (
                    <li key={entry.id} className="leading-relaxed">
                      <span className="font-mono-tabular text-slate-500">
                        R{entry.round}
                      </span>{' '}
                      <span className="font-medium text-slate-200">
                        {entry.actor}:
                      </span>{' '}
                      <span>{entry.action}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}

        {/* ================= BOARD TOOLS TAB ================= */}
        {drawerMode === 'admin' && activeTab === 'tools' && (
          <div className="space-y-6">
            <section className="space-y-3">
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Active Board Tool
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'select', label: 'Select / Doors', icon: Hand },
                  { id: 'move', label: 'Move Token', icon: Move },
                  { id: 'los', label: 'LOS Ruler', icon: Ruler },
                  { id: 'wall', label: 'Draw Wall Line', icon: Square },
                  { id: 'obstacle', label: 'Place Obstacle', icon: Shield },
                  { id: 'interactive', label: 'Interactive', icon: MapPin },
                  { id: 'token', label: 'Drop Token', icon: UserPlus },
                  { id: 'erase', label: 'Erase Cell', icon: Eraser },
                ].map((tool) => {
                  const Icon = tool.icon;
                  const active = toolMode === tool.id;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => onChangeToolMode(tool.id as BoardToolMode)}
                      className={`flex items-center gap-2 whitespace-nowrap rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                          : 'border-slate-800 bg-[#0F1419] text-slate-300 hover:border-slate-600 hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{tool.label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-xs leading-relaxed text-slate-400">
                Tip: Hold <span className="font-mono-tabular text-slate-200">Shift</span> while hovering any square to preview live Line of Sight from the selected token. Drag empty space to pan.
              </p>
            </section>

            {/* Sub-options based on active tool */}
            {toolMode === 'obstacle' && (
              <section className="space-y-2 border-t border-slate-800 pt-5">
                <label className="block text-xs font-semibold text-slate-200">
                  Obstacle Type to Place
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      'door',
                      'pillar',
                      'window',
                      'cover',
                      'water',
                      'difficult',
                      'hazard',
                    ] as ObstacleKind[]
                  ).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => onChangePlaceObstacleKind(kind)}
                      className={`rounded-md border px-2.5 py-1.5 text-left text-xs capitalize transition-colors ${
                        placeObstacleKind === kind
                          ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                          : 'border-slate-800 bg-[#0F1419] text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {kind}
                    </button>
                  ))}
                </div>
              </section>
            )}

            {toolMode === 'interactive' && (
              <section className="space-y-2 border-t border-slate-800 pt-5">
                <label className="block text-xs font-semibold text-slate-200">
                  Interactive Element to Place
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      'chest',
                      'trap',
                      'lever',
                      'light',
                      'portal',
                      'clue',
                      'objective',
                    ] as InteractiveKind[]
                  ).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => onChangePlaceInteractiveKind(kind)}
                      className={`rounded-md border px-2.5 py-1.5 text-left text-xs capitalize transition-colors ${
                        placeInteractiveKind === kind
                          ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                          : 'border-slate-800 bg-[#0F1419] text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {kind}
                    </button>
                  ))}
                </div>
              </section>
            )}

            {toolMode === 'token' && (
              <section className="space-y-2 border-t border-slate-800 pt-5">
                <label className="block text-xs font-semibold text-slate-200">
                  New Token Faction
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['player', 'ally', 'enemy', 'neutral'] as TokenFaction[]).map(
                    (f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => onChangePlaceTokenFaction(f)}
                        className={`rounded-md border px-2.5 py-1.5 text-left text-xs capitalize transition-colors ${
                          placeTokenFaction === f
                            ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                            : 'border-slate-800 bg-[#0F1419] text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        {f}
                      </button>
                    )
                  )}
                </div>
              </section>
            )}

            {/* Schema Obstacles & Doors Manager */}
            <section className="space-y-2.5 border-t border-slate-800 pt-5">
              <h3 className="text-xs font-semibold text-slate-200">
                Walls, Doors & Obstacles ({board.obstacles.length})
              </h3>
              <div className="max-h-56 divide-y divide-slate-800/80 overflow-y-auto rounded-md border border-slate-800 bg-[#0F1419]">
                {board.obstacles.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-slate-500">
                    No obstacles defined in schema.
                  </div>
                ) : (
                  board.obstacles.map((obs) => (
                    <div
                      key={obs.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-200">
                          {obs.name || obs.kind}
                        </div>
                        <div className="font-mono-tabular text-[11px] text-slate-400">
                          {obs.shape === 'cells'
                            ? `${(obs.cells || []).slice(0, 3).join(', ')}${
                                (obs.cells || []).length > 3 ? '…' : ''
                              }`
                            : `${obs.from}..${obs.to}`}
                          {' · '}
                          {obs.blocksLos ? 'Blocks LOS' : 'Clear LOS'}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {obs.kind === 'door' && (
                          <button
                            type="button"
                            onClick={() => onToggleDoorState(obs.id)}
                            className="whitespace-nowrap rounded border border-slate-700 px-2 py-0.5 font-mono-tabular text-[11px] text-amber-300 hover:bg-slate-800"
                          >
                            {obs.state || 'closed'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteObstacle(obs.id)}
                          aria-label={`Remove obstacle ${obs.name || obs.id}`}
                          className="rounded p-1 text-slate-500 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Grid Dimensions & Starter Templates */}
            <section className="space-y-3 border-t border-slate-800 pt-5">
              <h3 className="text-xs font-semibold text-slate-200">
                Grid Configuration
              </h3>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-400">Cols</label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={board.grid.cols}
                    onChange={(e) =>
                      onUpdateBoardMeta({
                        grid: {
                          ...board.grid,
                          cols: Math.max(10, Math.min(100, Number(e.target.value) || 60)),
                        },
                      })
                    }
                    className="mt-1 w-full rounded-md border border-slate-700 bg-[#0F1419] px-2.5 py-1.5 font-mono-tabular text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400">Rows</label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={board.grid.rows}
                    onChange={(e) =>
                      onUpdateBoardMeta({
                        grid: {
                          ...board.grid,
                          rows: Math.max(10, Math.min(100, Number(e.target.value) || 60)),
                        },
                      })
                    }
                    className="mt-1 w-full rounded-md border border-slate-700 bg-[#0F1419] px-2.5 py-1.5 font-mono-tabular text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400">Ft / Sq</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={board.grid.cellFeet}
                    onChange={(e) =>
                      onUpdateBoardMeta({
                        grid: {
                          ...board.grid,
                          cellFeet: Math.max(1, Math.min(50, Number(e.target.value) || 5)),
                        },
                      })
                    }
                    className="mt-1 w-full rounded-md border border-slate-700 bg-[#0F1419] px-2.5 py-1.5 font-mono-tabular text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5 pt-2">
                <div className="text-[11px] font-medium text-slate-400">
                  Load 60×60 Template
                </div>
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => onRequestLoadPreset('town')}
                    className="rounded-md border border-slate-800 bg-[#0F1419] px-3 py-2 text-left text-xs text-slate-200 transition-colors hover:border-slate-600"
                  >
                    Alderford — Market Square & Tavern
                  </button>
                  <button
                    type="button"
                    onClick={() => onRequestLoadPreset('watchtower')}
                    className="rounded-md border border-slate-800 bg-[#0F1419] px-3 py-2 text-left text-xs text-slate-200 transition-colors hover:border-slate-600"
                  >
                    Sunken Watchtower (Courtyard & Crypt)
                  </button>
                  <button
                    type="button"
                    onClick={() => onRequestLoadPreset('corridor')}
                    className="rounded-md border border-slate-800 bg-[#0F1419] px-3 py-2 text-left text-xs text-slate-200 transition-colors hover:border-slate-600"
                  >
                    Vault Corridor Ambush
                  </button>
                  <button
                    type="button"
                    onClick={() => onRequestLoadPreset('blank')}
                    className="rounded-md border border-slate-800 bg-[#0F1419] px-3 py-2 text-left text-xs text-slate-200 transition-colors hover:border-slate-600"
                  >
                    Blank 60×60 Line-of-Sight Canvas
                  </button>
                  <button
                    type="button"
                    onClick={onRequestLoadPlaceholderTemplateAll}
                    className="rounded-md border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-left text-xs text-sky-200 transition-colors hover:bg-sky-500/20"
                  >
                    <div className="font-semibold">
                      All-Fields Placeholder Template (Board + Quests + GM)
                    </div>
                    <div className="mt-0.5 text-[11px] text-sky-300/80">
                      Populates every field with [PLACEHOLDER] examples to show what goes where
                    </div>
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* ================= LLM PROMPT TAB ================= */}
        {drawerMode === 'prompt' && (
          <div className="space-y-6">
            <section className="space-y-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-100">
                  Chess-Notation Movement Prompt
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Pick your character and destination square (e.g. N16), then paste into chat for your LLM GM to resolve and update Drive.
                </p>
              </div>

              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400">
                      Actor
                    </label>
                    <select
                      value={promptActor?.id || ''}
                      onChange={(e) => onSelectToken(e.target.value || null)}
                      className="mt-1 w-full rounded-md border border-slate-700 bg-[#0F1419] px-2 py-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                    >
                      {board.tokens.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.pos})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="block text-[11px] font-medium text-slate-400">
                        Move To Square
                      </label>
                      {!zAxisActive && !showPromptZInput && (promptActor?.z ?? 0) === 0 && (
                        <button
                          type="button"
                          onClick={() => setShowPromptZInput(true)}
                          className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
                        >
                          + Fly / Tunnel
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={plannedDestCoord}
                      onChange={(e) =>
                        setPlannedDestCoord(e.target.value.toUpperCase())
                      }
                      placeholder={promptActor?.pos || 'e.g. N16'}
                      className="mt-1 w-full rounded-md border border-slate-700 bg-[#0F1419] px-2.5 py-2 font-mono-tabular text-xs font-semibold text-amber-300 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Optional Z Destination — active only when flying/tunneling or requested */}
                {(zAxisActive || showPromptZInput || (promptActor?.z ?? 0) !== 0) && (
                  <div className="space-y-1.5 rounded-md border border-slate-800 bg-[#0F1419] p-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-slate-400">
                        Target Z Elevation / Depth (ft)
                      </span>
                      <span className="font-mono-tabular text-slate-500">
                        Now: {formatZFeet(promptActor?.z)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step={5}
                        min={-500}
                        max={500}
                        value={plannedDestZ}
                        onChange={(e) => setPlannedDestZ(e.target.value)}
                        placeholder={String(promptActor?.z ?? 0)}
                        className="w-20 rounded border border-slate-700 bg-[#141B23] px-2 py-1 font-mono-tabular text-xs text-sky-300 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setPlannedDestZ('20')}
                        className="flex-1 rounded border border-slate-700 px-2 py-1 font-mono-tabular text-[11px] text-sky-300 hover:bg-slate-800"
                      >
                        ▲ +20ft
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlannedDestZ('0')}
                        className="flex-1 rounded border border-slate-700 px-2 py-1 font-mono-tabular text-[11px] text-slate-300 hover:bg-slate-800"
                      >
                        Ground
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlannedDestZ('-10')}
                        className="flex-1 rounded border border-slate-700 px-2 py-1 font-mono-tabular text-[11px] text-amber-300 hover:bg-slate-800"
                      >
                        ▼ -10ft
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-medium text-slate-400">
                    Target Entity (for LOS & Range Check)
                  </label>
                  <select
                    value={promptTargetId}
                    onChange={(e) => setPromptTargetId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-700 bg-[#0F1419] px-2.5 py-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                  >
                    <option value="">No specific target</option>
                    {board.tokens
                      .filter((t) => t.id !== promptActor?.id)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({FACTION_LABEL[t.faction]}) @ {t.pos}
                          {(t.z ?? 0) !== 0 ? ` ${formatZCompact(t.z)}` : ''} — HP{' '}
                          {t.hp}/{t.maxHp}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-400">
                    Intent / Action Note
                  </label>
                  <input
                    type="text"
                    value={promptActionNote}
                    onChange={(e) => setPromptActionNote(e.target.value)}
                    placeholder="e.g. Walk into the tavern and speak with Maren"
                    className="mt-1 w-full rounded-md border border-slate-700 bg-[#0F1419] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap rounded-md border border-slate-800 bg-[#0F1419] p-3 font-mono-tabular text-[11px] leading-relaxed text-slate-200">
                {generatedMovePrompt}
              </pre>

              <button
                type="button"
                onClick={() => copyText('move', generatedMovePrompt)}
                className="flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400"
              >
                {copiedKey === 'move' ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copied Movement Prompt
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Movement Prompt
                  </>
                )}
              </button>
            </section>

            {/* Live LOS Matrix for Selected Token */}
            {selectedToken && losMatrix.length > 0 && (
              <section className="space-y-2.5 border-t border-slate-800 pt-5">
                <h3 className="text-xs font-semibold text-slate-200">
                  Line of Sight from {selectedToken.name} ({selectedToken.pos})
                </h3>
                <div className="divide-y divide-slate-800/80 rounded-md border border-slate-800 bg-[#0F1419]">
                  {losMatrix.map(({ token, los }) => (
                    <div
                      key={token.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-200">
                          {token.name}{' '}
                          <span className="font-mono-tabular text-slate-400">
                            @ {token.pos}
                          </span>
                          {(token.z ?? 0) !== 0 && (
                            <span
                              className={`ml-1 font-mono-tabular text-[11px] ${
                                (token.z ?? 0) > 0
                                  ? 'text-sky-400'
                                  : 'text-amber-400'
                              }`}
                            >
                              {formatZCompact(token.z)}
                            </span>
                          )}
                        </div>
                        <div className="font-mono-tabular text-[11px] text-slate-400">
                          {los.distanceFeet} ft ({los.distanceCells} sq)
                          {los.verticalDeltaFeet !== 0
                            ? ` · ΔZ ${formatZFeet(los.verticalDeltaFeet)}`
                            : ''}
                        </div>
                      </div>
                      <div
                        className={`shrink-0 text-right font-mono-tabular text-[11px] font-medium ${
                          !los.clear
                            ? 'text-red-400'
                            : los.inCover
                              ? 'text-amber-300'
                              : 'text-emerald-400'
                        }`}
                      >
                        {!los.clear
                          ? `Blocked @ ${los.blockedAt?.coord}`
                          : los.inCover
                            ? 'In Cover'
                            : 'Clear LOS'}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Active Context & Schema Instructions for LLM GM */}
            <section className="space-y-2.5 border-t border-slate-800 pt-5">
              <h3 className="text-xs font-semibold text-slate-200">
                LLM GM Context Helpers
              </h3>
              <p className="text-xs leading-relaxed text-slate-400">
                Paste these into your chat thread so your LLM GM has exact HP, coordinates, tags, and schema rules for editing the Drive file.
              </p>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      'context',
                      buildActiveContextSnapshot(board, selectedTokenId, driveFileName)
                    )
                  }
                  className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md border border-slate-700 bg-[#0F1419] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:text-white"
                >
                  {copiedKey === 'context' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Copied Full Tactical Context
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Active Context Snapshot
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      'guide',
                      buildLlmSchemaInstructions(
                        board,
                        driveFileName,
                        questFileName,
                        gmSecretFileName
                      )
                    )
                  }
                  className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md border border-slate-700 bg-[#0F1419] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:text-white"
                >
                  {copiedKey === 'guide' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Copied Schema Rules
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Drive JSON Schema Guide for LLM
                    </>
                  )}
                </button>
              </div>
            </section>
          </div>
        )}

        {/* ================= JSON SCHEMA TAB ================= */}
        {drawerMode === 'admin' && activeTab === 'schema' && (
          <div className="flex h-full flex-col space-y-4">
            {/* Campaign Bundle: Export All / Load All / All-Fields Placeholder Template */}
            <section className="space-y-2.5 rounded-md border border-slate-800 bg-[#0F1419] p-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-xs font-semibold text-slate-100">
                  Campaign Package (All 3 Files)
                </h3>
                <span className="font-mono-tabular text-[10px] text-slate-500">
                  Board + Quests + GM
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={onExportAll}
                  className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-slate-700 bg-[#141B23] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-amber-500/50 hover:text-amber-300"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export All
                </button>
                <button
                  type="button"
                  onClick={() => loadAllInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-slate-700 bg-[#141B23] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-amber-500/50 hover:text-amber-300"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  Load All
                </button>
                <button
                  type="button"
                  onClick={onRequestLoadPlaceholderTemplateAll}
                  className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-xs font-medium text-sky-200 transition-colors hover:bg-sky-500/20"
                >
                  <LayoutTemplate className="h-3.5 w-3.5" />
                  Load Template
                </button>
                <button
                  type="button"
                  onClick={onDownloadPlaceholderTemplate}
                  title="Download all-fields placeholder bundle (.json) without changing your active board"
                  className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-slate-700 bg-[#141B23] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-500 hover:text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  Template .json
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">
                <strong className="text-slate-300">Load All</strong> accepts an exported bundle (.json) or 1–3 separate files (.json + .md/.txt) selected together. GM Secrets stay sealed.
              </p>
              <input
                ref={loadAllInputRef}
                type="file"
                multiple
                accept=".json,.md,.txt,application/json,text/markdown,text/plain"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onLoadAllFiles(e.target.files);
                  }
                  e.target.value = '';
                }}
                className="hidden"
              />
            </section>

            {/* Backup & Undo Snapshots */}
            <section className="space-y-2 rounded-md border border-slate-800 bg-[#0F1419] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <History className="h-3.5 w-3.5 text-amber-400" />
                  <span>Backup Snapshots ({snapshots.length})</span>
                </div>
                <button
                  type="button"
                  onClick={() => onSaveSnapshot('Manual Backup')}
                  className="whitespace-nowrap rounded border border-slate-700 bg-[#141B23] px-2 py-0.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-amber-500/50 hover:text-amber-300"
                >
                  + Save Backup
                </button>
              </div>
              {snapshots.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Auto-saves before JSON applies, template loads, or Drive refreshes.
                </p>
              ) : (
                <div className="max-h-28 space-y-1 overflow-y-auto">
                  {snapshots.map((snap) => {
                    const timeStr = new Date(snap.createdAt).toLocaleTimeString(
                      [],
                      { hour: '2-digit', minute: '2-digit' }
                    );
                    return (
                      <div
                        key={snap.id}
                        className="flex items-center justify-between gap-2 rounded border border-slate-800/90 bg-[#141B23] px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-medium text-slate-200">
                            {snap.label}
                          </span>
                          <span className="ml-1.5 font-mono-tabular text-slate-500">
                            R{snap.board.round} · {timeStr}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRequestRestoreSnapshot(snap.id)}
                          className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-700 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 transition-colors hover:bg-slate-800"
                        >
                          <RotateCcw className="h-2.5 w-2.5" />
                          Restore
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Raw Battle Board JSON Editor */}
            <div className="flex flex-1 flex-col space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-slate-100">
                  Board JSON State
                </h3>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => copyText('json', jsonDraft)}
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    {copiedKey === 'json' ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadJson}
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    <Download className="h-3 w-3" />
                    Board
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    <FileUp className="h-3 w-3" />
                    Import
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,.txt,application/json,text/plain"
                    onChange={handleLocalImport}
                    className="hidden"
                  />
                </div>
              </div>

              <p className="text-xs leading-relaxed text-slate-400">
                Paste updated JSON from an LLM chat (code fences supported) or edit directly, then click Apply JSON.
              </p>

              {jsonError && (
                <div className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                  {jsonError}
                </div>
              )}
              {jsonAppliedMsg && (
                <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                  {jsonAppliedMsg}
                </div>
              )}

              <textarea
                value={jsonDraft}
                onChange={(e) => setJsonDraft(e.target.value)}
                spellCheck={false}
                aria-label="Battle board JSON document"
                className="min-h-[260px] flex-1 resize-none rounded-md border border-slate-800 bg-[#0B1015] p-3 font-mono-tabular text-[11px] leading-relaxed text-slate-200 focus:border-amber-500 focus:outline-none"
              />

              <button
                type="button"
                onClick={() => {
                  const res = onApplyRawJson(jsonDraft);
                  if (res.ok) {
                    setJsonError(null);
                    setJsonAppliedMsg('Board updated from JSON (previous state backed up).');
                    setTimeout(() => setJsonAppliedMsg(null), 2400);
                  } else {
                    setJsonError(res.error || 'Invalid JSON document.');
                  }
                }}
                className="w-full whitespace-nowrap rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400"
              >
                Validate & Apply JSON to Board
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
