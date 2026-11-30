import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  CloudUpload,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FolderOpen,
  Lock,
  RefreshCw,
  X,
} from 'lucide-react';
import { DriveFileSummary } from '../types/board';
import { downloadTextFile } from '../utils/campaignBundle';

export type CampaignDocSlot = 'quests' | 'gmSecrets';

export const DEFAULT_QUEST_TRACKER_MD = `# Quest Tracker & Party Notes

## Active Quests
- [ ] **Unlock the Sunken Crypt** — Locate and crank the iron winch at R10 to raise the portcullis (U15–U17).
- [ ] **Activate the Sunken Waystone** — Bring the sigil stone to Y16 inside the inner sanctum.
- [x] **Reach the Watchtower Courtyard** — Entered through the west gatehouse in heavy rain.

## Known NPCs & Rumors
- **Maren (Copper Kettle Innkeeper)** — Mentioned strange cold winds rising from the old watchtower at dusk.
- **Watch Sergeant Hale** — Promised 40 gp bounty if the eastern road is cleared.

## Party Inventory & Gold
- **Gold:** 42 gp
- **Key Items:** Iron Crypt Sigil (1), Healing Potions (2), Hooded Lantern

## Party Reminders & Clues
- Arrow slits at U11 and U21 allow ranged fire without opening the gate.
- Slick tar pool near R16–S17 will ignite on fire damage.
`;

export const DEFAULT_GM_SECRETS_MD = `# GM Secrets & Hidden Plans (SPOILER SEALED)

## Hidden Plot & Escalation Clocks
- **Crypt Awakening (2 / 4 segments)** — When the portcullis opens, Warden Husk sounds the bone horn on Round 2, alerting 2 skeletal hounds in the eastern tunnel (Z = -10 ft).
- **True Threat** — The Sunken Waystone is a ward seal, not a beacon; activating it without cleansing the sigil awakens the Ashbound Liege.

## Unrevealed Traps & DCs
- **Flagstone Spike Trap (T16)** — Passive Perception 14 to spot hairline seam; DEX DC 13 or 2d6 piercing.
- **Portcullis Winch (R10)** — Jammed with rusted iron; DC 12 Athletics or grease to turn silently, otherwise alerts Crypt Stalker.

## Enemy Tactics
- **Crypt Stalker (R20)** waits until a hero crosses column P before ambushing from cover.
- **Ashbound Archer (T13)** retreats toward the arrow slit at U11 if dropped below 8 HP.
`;

interface CampaignDocsDrawerProps {
  open: boolean;
  activeTab: CampaignDocSlot;
  onChangeTab: (tab: CampaignDocSlot) => void;
  onClose: () => void;
  // Player Quest Tracker
  questFile: DriveFileSummary | null;
  questText: string;
  questDirty: boolean;
  onChangeQuestText: (text: string) => void;
  onRefreshQuests: () => Promise<void>;
  onSaveQuestsToDrive: () => void;
  // GM Secrets (Spoiler-Sealed)
  gmSecretFile: DriveFileSummary | null;
  gmSecretText: string;
  gmSecretDirty: boolean;
  onChangeGmSecretText: (text: string) => void;
  onRefreshGmSecrets: () => Promise<void>;
  onSaveGmSecretsToDrive: () => void;
  // Shared Drive state
  hasToken: boolean;
  isSyncing: boolean;
  onOpenDriveForSlot: (slot: CampaignDocSlot) => void;
}

export const CampaignDocsDrawer: React.FC<CampaignDocsDrawerProps> = ({
  open,
  activeTab,
  onChangeTab,
  onClose,
  questFile,
  questText,
  questDirty,
  onChangeQuestText,
  onRefreshQuests,
  onSaveQuestsToDrive,
  gmSecretFile,
  gmSecretText,
  gmSecretDirty,
  onChangeGmSecretText,
  onRefreshGmSecrets,
  onSaveGmSecretsToDrive,
  hasToken,
  isSyncing,
  onOpenDriveForSlot,
}) => {
  // Always re-seal GM Secrets whenever the drawer closes or user leaves the GM tab
  const [gmPeekOpen, setGmPeekOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setGmPeekOpen(false);
      setIsEditing(false);
    }
  }, [open]);

  useEffect(() => {
    setIsEditing(false);
    if (activeTab !== 'gmSecrets') {
      setGmPeekOpen(false);
    }
  }, [activeTab]);

  if (!open) return null;

  const isSecrets = activeTab === 'gmSecrets';
  const currentFile = isSecrets ? gmSecretFile : questFile;
  const currentText = isSecrets ? gmSecretText : questText;
  const currentDirty = isSecrets ? gmSecretDirty : questDirty;
  const onUpdateText = isSecrets ? onChangeGmSecretText : onChangeQuestText;
  const onRefreshCurrent = isSecrets ? onRefreshGmSecrets : onRefreshQuests;
  const onSaveCurrent = isSecrets ? onSaveGmSecretsToDrive : onSaveQuestsToDrive;

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const formatDate = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <aside
      aria-label="Quest tracker and GM notes"
      className="absolute inset-y-0 right-0 z-30 flex w-full max-w-[410px] flex-col border-l border-slate-700/80 bg-[#141B23]/98 shadow-2xl backdrop-blur-sm"
    >
      {/* Header */}
      <div className="shrink-0 border-b border-slate-800 px-5 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-100">
              {isSecrets ? 'GM Secrets & Plans' : 'Quest Tracker & Notes'}
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {isSecrets
                ? 'Hidden LLM GM notes (.md / .txt) — sealed unless peeking'
                : 'Player-visible quests, NPCs & clues synced from Drive'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quest and notes drawer"
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 2-Tab Switcher: Quest Tracker vs Sealed GM Secrets */}
        <div className="mt-3 grid grid-cols-2 gap-1 rounded-md bg-[#0F1419] p-1">
          <button
            type="button"
            onClick={() => onChangeTab('quests')}
            className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded px-2.5 py-1.5 text-xs font-medium transition-colors ${
              !isSecrets
                ? 'bg-slate-800 text-amber-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Quest Tracker
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('gmSecrets')}
            className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded px-2.5 py-1.5 text-xs font-medium transition-colors ${
              isSecrets
                ? 'bg-slate-800 text-rose-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Lock className="h-3.5 w-3.5" />
            GM Secrets
          </button>
        </div>

        {/* Linked Drive File Bar */}
        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-md border border-slate-800 bg-[#0F1419] px-3 py-2 text-xs">
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium text-slate-200">
              {currentFile ? currentFile.name : 'Local Draft (Unlinked)'}
            </div>
            <div className="font-mono-tabular text-[11px] text-slate-500">
              {currentFile
                ? `Drive file${
                    currentFile.modifiedTime
                      ? ` · ${formatDate(currentFile.modifiedTime)}`
                      : ''
                  }`
                : 'Link or create a .md / .txt file in Drive'}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {currentFile && hasToken && (
              <button
                type="button"
                onClick={onRefreshCurrent}
                disabled={isSyncing}
                title="Refresh this file from Drive"
                aria-label="Refresh document from Drive"
                className="rounded p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-amber-300 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                />
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenDriveForSlot(activeTab)}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-amber-500/50 hover:text-amber-300"
            >
              <FolderOpen className="h-3 w-3" />
              {currentFile ? 'Switch' : 'Link Drive'}
            </button>
          </div>
        </div>
      </div>

      {/* Main Document Area */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {isSecrets && !gmPeekOpen ? (
          /* Spoiler Curtain for GM Secrets */
          <div className="flex h-full flex-col items-center justify-center px-4 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-rose-500/35 bg-rose-500/10 text-rose-300">
              <Lock className="h-5 w-5" />
            </div>
            <h3 className="mt-4 font-display text-base font-semibold text-slate-100">
              GM Secrets Are Sealed
            </h3>
            <p className="mt-2 max-w-[280px] text-xs leading-relaxed text-slate-400">
              This file holds your LLM GM&apos;s hidden plots, trap DCs, and upcoming surprises. It stays hidden during play and re-seals automatically when you leave this tab.
            </p>
            <div className="mt-5 flex flex-col gap-2 w-full max-w-[240px]">
              <button
                type="button"
                onClick={() => setGmPeekOpen(true)}
                className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md border border-rose-500/45 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/25"
              >
                <Eye className="h-3.5 w-3.5" />
                Sneak a Peek (Reveal Spoilers)
              </button>
              <button
                type="button"
                onClick={() => handleCopy('gm-sealed', gmSecretText)}
                className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md border border-slate-700 bg-[#0F1419] px-4 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-slate-500 hover:text-white"
              >
                {copiedKey === 'gm-sealed' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copied Without Viewing
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy for GM Chat (Stay Sealed)
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex h-full flex-col space-y-3">
            {/* Document Action Row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsEditing((v) => !v)}
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                    isEditing
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                      : 'border-slate-700 bg-[#0F1419] text-slate-300 hover:border-slate-500 hover:text-white'
                  }`}
                >
                  <Edit3 className="h-3 w-3" />
                  {isEditing ? 'Preview' : 'Edit'}
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy(activeTab, currentText)}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-[#0F1419] px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-slate-500 hover:text-white"
                >
                  {copiedKey === activeTab ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy MD
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const fallbackName = isSecrets
                      ? 'gm-secrets.md'
                      : 'quest-tracker.md';
                    const rawName = currentFile?.name || fallbackName;
                    const filename = /\.(md|txt)$/i.test(rawName)
                      ? rawName
                      : `${rawName}.md`;
                    downloadTextFile(
                      filename,
                      currentText,
                      'text/markdown;charset=utf-8'
                    );
                  }}
                  title="Download this Markdown file locally"
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-[#0F1419] px-2 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-slate-500 hover:text-white"
                >
                  <Download className="h-3 w-3" />
                  .md
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {isSecrets && (
                  <button
                    type="button"
                    onClick={() => {
                      setGmPeekOpen(false);
                      setIsEditing(false);
                    }}
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-200 transition-colors hover:bg-rose-500/20"
                  >
                    <EyeOff className="h-3 w-3" />
                    Re-Seal
                  </button>
                )}
                {currentFile && hasToken && (
                  <button
                    type="button"
                    onClick={onSaveCurrent}
                    className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      currentDirty
                        ? 'border-amber-500/60 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                        : 'border-slate-700 bg-[#0F1419] text-slate-300 hover:border-slate-500 hover:text-white'
                    }`}
                  >
                    <CloudUpload className="h-3 w-3" />
                    Save
                  </button>
                )}
              </div>
            </div>

            {isEditing ? (
              <textarea
                value={currentText}
                onChange={(e) => onUpdateText(e.target.value)}
                spellCheck={false}
                aria-label={
                  isSecrets ? 'GM secrets Markdown editor' : 'Quest tracker Markdown editor'
                }
                className="min-h-[360px] flex-1 resize-none rounded-md border border-slate-700 bg-[#0B1015] p-3 font-mono-tabular text-xs leading-relaxed text-slate-200 focus:border-amber-500 focus:outline-none"
              />
            ) : (
              <div className="flex-1 rounded-md border border-slate-800 bg-[#0F1419] px-4 py-3.5">
                <SafeMarkdownView content={currentText} />
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};

/**
 * Lightweight, safe React-only Markdown renderer (no raw HTML injection).
 * Supports headings, task checkboxes, bullets, blockquotes, rules, **bold**, and `inline code`.
 */
const SafeMarkdownView: React.FC<{ content: string }> = ({ content }) => {
  const lines = content.replace(/\r\n/g, '\n').split('\n');

  if (!content.trim()) {
    return (
      <p className="text-xs italic text-slate-500">
        Document is empty. Click Edit or ask your LLM GM to populate this Drive file.
      </p>
    );
  }

  return (
    <div className="space-y-2 text-xs leading-relaxed text-slate-300">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={idx} className="h-1.5" />;
        }
        if (/^---+$/.test(trimmed)) {
          return <hr key={idx} className="border-slate-800" />;
        }
        if (trimmed.startsWith('### ')) {
          return (
            <h4
              key={idx}
              className="pt-1 font-display text-xs font-semibold text-slate-100"
            >
              {renderInline(trimmed.slice(4))}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3
              key={idx}
              className="border-b border-slate-800/90 pb-1 pt-2 font-display text-sm font-semibold text-amber-300"
            >
              {renderInline(trimmed.slice(3))}
            </h3>
          );
        }
        if (trimmed.startsWith('# ')) {
          return (
            <h2
              key={idx}
              className="font-display text-base font-bold text-slate-100"
            >
              {renderInline(trimmed.slice(2))}
            </h2>
          );
        }
        if (trimmed.startsWith('> ')) {
          return (
            <blockquote
              key={idx}
              className="border-l-2 border-slate-600 pl-3 italic text-slate-400"
            >
              {renderInline(trimmed.slice(2))}
            </blockquote>
          );
        }

        // Task list item: - [ ] or - [x]
        const taskMatch = trimmed.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/);
        if (taskMatch) {
          const checked = taskMatch[1].toLowerCase() === 'x';
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span
                className={`mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border font-mono-tabular text-[10px] ${
                  checked
                    ? 'border-emerald-500/70 bg-emerald-500/20 text-emerald-300'
                    : 'border-slate-600 bg-[#141B23] text-transparent'
                }`}
                aria-hidden="true"
              >
                ✓
              </span>
              <span
                className={
                  checked ? 'text-slate-500 line-through' : 'text-slate-200'
                }
              >
                {renderInline(taskMatch[2])}
              </span>
            </div>
          );
        }

        // Standard bullet item
        const bulletMatch = trimmed.match(/^[-*]\s+(.*)$/);
        if (bulletMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span
                aria-hidden="true"
                className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-400"
              />
              <span>{renderInline(bulletMatch[1])}</span>
            </div>
          );
        }

        return <p key={idx}>{renderInline(line)}</p>;
      })}
    </div>
  );
};

function renderInline(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-slate-100">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={i}
          className="rounded bg-slate-800 px-1 py-0.5 font-mono-tabular text-[11px] text-amber-300"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}
