import React, { useMemo, useState } from 'react';
import { Crosshair, Plus, Shield, Swords, X } from 'lucide-react';
import { BattleBoardState, TokenEntity } from '../types/board';
import { formatZCompact } from '../utils/coordinates';

const QUICK_CONDITIONS = [
  'Concentrating',
  'Hidden',
  'Half Cover',
  'Prone',
  'Poisoned',
  'Blessed',
  'Blinded',
  'Restrained',
];

interface InitiativeSidebarProps {
  open: boolean;
  board: BattleBoardState;
  selectedTokenId: string | null;
  onClose: () => void;
  onSelectToken: (tokenId: string) => void;
  onUpdateToken: (id: string, patch: Partial<TokenEntity>) => void;
  onSetActiveTurn: (id: string) => void;
  onAdvanceRound: () => void;
}

export const InitiativeSidebar: React.FC<InitiativeSidebarProps> = ({
  open,
  board,
  selectedTokenId,
  onClose,
  onSelectToken,
  onUpdateToken,
  onSetActiveTurn,
  onAdvanceRound,
}) => {
  const [scope, setScope] = useState<'party' | 'all'>('party');
  const [editingCondTokenId, setEditingCondTokenId] = useState<string | null>(
    null
  );
  const [customCondInput, setCustomCondInput] = useState('');

  const sortedTokens = useMemo(() => {
    const filtered =
      scope === 'party'
        ? board.tokens.filter(
            (t) => t.faction === 'player' || t.faction === 'ally'
          )
        : board.tokens;

    return [...filtered].sort((a, b) => {
      const initA = a.initiative ?? -999;
      const initB = b.initiative ?? -999;
      if (initB !== initA) return initB - initA;
      return a.name.localeCompare(b.name);
    });
  }, [board.tokens, scope]);

  if (!open) return null;

  const handleToggleCondition = (token: TokenEntity, cond: string) => {
    const current = token.conditions || [];
    const exists = current.includes(cond);
    const next = exists
      ? current.filter((c) => c !== cond)
      : [...current, cond];
    onUpdateToken(token.id, { conditions: next });
  };

  const handleAddCustomCondition = (
    e: React.FormEvent,
    token: TokenEntity
  ) => {
    e.preventDefault();
    const cleaned = customCondInput.trim();
    if (!cleaned) return;
    const current = token.conditions || [];
    if (!current.includes(cleaned)) {
      onUpdateToken(token.id, { conditions: [...current, cleaned] });
    }
    setCustomCondInput('');
  };

  return (
    <aside
      aria-label="Initiative and party tracker"
      className="absolute inset-y-0 left-0 z-30 flex w-full max-w-[336px] flex-col border-r border-slate-700/80 bg-[#141B23]/98 shadow-2xl backdrop-blur-sm"
    >
      {/* Header */}
      <div className="shrink-0 border-b border-slate-800 px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Initiative & Party
            </h2>
            <div className="mt-0.5 flex items-center gap-2 font-mono-tabular text-[11px] text-slate-400">
              <span>Round {board.round}</span>
              <span aria-hidden="true">·</span>
              <span>Select unit for ranges & vision</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close initiative sidebar"
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Party vs All segmented filter + Next Round */}
        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="grid flex-1 grid-cols-2 gap-1 rounded-md bg-[#0F1419] p-1">
            <button
              type="button"
              onClick={() => setScope('party')}
              className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                scope === 'party'
                  ? 'bg-slate-800 text-amber-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Players & Allies
            </button>
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                scope === 'all'
                  ? 'bg-slate-800 text-amber-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Full Order
            </button>
          </div>
          <button
            type="button"
            onClick={onAdvanceRound}
            className="whitespace-nowrap rounded-md border border-slate-700 bg-[#0F1419] px-2.5 py-1.5 font-mono-tabular text-xs font-medium text-slate-200 transition-colors hover:border-amber-500/50 hover:text-amber-300"
          >
            + Round
          </button>
        </div>
      </div>

      {/* Initiative List */}
      <div className="flex-1 divide-y divide-slate-800/90 overflow-y-auto">
        {sortedTokens.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-400">
            No player or ally tokens on this map.
          </div>
        ) : (
          sortedTokens.map((token) => {
            const isSelected = selectedTokenId === token.id;
            const isTurn = board.activeTurnId === token.id;
            const hpPct = Math.max(
              0,
              Math.min(100, (token.hp / Math.max(1, token.maxHp)) * 100)
            );
            const isEditingCond = editingCondTokenId === token.id;
            const factionText =
              token.faction === 'player'
                ? 'Player'
                : token.faction === 'ally'
                  ? 'Ally'
                  : token.faction === 'enemy'
                    ? 'Enemy'
                    : 'NPC';

            return (
              <div
                key={token.id}
                className={`px-4 py-3.5 transition-colors ${
                  isSelected
                    ? 'bg-amber-500/10'
                    : isTurn
                      ? 'bg-sky-500/6'
                      : 'hover:bg-slate-800/35'
                }`}
              >
                {/* Top row: Init number + Name + Coordinate */}
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectToken(token.id)}
                    className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                  >
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 flex-col items-center justify-center rounded border font-mono-tabular ${
                        isTurn
                          ? 'border-sky-400/70 bg-sky-500/15 text-sky-200'
                          : isSelected
                            ? 'border-amber-500/70 bg-amber-500/15 text-amber-200'
                            : 'border-slate-700 bg-[#0F1419] text-slate-200'
                      }`}
                    >
                      <span className="text-xs font-bold leading-none">
                        {token.initiative ?? '—'}
                      </span>
                      <span className="text-[8px] text-slate-400">INIT</span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-display text-sm font-semibold text-slate-100">
                          {token.name}
                        </span>
                        {isTurn && (
                          <span className="shrink-0 font-mono-tabular text-[10px] font-semibold text-sky-400">
                            ACTIVE
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono-tabular text-[11px] text-slate-400">
                        <span>{factionText}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-300">{token.pos}</span>
                        {(token.z ?? 0) !== 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                (token.z ?? 0) > 0
                                  ? 'font-semibold text-sky-400'
                                  : 'font-semibold text-amber-400'
                              }
                            >
                              {formatZCompact(token.z)}
                            </span>
                          </>
                        )}
                        {token.ac !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>AC {token.ac}</span>
                          </>
                        )}
                        {token.speed !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{token.speed} ft</span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onSelectToken(token.id)}
                      title="Focus token & show Melee/Close/Far ranges"
                      aria-label={`Focus ${token.name}`}
                      className="rounded p-1 text-slate-400 transition-colors hover:bg-slate-800 hover:text-amber-300"
                    >
                      <Crosshair className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetActiveTurn(token.id)}
                      title="Set as active turn"
                      aria-label={`Set active turn to ${token.name}`}
                      className={`rounded p-1 transition-colors ${
                        isTurn
                          ? 'text-sky-400'
                          : 'text-slate-500 hover:bg-slate-800 hover:text-slate-200'
                      }`}
                    >
                      <Swords className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* HP Bar + Tabular Readout */}
                <div className="mt-2.5 space-y-1">
                  <div className="flex items-center justify-between font-mono-tabular text-[11px]">
                    <span className="text-slate-400">Hit Points</span>
                    <span
                      className={
                        token.hp <= 0
                          ? 'font-semibold text-red-400'
                          : hpPct <= 30
                            ? 'font-semibold text-amber-400'
                            : 'font-semibold text-emerald-400'
                      }
                    >
                      {token.hp} / {token.maxHp}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full transition-all duration-150 ${
                        hpPct > 50
                          ? 'bg-emerald-500'
                          : hpPct > 25
                            ? 'bg-amber-500'
                            : 'bg-red-500'
                      }`}
                      style={{ width: `${hpPct}%` }}
                    />
                  </div>
                </div>

                {/* Condition Tags Section */}
                <div className="mt-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-slate-400">
                      Conditions
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingCondTokenId(isEditingCond ? null : token.id)
                      }
                      className="inline-flex items-center gap-0.5 font-medium text-amber-400 hover:text-amber-300"
                    >
                      <Plus className="h-3 w-3" />
                      {isEditingCond ? 'Done' : 'Tag'}
                    </button>
                  </div>

                  {token.conditions && token.conditions.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono-tabular text-[11px]">
                      {token.conditions.map((cond, idx) => (
                        <span
                          key={cond}
                          className="inline-flex items-center gap-1 text-amber-300"
                        >
                          {idx > 0 && (
                            <span
                              aria-hidden="true"
                              className="mr-1 text-slate-600"
                            >
                              ·
                            </span>
                          )}
                          <span>[{cond}]</span>
                          <button
                            type="button"
                            onClick={() => handleToggleCondition(token, cond)}
                            aria-label={`Remove ${cond} from ${token.name}`}
                            className="text-slate-500 hover:text-red-400"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-500">
                      None active
                    </div>
                  )}

                  {isEditingCond && (
                    <div className="mt-2 space-y-2 rounded-md border border-slate-800 bg-[#0F1419] p-2.5">
                      <div className="flex flex-wrap gap-1">
                        {QUICK_CONDITIONS.map((cond) => {
                          const has = (token.conditions || []).includes(cond);
                          return (
                            <button
                              key={cond}
                              type="button"
                              onClick={() => handleToggleCondition(token, cond)}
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
                      <form
                        onSubmit={(e) => handleAddCustomCondition(e, token)}
                        className="flex gap-1"
                      >
                        <input
                          type="text"
                          value={customCondInput}
                          onChange={(e) => setCustomCondInput(e.target.value)}
                          placeholder="Custom condition..."
                          className="min-w-0 flex-1 rounded border border-slate-700 bg-[#141B23] px-2 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
                        >
                          Add
                        </button>
                      </form>
                    </div>
                  )}
                </div>

                {/* Tracked Resource / Active Context Text Tags */}
                {token.tags && Object.keys(token.tags).length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-slate-800/70 pt-2 font-mono-tabular text-[11px] text-slate-400">
                    {Object.entries(token.tags).map(([k, v], i) => (
                      <span key={k}>
                        {i > 0 && (
                          <span aria-hidden="true" className="mr-2 text-slate-600">
                            ·
                          </span>
                        )}
                        <span className="text-slate-500">{k}:</span>{' '}
                        <span className="text-slate-200">{String(v)}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Compact Range Legend Footer */}
      <div className="shrink-0 border-t border-slate-800 bg-[#10161D] px-4 py-2.5 text-[11px] text-slate-400">
        <div className="flex items-center gap-1.5 font-medium text-slate-300">
          <Shield className="h-3.5 w-3.5 text-amber-400" />
          <span>Range Bands ({board.grid.cellFeet} ft/sq)</span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 font-mono-tabular text-[11px]">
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
      </div>
    </aside>
  );
};
