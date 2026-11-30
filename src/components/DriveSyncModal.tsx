import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BookOpen,
  Download,
  ExternalLink,
  FileJson,
  FileText,
  FileUp,
  FolderOpen,
  LayoutTemplate,
  Link2,
  Lock,
  LogOut,
  Map as MapIcon,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { DriveFileSummary } from '../types/board';
import { extractDriveFileId } from '../services/googleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';

export type DriveFileSlot = 'board' | 'quests' | 'gmSecrets';

interface DriveSyncModalProps {
  open: boolean;
  initialSlot: DriveFileSlot;
  onClose: () => void;
  user: User | null;
  hasToken: boolean;
  isSigningIn: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  linkedFiles: Record<DriveFileSlot, DriveFileSummary | null>;
  driveFiles: DriveFileSummary[];
  isLoadingFiles: boolean;
  onSearchFiles: (query: string) => Promise<void>;
  onSelectFile: (slot: DriveFileSlot, fileId: string) => Promise<void>;
  onRequestCreateFile: (
    slot: DriveFileSlot,
    name: string,
    asGoogleDoc: boolean
  ) => void;
  autoRefreshSec: number;
  onChangeAutoRefreshSec: (sec: number) => void;
  driveError: string | null;
  onDisconnectFile: (slot: DriveFileSlot) => void;
  onExportAll: () => void;
  onLoadAllFiles: (files: FileList) => void;
  onRequestLoadPlaceholderTemplateAll: () => void;
  onDownloadPlaceholderTemplate: () => void;
}

const SLOT_META: Record<
  DriveFileSlot,
  {
    label: string;
    defaultFilename: string;
    description: string;
    createLabel: string;
  }
> = {
  board: {
    label: 'Battle Board',
    defaultFilename: 'battle-board-state.json',
    description: 'JSON or Google Doc storing 60×60 tokens, walls, and LOS state.',
    createLabel: 'Create New Battle Board File in Drive',
  },
  quests: {
    label: 'Quest Tracker',
    defaultFilename: 'quest-tracker.md',
    description:
      'Player-visible .md, .txt, or Google Doc for quests, clues, NPCs, and reminders.',
    createLabel: 'Create New Quest Tracker (.md / .txt) in Drive',
  },
  gmSecrets: {
    label: 'GM Secrets',
    defaultFilename: 'gm-secrets.md',
    description:
      'Spoiler-sealed .md, .txt, or Google Doc for hidden LLM GM plans and traps.',
    createLabel: 'Create New GM Secrets (.md / .txt) in Drive',
  },
};

export const DriveSyncModal: React.FC<DriveSyncModalProps> = ({
  open,
  initialSlot,
  onClose,
  user,
  hasToken,
  isSigningIn,
  onSignIn,
  onSignOut,
  linkedFiles,
  driveFiles,
  isLoadingFiles,
  onSearchFiles,
  onSelectFile,
  onRequestCreateFile,
  autoRefreshSec,
  onChangeAutoRefreshSec,
  driveError,
  onDisconnectFile,
  onExportAll,
  onLoadAllFiles,
  onRequestLoadPlaceholderTemplateAll,
  onDownloadPlaceholderTemplate,
}) => {
  const [activeSlot, setActiveSlot] = useState<DriveFileSlot>(initialSlot);
  const [searchTerm, setSearchTerm] = useState('');
  const [pasteUrl, setPasteUrl] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [newFileName, setNewFileName] = useState(
    SLOT_META[initialSlot].defaultFilename
  );
  const [newAsDoc, setNewAsDoc] = useState(false);
  const loadAllInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setActiveSlot(initialSlot);
      setNewFileName(SLOT_META[initialSlot].defaultFilename);
      setNewAsDoc(false);
      setPasteError(null);
      if (hasToken) {
        onSearchFiles('');
      }
    }
  }, [open, initialSlot, hasToken]);

  if (!open) return null;

  const currentLinked = linkedFiles[activeSlot];
  const meta = SLOT_META[activeSlot];

  const handleSwitchSlot = (slot: DriveFileSlot) => {
    setActiveSlot(slot);
    setNewAsDoc(false);
    setNewFileName(SLOT_META[slot].defaultFilename);
    setPasteError(null);
  };

  const handleOpenByUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasteError(null);
    const id = extractDriveFileId(pasteUrl);
    if (!id) {
      setPasteError('Enter a valid Google Drive or Google Docs URL or file ID.');
      return;
    }
    await onSelectFile(activeSlot, id);
    setPasteUrl('');
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFileName.trim()) return;
    onRequestCreateFile(activeSlot, newFileName.trim(), newAsDoc);
  };

  const formatDate = (iso?: string) => {
    if (!iso) return 'Unknown date';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drive-modal-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-700/80 bg-[#151D25] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2
              id="drive-modal-title"
              className="font-display text-lg font-semibold text-slate-100"
            >
              Google Drive Campaign Files
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Link your battle board JSON plus optional Quest Tracker and sealed GM Secrets (.md / .txt / Google Docs).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Google Drive panel"
            className="rounded-md p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {driveError && (
            <div className="rounded-md border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
              {driveError}
            </div>
          )}

          {!hasToken ? (
            <div className="flex flex-col items-start gap-4 rounded-md border border-slate-800 bg-[#10161D] p-6">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-100">
                  Sign in to access Google Drive
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                  Connect your Google account to link your JSON battle board, Quest Tracker, and spoiler-sealed GM Secrets files directly from Drive and refresh updates live.
                </p>
              </div>
              <GoogleSignInButton
                onClick={onSignIn}
                disabled={isSigningIn}
                label={isSigningIn ? 'Signing in...' : 'Sign in with Google'}
              />
            </div>
          ) : (
            <>
              {/* Account summary */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
                <div className="text-sm">
                  <div className="font-medium text-slate-100">
                    {user?.displayName || 'Connected Account'}
                  </div>
                  <div className="text-xs text-slate-400">{user?.email}</div>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </div>

              {/* 3-Slot Campaign File Selector */}
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'board', icon: MapIcon },
                    { id: 'quests', icon: BookOpen },
                    { id: 'gmSecrets', icon: Lock },
                  ] as Array<{ id: DriveFileSlot; icon: React.ComponentType<{ className?: string }> }>
                ).map(({ id, icon: Icon }) => {
                  const file = linkedFiles[id];
                  const selected = activeSlot === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSwitchSlot(id)}
                      className={`flex flex-col items-start rounded-md border px-3 py-2.5 text-left transition-colors ${
                        selected
                          ? id === 'gmSecrets'
                            ? 'border-rose-500/60 bg-rose-500/10'
                            : 'border-amber-500/60 bg-amber-500/10'
                          : 'border-slate-800 bg-[#10161D] hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                        <Icon
                          className={`h-3.5 w-3.5 ${
                            id === 'gmSecrets'
                              ? 'text-rose-400'
                              : id === 'quests'
                                ? 'text-sky-400'
                                : 'text-amber-400'
                          }`}
                        />
                        <span>{SLOT_META[id].label}</span>
                      </div>
                      <div className="mt-1 w-full truncate font-mono-tabular text-[11px] text-slate-400">
                        {file ? file.name : 'Not linked'}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Currently Linked File for Selected Slot */}
              {currentLinked ? (
                <div className="space-y-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-amber-300">
                        Linked {meta.label} File
                      </div>
                      <div className="mt-0.5 font-display text-base font-semibold text-slate-100">
                        {currentLinked.name}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 font-mono-tabular text-xs text-slate-400">
                        <span>ID: {currentLinked.id}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Modified {formatDate(currentLinked.modifiedTime)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {currentLinked.webViewLink && (
                        <a
                          href={currentLinked.webViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-700 bg-[#151D25] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:text-white"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Open in Drive
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onDisconnectFile(activeSlot)}
                        className="whitespace-nowrap rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
                      >
                        Unlink
                      </button>
                    </div>
                  </div>

                  {activeSlot === 'board' && (
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-3">
                      <span className="text-xs text-slate-300">
                        Auto-refresh linked Drive files
                      </span>
                      <div className="flex items-center gap-1 rounded-md bg-[#10161D] p-1">
                        {[
                          { label: 'Off', value: 0 },
                          { label: '5s', value: 5 },
                          { label: '15s', value: 15 },
                          { label: '30s', value: 30 },
                        ].map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => onChangeAutoRefreshSec(opt.value)}
                            className={`whitespace-nowrap rounded px-2.5 py-1 font-mono-tabular text-xs font-medium transition-colors ${
                              autoRefreshSec === opt.value
                                ? 'bg-amber-500 text-slate-950'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-md border border-slate-800 bg-[#10161D] px-4 py-3 text-xs text-slate-400">
                  <span className="font-semibold text-slate-200">
                    {meta.label}:
                  </span>{' '}
                  {meta.description}
                </div>
              )}

              {/* Open by Drive URL or File ID */}
              <form onSubmit={handleOpenByUrl} className="space-y-2">
                <label
                  htmlFor="drive-url-input"
                  className="block text-xs font-semibold text-slate-200"
                >
                  Link Existing File to {meta.label} by URL or File ID
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      id="drive-url-input"
                      type="text"
                      value={pasteUrl}
                      onChange={(e) => setPasteUrl(e.target.value)}
                      placeholder="https://drive.google.com/file/d/... or Google Docs link"
                      className="w-full rounded-md border border-slate-700 bg-[#10161D] py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="whitespace-nowrap rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700"
                  >
                    Link File
                  </button>
                </div>
                {pasteError && (
                  <p className="text-xs text-red-400">{pasteError}</p>
                )}
              </form>

              {/* Create a new Drive file for the selected slot */}
              <form
                onSubmit={handleCreateSubmit}
                className="space-y-3 border-t border-slate-800 pt-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="new-drive-filename"
                    className="text-xs font-semibold text-slate-200"
                  >
                    {meta.createLabel}
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={newAsDoc}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setNewAsDoc(checked);
                        const defaultExt =
                          activeSlot === 'board' ? '.json' : '.md';
                        setNewFileName((prev) =>
                          checked
                            ? prev.replace(/\.(json|md|txt)$/i, '')
                            : /\.(json|md|txt)$/i.test(prev)
                              ? prev
                              : `${prev}${defaultExt}`
                        );
                      }}
                      className="h-3.5 w-3.5 rounded border-slate-600 bg-[#10161D] accent-amber-500"
                    />
                    Save as Google Doc
                  </label>
                </div>
                <div className="flex gap-2">
                  <input
                    id="new-drive-filename"
                    type="text"
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                    placeholder={meta.defaultFilename}
                    className="flex-1 rounded-md border border-slate-700 bg-[#10161D] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400"
                  >
                    <Plus className="h-4 w-4" />
                    Create File
                  </button>
                </div>
              </form>

              {/* Browse Drive Files */}
              <div className="space-y-3 border-t border-slate-800 pt-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-200">
                    Recent JSON, Markdown (.md), Text (.txt) & Google Docs
                  </span>
                  <button
                    type="button"
                    onClick={() => onSearchFiles(searchTerm)}
                    disabled={isLoadingFiles}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-slate-300 transition-colors hover:text-amber-400 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${isLoadingFiles ? 'animate-spin' : ''}`}
                    />
                    Reload List
                  </button>
                </div>

                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          onSearchFiles(searchTerm);
                        }
                      }}
                      placeholder="Filter Drive files by name..."
                      className="w-full rounded-md border border-slate-700 bg-[#10161D] py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => onSearchFiles(searchTerm)}
                    className="whitespace-nowrap rounded-md border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800"
                  >
                    Search
                  </button>
                </div>

                <div className="max-h-52 divide-y divide-slate-800/80 overflow-y-auto rounded-md border border-slate-800 bg-[#10161D]">
                  {isLoadingFiles ? (
                    <div className="px-4 py-8 text-center text-xs text-slate-400">
                      Loading Google Drive files...
                    </div>
                  ) : driveFiles.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-xs text-slate-400">
                      <FolderOpen className="h-5 w-5 text-slate-500" />
                      <span>
                        No matching JSON, Markdown, text, or Google Doc files found.
                      </span>
                    </div>
                  ) : (
                    driveFiles.map((file) => {
                      const isDoc =
                        file.mimeType === 'application/vnd.google-apps.document';
                      const isJson =
                        file.mimeType === 'application/json' ||
                        /\.json$/i.test(file.name);
                      const isLinkedHere = currentLinked?.id === file.id;
                      return (
                        <button
                          key={file.id}
                          type="button"
                          onClick={() => onSelectFile(activeSlot, file.id)}
                          className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${
                            isLinkedHere
                              ? 'bg-amber-500/10 text-amber-200'
                              : 'hover:bg-slate-800/60 text-slate-200'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            {isJson ? (
                              <FileJson className="h-4 w-4 shrink-0 text-amber-400" />
                            ) : (
                              <FileText className="h-4 w-4 shrink-0 text-sky-400" />
                            )}
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium">
                                {file.name}
                              </div>
                              <div className="font-mono-tabular text-xs text-slate-400">
                                {isDoc
                                  ? 'Google Doc'
                                  : isJson
                                    ? 'JSON'
                                    : 'Markdown / Text'}{' '}
                                · {formatDate(file.modifiedTime)}
                              </div>
                            </div>
                          </div>
                          <span className="shrink-0 text-xs font-medium text-amber-400">
                            {isLinkedHere ? 'Linked' : `Use as ${meta.label}`}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer: Local Campaign Bundle (Export All / Load All) & All-Fields Placeholder Template */}
        <div className="shrink-0 border-t border-slate-800 bg-[#10161D] px-6 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="text-[11px] text-slate-400">
              <span className="font-semibold text-slate-200">
                All 3 Files Bundle:
              </span>{' '}
              Board JSON + Quest Tracker + Sealed GM Secrets
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={onExportAll}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-700 bg-[#151D25] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-amber-500/50 hover:text-amber-300"
              >
                <Download className="h-3.5 w-3.5" />
                Export All
              </button>
              <button
                type="button"
                onClick={() => loadAllInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-700 bg-[#151D25] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-amber-500/50 hover:text-amber-300"
              >
                <FileUp className="h-3.5 w-3.5" />
                Load All
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequestLoadPlaceholderTemplateAll();
                }}
                title="Load complete placeholder template into Board, Quest Tracker, and GM Secrets"
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-xs font-medium text-sky-200 transition-colors hover:bg-sky-500/20"
              >
                <LayoutTemplate className="h-3.5 w-3.5" />
                Load All-Fields Template
              </button>
              <button
                type="button"
                onClick={onDownloadPlaceholderTemplate}
                title="Download all-fields placeholder bundle (.json) without changing your current board"
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-700 bg-[#151D25] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-500 hover:text-white"
              >
                <Download className="h-3.5 w-3.5" />
                Template .json
              </button>
              <input
                ref={loadAllInputRef}
                type="file"
                multiple
                accept=".json,.md,.txt,application/json,text/markdown,text/plain"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onLoadAllFiles(e.target.files);
                    onClose();
                  }
                  e.target.value = '';
                }}
                className="hidden"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
