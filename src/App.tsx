import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { Cloud, RefreshCw } from 'lucide-react';
import {
  BattleBoardState,
  BoardToolMode,
  DriveFileSummary,
  InspectorTab,
  InteractiveElement,
  InteractiveKind,
  ObstacleElement,
  ObstacleKind,
  TokenEntity,
  TokenFaction,
  ZLayerFilter,
} from './types/board';
import {
  createStarterBoard,
  parseBattleBoardDocument,
  StarterPresetId,
} from './utils/parser';
import { expandObstacleCells, parseCoord } from './utils/coordinates';
import {
  clearCachedToken,
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './services/googleAuth';
import {
  createDriveFile,
  createDriveTextFile,
  DriveAuthExpiredError,
  getDriveFileMeta,
  listDriveFiles,
  readDriveFileContent,
  updateDriveFileContent,
  updateDriveTextFileContent,
} from './services/googleDrive';
import { BattleBoardSvg } from './components/BattleBoardSvg';
import {
  CampaignDocsDrawer,
  CampaignDocSlot,
  DEFAULT_GM_SECRETS_MD,
  DEFAULT_QUEST_TRACKER_MD,
} from './components/CampaignDocsDrawer';
import { InitiativeSidebar } from './components/InitiativeSidebar';
import { InspectorPanel } from './components/InspectorPanel';
import { DriveFileSlot, DriveSyncModal } from './components/DriveSyncModal';
import { ConfirmDialogConfig, ConfirmModal } from './components/ConfirmModal';
import {
  buildCampaignBundle,
  CampaignSnapshot,
  createPlaceholderBoardTemplate,
  createPlaceholderCampaignBundle,
  downloadTextFile,
  parseMultiFileCampaignImport,
  PLACEHOLDER_GM_SECRETS_MD,
  PLACEHOLDER_QUEST_TRACKER_MD,
  slugifyFilename,
} from './utils/campaignBundle';

const LOCAL_STORAGE_BOARD_KEY = 'gridkeeper_local_board_v1';
const LOCAL_STORAGE_FILE_KEY = 'gridkeeper_last_drive_file_v1';
const LOCAL_STORAGE_QUEST_FILE_KEY = 'gridkeeper_quest_file_v1';
const LOCAL_STORAGE_QUEST_TEXT_KEY = 'gridkeeper_quest_text_v1';
const LOCAL_STORAGE_GM_FILE_KEY = 'gridkeeper_gm_secret_file_v1';
const LOCAL_STORAGE_GM_TEXT_KEY = 'gridkeeper_gm_secret_text_v1';
const LOCAL_STORAGE_SNAPSHOTS_KEY = 'gridkeeper_snapshots_v1';
const MAX_SNAPSHOTS = 6;

type DrawerMode = 'none' | 'prompt' | 'admin' | 'docs';

function loadInitialBoard(): BattleBoardState {
  try {
    const saved = localStorage.getItem(LOCAL_STORAGE_BOARD_KEY);
    if (saved) {
      const parsed = parseBattleBoardDocument(saved);
      if (parsed.ok && parsed.state) {
        return parsed.state;
      }
    }
  } catch {
    // fallback to starter board
  }
  return createStarterBoard('watchtower');
}

function loadSavedDriveMetaByKey(storageKey: string): DriveFileSummary | null {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as DriveFileSummary;
      if (parsed && parsed.id && parsed.name) return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

function loadSavedTextByKey(storageKey: string, fallback: string): string {
  try {
    const raw = localStorage.getItem(storageKey);
    if (typeof raw === 'string') return raw;
  } catch {
    // ignore
  }
  return fallback;
}

function loadSavedSnapshots(): CampaignSnapshot[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_SNAPSHOTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.slice(0, MAX_SNAPSHOTS) as CampaignSnapshot[];
    }
  } catch {
    // ignore
  }
  return [];
}

export default function App() {
  const [board, setBoard] = useState<BattleBoardState>(loadInitialBoard);
  const [hasUnsavedDriveEdits, setHasUnsavedDriveEdits] = useState(false);
  const [snapshots, setSnapshots] = useState<CampaignSnapshot[]>(loadSavedSnapshots);

  // Player-first UI: pure full-viewport map by default; Initiative, Quests, Prompt, and Admin drawers open when called for
  const [drawerMode, setDrawerMode] = useState<DrawerMode>('none');
  const [docsTab, setDocsTab] = useState<CampaignDocSlot>('quests');
  const [initSidebarOpen, setInitSidebarOpen] = useState(false);
  const [adminTab, setAdminTab] = useState<InspectorTab>('entities');
  const [toolMode, setToolMode] = useState<BoardToolMode>('select');
  const [placeObstacleKind, setPlaceObstacleKind] =
    useState<ObstacleKind>('door');
  const [placeInteractiveKind, setPlaceInteractiveKind] =
    useState<InteractiveKind>('chest');
  const [placeTokenFaction, setPlaceTokenFaction] =
    useState<TokenFaction>('enemy');

  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [selectedInteractiveId, setSelectedInteractiveId] = useState<
    string | null
  >(null);

  // Tactical visual layers
  const [showFogOfWar, setShowFogOfWar] = useState(true);
  const [showRanges, setShowRanges] = useState(true);
  const [showFullTags, setShowFullTags] = useState(true);
  const [showTrails, setShowTrails] = useState(true);
  const [showHiddenInteractives, setShowHiddenInteractives] = useState(false);

  // Z-Axis (flying / tunneling): dormant until any entity has z != 0 or user toggles it on
  const [zAxisManual, setZAxisManual] = useState(false);
  const [zAxisCollapsed, setZAxisCollapsed] = useState(false);
  const [zLayerFilter, setZLayerFilter] = useState<ZLayerFilter>('all');

  const hasVerticalEntities = useMemo(
    () =>
      board.tokens.some((t) => (t.z ?? 0) !== 0) ||
      board.interactives.some((i) => (i.z ?? 0) !== 0),
    [board.tokens, board.interactives]
  );

  // Auto-open Z-axis controls when a flat board gains a flying/tunneling entity
  const prevHasVerticalRef = useRef(hasVerticalEntities);
  useEffect(() => {
    if (hasVerticalEntities && !prevHasVerticalRef.current) {
      setZAxisCollapsed(false);
    }
    prevHasVerticalRef.current = hasVerticalEntities;
  }, [hasVerticalEntities]);

  const zAxisActive = hasVerticalEntities ? !zAxisCollapsed : zAxisManual;

  useEffect(() => {
    if (!zAxisActive && zLayerFilter !== 'all') {
      setZLayerFilter('all');
    }
  }, [zAxisActive, zLayerFilter]);

  const [lastMoveInfo, setLastMoveInfo] = useState<{
    actorId: string;
    fromCoord: string;
    toCoord: string;
  } | null>(null);

  // Google Drive Auth & Sync State (OAuth token strictly in memory via googleAuth.ts)
  const [user, setUser] = useState<User | null>(null);
  const [hasToken, setHasToken] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [driveModalSlot, setDriveModalSlot] = useState<DriveFileSlot>('board');

  const [linkedFile, setLinkedFile] = useState<DriveFileSummary | null>(() =>
    loadSavedDriveMetaByKey(LOCAL_STORAGE_FILE_KEY)
  );
  const [questFile, setQuestFile] = useState<DriveFileSummary | null>(() =>
    loadSavedDriveMetaByKey(LOCAL_STORAGE_QUEST_FILE_KEY)
  );
  const [questText, setQuestText] = useState<string>(() =>
    loadSavedTextByKey(LOCAL_STORAGE_QUEST_TEXT_KEY, DEFAULT_QUEST_TRACKER_MD)
  );
  const [questDirty, setQuestDirty] = useState(false);

  const [gmSecretFile, setGmSecretFile] = useState<DriveFileSummary | null>(() =>
    loadSavedDriveMetaByKey(LOCAL_STORAGE_GM_FILE_KEY)
  );
  const [gmSecretText, setGmSecretText] = useState<string>(() =>
    loadSavedTextByKey(LOCAL_STORAGE_GM_TEXT_KEY, DEFAULT_GM_SECRETS_MD)
  );
  const [gmSecretDirty, setGmSecretDirty] = useState(false);

  const [driveFiles, setDriveFiles] = useState<DriveFileSummary[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [autoRefreshSec, setAutoRefreshSec] = useState<number>(0);

  // Explicit Confirmation Modal (mandatory before Drive mutations or destructive resets)
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmDialogConfig | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const lastKnownModifiedRef = useRef<string | undefined>(
    linkedFile?.modifiedTime
  );
  const lastKnownQuestModRef = useRef<string | undefined>(
    questFile?.modifiedTime
  );
  const lastKnownGmModRef = useRef<string | undefined>(
    gmSecretFile?.modifiedTime
  );

  // Reset editing tool back to passive select whenever leaving Admin drawer
  useEffect(() => {
    if (drawerMode !== 'admin') {
      setToolMode('select');
    }
  }, [drawerMode]);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_STORAGE_BOARD_KEY, JSON.stringify(board));
    } catch {
      // ignore quota errors
    }
  }, [board]);

  useEffect(() => {
    try {
      if (linkedFile) {
        localStorage.setItem(
          LOCAL_STORAGE_FILE_KEY,
          JSON.stringify(linkedFile)
        );
      } else {
        localStorage.removeItem(LOCAL_STORAGE_FILE_KEY);
      }
    } catch {
      // ignore
    }
  }, [linkedFile]);

  useEffect(() => {
    try {
      if (questFile) {
        localStorage.setItem(
          LOCAL_STORAGE_QUEST_FILE_KEY,
          JSON.stringify(questFile)
        );
      } else {
        localStorage.removeItem(LOCAL_STORAGE_QUEST_FILE_KEY);
      }
    } catch {
      // ignore
    }
  }, [questFile]);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_STORAGE_QUEST_TEXT_KEY, questText);
    } catch {
      // ignore
    }
  }, [questText]);

  useEffect(() => {
    try {
      if (gmSecretFile) {
        localStorage.setItem(
          LOCAL_STORAGE_GM_FILE_KEY,
          JSON.stringify(gmSecretFile)
        );
      } else {
        localStorage.removeItem(LOCAL_STORAGE_GM_FILE_KEY);
      }
    } catch {
      // ignore
    }
  }, [gmSecretFile]);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_STORAGE_GM_TEXT_KEY, gmSecretText);
    } catch {
      // ignore
    }
  }, [gmSecretText]);

  useEffect(() => {
    try {
      localStorage.setItem(
        LOCAL_STORAGE_SNAPSHOTS_KEY,
        JSON.stringify(snapshots.slice(0, MAX_SNAPSHOTS))
      );
    } catch {
      // ignore quota errors
    }
  }, [snapshots]);

  useEffect(() => {
    const unsubscribe = initAuth(
      (authedUser) => {
        setUser(authedUser);
        setHasToken(Boolean(getAccessToken()));
      },
      () => {
        setHasToken(false);
      }
    );
    return () => unsubscribe();
  }, []);

  const flashNotice = useCallback((msg: string) => {
    setSyncNotice(msg);
    setTimeout(() => {
      setSyncNotice((current) => (current === msg ? null : current));
    }, 3600);
  }, []);

  const pushSnapshot = useCallback(
    (label = 'Backup') => {
      const snap: CampaignSnapshot = {
        id: `snap-${Date.now().toString(36)}`,
        label,
        createdAt: new Date().toISOString(),
        board,
        questText,
        gmSecretText,
      };
      setSnapshots((prev) => [snap, ...prev].slice(0, MAX_SNAPSHOTS));
    },
    [board, questText, gmSecretText]
  );

  const handleDriveError = useCallback((err: unknown) => {
    if (err instanceof DriveAuthExpiredError) {
      clearCachedToken();
      setHasToken(false);
      setDriveError(err.message);
      setDriveModalOpen(true);
      return;
    }
    const msg =
      err instanceof Error ? err.message : 'Google Drive request failed.';
    setDriveError(msg);
  }, []);

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setDriveError(null);
    try {
      const result = await googleSignIn();
      if (result) {
        setUser(result.user);
        setHasToken(true);
        const files = await listDriveFiles(result.accessToken);
        setDriveFiles(files);
      }
    } catch (err) {
      handleDriveError(err);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    setUser(null);
    setHasToken(false);
    setDriveFiles([]);
    setAutoRefreshSec(0);
  };

  const handleSearchDriveFiles = useCallback(
    async (query: string) => {
      const token = getAccessToken();
      if (!token) {
        setHasToken(false);
        return;
      }
      setIsLoadingFiles(true);
      setDriveError(null);
      try {
        const files = await listDriveFiles(token, query);
        setDriveFiles(files);
      } catch (err) {
        handleDriveError(err);
      } finally {
        setIsLoadingFiles(false);
      }
    },
    [handleDriveError]
  );

  const loadDriveFileById = useCallback(
    async (fileId: string, silentIfUnchanged = false) => {
      const token = getAccessToken();
      if (!token) {
        setHasToken(false);
        setDriveModalOpen(true);
        return;
      }

      setIsSyncingDrive(true);
      setDriveError(null);
      try {
        if (silentIfUnchanged) {
          const meta = await getDriveFileMeta(token, fileId);
          if (
            meta.modifiedTime &&
            lastKnownModifiedRef.current &&
            meta.modifiedTime === lastKnownModifiedRef.current
          ) {
            setIsSyncingDrive(false);
            return;
          }
        }

        const { text, meta } = await readDriveFileContent(token, fileId);
        const parsed = parseBattleBoardDocument(text);
        if (!parsed.ok || !parsed.state) {
          setDriveError(
            `Loaded "${meta.name}", but could not parse board JSON: ${parsed.error}`
          );
          setLinkedFile(meta);
          return;
        }

        if (
          !lastKnownModifiedRef.current ||
          meta.modifiedTime !== lastKnownModifiedRef.current
        ) {
          pushSnapshot('Before Drive Sync');
        }
        setBoard(parsed.state);
        setLinkedFile(meta);
        lastKnownModifiedRef.current = meta.modifiedTime;
        setHasUnsavedDriveEdits(false);
        setDriveModalOpen(false);
        if (
          selectedTokenId &&
          !parsed.state.tokens.some((t) => t.id === selectedTokenId)
        ) {
          setSelectedTokenId(null);
        }
        flashNotice(`Synced "${meta.name}" · Round ${parsed.state.round}`);
      } catch (err) {
        handleDriveError(err);
      } finally {
        setIsSyncingDrive(false);
      }
    },
    [flashNotice, handleDriveError, pushSnapshot, selectedTokenId]
  );

  const loadCompanionDocById = useCallback(
    async (
      slot: CampaignDocSlot,
      fileId: string,
      silentIfUnchanged = false,
      closeModalAfter = false
    ) => {
      const token = getAccessToken();
      if (!token) {
        setHasToken(false);
        setDriveModalSlot(slot);
        setDriveModalOpen(true);
        return;
      }

      setIsSyncingDrive(true);
      setDriveError(null);
      try {
        const modRef =
          slot === 'quests' ? lastKnownQuestModRef : lastKnownGmModRef;
        if (silentIfUnchanged) {
          const meta = await getDriveFileMeta(token, fileId);
          if (
            meta.modifiedTime &&
            modRef.current &&
            meta.modifiedTime === modRef.current
          ) {
            setIsSyncingDrive(false);
            return;
          }
        }

        const { text, meta } = await readDriveFileContent(token, fileId);
        if (slot === 'quests') {
          setQuestFile(meta);
          setQuestText(text);
          setQuestDirty(false);
          lastKnownQuestModRef.current = meta.modifiedTime;
          flashNotice(`Synced Quest Tracker "${meta.name}"`);
        } else {
          setGmSecretFile(meta);
          setGmSecretText(text);
          setGmSecretDirty(false);
          lastKnownGmModRef.current = meta.modifiedTime;
          flashNotice(`Synced GM Secrets "${meta.name}" (sealed)`);
        }
        if (closeModalAfter) {
          setDriveModalOpen(false);
        }
      } catch (err) {
        handleDriveError(err);
      } finally {
        setIsSyncingDrive(false);
      }
    },
    [flashNotice, handleDriveError]
  );

  const refreshAllLinkedDriveFiles = useCallback(
    async (silentIfUnchanged = false) => {
      const tasks: Promise<void>[] = [];
      if (linkedFile && (!silentIfUnchanged || !hasUnsavedDriveEdits)) {
        tasks.push(loadDriveFileById(linkedFile.id, silentIfUnchanged));
      }
      if (questFile && (!silentIfUnchanged || !questDirty)) {
        tasks.push(
          loadCompanionDocById('quests', questFile.id, silentIfUnchanged)
        );
      }
      if (gmSecretFile && (!silentIfUnchanged || !gmSecretDirty)) {
        tasks.push(
          loadCompanionDocById('gmSecrets', gmSecretFile.id, silentIfUnchanged)
        );
      }
      await Promise.all(tasks);
    },
    [
      linkedFile,
      hasUnsavedDriveEdits,
      loadDriveFileById,
      questFile,
      questDirty,
      gmSecretFile,
      gmSecretDirty,
      loadCompanionDocById,
    ]
  );

  // Auto-refresh polling when enabled and any Drive file is linked
  useEffect(() => {
    if (
      !autoRefreshSec ||
      !hasToken ||
      (!linkedFile && !questFile && !gmSecretFile)
    ) {
      return;
    }
    const interval = window.setInterval(() => {
      refreshAllLinkedDriveFiles(true);
    }, autoRefreshSec * 1000);
    return () => window.clearInterval(interval);
  }, [
    autoRefreshSec,
    hasToken,
    linkedFile,
    questFile,
    gmSecretFile,
    refreshAllLinkedDriveFiles,
  ]);

  // Keyboard shortcut: 'R' to refresh all linked Drive files
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (
        (e.key === 'r' || e.key === 'R') &&
        !e.metaKey &&
        !e.ctrlKey &&
        hasToken &&
        (linkedFile || questFile || gmSecretFile)
      ) {
        e.preventDefault();
        refreshAllLinkedDriveFiles(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    hasToken,
    linkedFile,
    questFile,
    gmSecretFile,
    refreshAllLinkedDriveFiles,
  ]);

  const handleRequestCreateDriveFile = (
    slot: DriveFileSlot,
    name: string,
    asGoogleDoc: boolean
  ) => {
    const token = getAccessToken();
    if (!token) {
      setHasToken(false);
      return;
    }

    if (slot === 'board') {
      setConfirmConfig({
        title: 'Create New Battle Board File in Google Drive?',
        description: `This will create a new ${
          asGoogleDoc ? 'Google Doc' : 'JSON file'
        } in your Google Drive containing the current ${board.grid.cols}×${
          board.grid.rows
        } battle board state.`,
        details: [
          `File name: ${name}`,
          `Format: ${asGoogleDoc ? 'Google Doc (plain text JSON)' : 'application/json'}`,
          `Contents: ${board.tokens.length} tokens · ${board.obstacles.length} obstacles · ${board.interactives.length} interactives`,
        ],
        confirmLabel: 'Create in Drive',
        onConfirm: async () => {
          setConfirmBusy(true);
          try {
            const created = await createDriveFile(
              token,
              name,
              board,
              asGoogleDoc
            );
            setLinkedFile(created);
            lastKnownModifiedRef.current = created.modifiedTime;
            setHasUnsavedDriveEdits(false);
            setConfirmConfig(null);
            setDriveModalOpen(false);
            flashNotice(`Created "${created.name}" in Google Drive`);
          } catch (err) {
            setConfirmConfig(null);
            handleDriveError(err);
          } finally {
            setConfirmBusy(false);
          }
        },
      });
      return;
    }

    const isQuests = slot === 'quests';
    const content = isQuests ? questText : gmSecretText;
    const slotLabel = isQuests ? 'Player Quest Tracker' : 'GM Secrets & Plans';

    setConfirmConfig({
      title: `Create New ${slotLabel} File in Google Drive?`,
      description: `This will create a new ${
        asGoogleDoc ? 'Google Doc' : 'Markdown / text file'
      } in your Google Drive initialized with your current ${slotLabel.toLowerCase()} template.`,
      details: [
        `File name: ${name}`,
        `Slot: ${slotLabel}`,
        `Format: ${asGoogleDoc ? 'Google Doc' : 'Markdown / Plain Text'}`,
      ],
      confirmLabel: 'Create in Drive',
      onConfirm: async () => {
        setConfirmBusy(true);
        try {
          const created = await createDriveTextFile(
            token,
            name,
            content,
            asGoogleDoc
          );
          if (isQuests) {
            setQuestFile(created);
            lastKnownQuestModRef.current = created.modifiedTime;
            setQuestDirty(false);
          } else {
            setGmSecretFile(created);
            lastKnownGmModRef.current = created.modifiedTime;
            setGmSecretDirty(false);
          }
          setConfirmConfig(null);
          setDriveModalOpen(false);
          flashNotice(`Created "${created.name}" in Google Drive`);
        } catch (err) {
          setConfirmConfig(null);
          handleDriveError(err);
        } finally {
          setConfirmBusy(false);
        }
      },
    });
  };

  const handleRequestSaveCompanionDoc = (slot: CampaignDocSlot) => {
    const file = slot === 'quests' ? questFile : gmSecretFile;
    const content = slot === 'quests' ? questText : gmSecretText;
    const label = slot === 'quests' ? 'Quest Tracker' : 'GM Secrets';

    if (!file) {
      setDriveModalSlot(slot);
      setDriveModalOpen(true);
      return;
    }
    const token = getAccessToken();
    if (!token) {
      setHasToken(false);
      setDriveModalSlot(slot);
      setDriveModalOpen(true);
      return;
    }

    setConfirmConfig({
      title: `Save Changes to "${file.name}"?`,
      description: `This will overwrite the linked ${label} file in Google Drive with your current Markdown edits.`,
      details: [
        `Target file: ${file.name}`,
        `File ID: ${file.id}`,
        `Length: ${content.length} characters`,
      ],
      confirmLabel: 'Save to Drive',
      onConfirm: async () => {
        setConfirmBusy(true);
        try {
          const updated = await updateDriveTextFileContent(
            token,
            file.id,
            content,
            file.mimeType
          );
          if (slot === 'quests') {
            setQuestFile(updated);
            lastKnownQuestModRef.current = updated.modifiedTime;
            setQuestDirty(false);
          } else {
            setGmSecretFile(updated);
            lastKnownGmModRef.current = updated.modifiedTime;
            setGmSecretDirty(false);
          }
          setConfirmConfig(null);
          flashNotice(`Saved "${updated.name}" to Drive`);
        } catch (err) {
          setConfirmConfig(null);
          handleDriveError(err);
        } finally {
          setConfirmBusy(false);
        }
      },
    });
  };

  const handleRequestSaveToDrive = () => {
    if (!linkedFile) {
      setDriveModalSlot('board');
      setDriveModalOpen(true);
      return;
    }
    const token = getAccessToken();
    if (!token) {
      setHasToken(false);
      setDriveModalSlot('board');
      setDriveModalOpen(true);
      return;
    }
    setConfirmConfig({
      title: `Save Changes to "${linkedFile.name}"?`,
      description:
        'This will overwrite the shared Google Drive file with your current local battle board state so your LLM GM sees your updates.',
      details: [
        `Target file: ${linkedFile.name}`,
        `File ID: ${linkedFile.id}`,
        `Board state: Round ${board.round} · ${board.tokens.length} tokens · ${board.obstacles.length} obstacles · ${board.interactives.length} interactives`,
      ],
      confirmLabel: 'Save to Drive',
      onConfirm: async () => {
        setConfirmBusy(true);
        try {
          const updated = await updateDriveFileContent(
            token,
            linkedFile.id,
            { ...board, updatedBy: 'player' },
            linkedFile.mimeType
          );
          setLinkedFile(updated);
          lastKnownModifiedRef.current = updated.modifiedTime;
          setHasUnsavedDriveEdits(false);
          setConfirmConfig(null);
          flashNotice(`Saved Round ${board.round} to "${updated.name}"`);
        } catch (err) {
          setConfirmConfig(null);
          handleDriveError(err);
        } finally {
          setConfirmBusy(false);
        }
      },
    });
  };

  const mutateBoard = useCallback(
    (updater: (prev: BattleBoardState) => BattleBoardState) => {
      setBoard((prev) => ({
        ...updater(prev),
        updatedAt: new Date().toISOString(),
        updatedBy: 'player',
      }));
      if (linkedFile) {
        setHasUnsavedDriveEdits(true);
      }
    },
    [linkedFile]
  );

  const handleMoveToken = useCallback(
    (tokenId: string, destCoord: string) => {
      const target = board.tokens.find((t) => t.id === tokenId);
      if (!target || target.pos === destCoord) return;

      const fromCoord = target.pos;
      const fromPt = parseCoord(fromCoord);
      const toPt = parseCoord(destCoord);
      const sqDist =
        fromPt && toPt
          ? Math.max(Math.abs(toPt.x - fromPt.x), Math.abs(toPt.y - fromPt.y))
          : 0;
      const feet = sqDist * board.grid.cellFeet;

      mutateBoard((prev) => ({
        ...prev,
        tokens: prev.tokens.map((t) => {
          if (t.id !== tokenId) return t;
          const prevTrail = t.path && t.path.length > 0 ? t.path : [t.pos];
          const nextTrail = [...prevTrail, destCoord].slice(-6);
          return {
            ...t,
            prevPos: t.pos,
            pos: destCoord,
            path: nextTrail,
          };
        }),
        log: [
          ...prev.log.slice(-24),
          {
            id: `log-${Date.now()}`,
            round: prev.round,
            actor: target.name,
            action: `Moved ${fromCoord} -> ${destCoord} (${feet} ft)`,
            from: fromCoord,
            to: destCoord,
            timestamp: new Date().toISOString(),
          },
        ],
      }));

      setLastMoveInfo({ actorId: tokenId, fromCoord, toCoord: destCoord });
    },
    [board.grid.cellFeet, board.tokens, mutateBoard]
  );

  const handleUpdateToken = useCallback(
    (id: string, patch: Partial<TokenEntity>) => {
      mutateBoard((prev) => ({
        ...prev,
        tokens: prev.tokens.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      }));
    },
    [mutateBoard]
  );

  const handleDeleteToken = useCallback(
    (id: string) => {
      mutateBoard((prev) => ({
        ...prev,
        tokens: prev.tokens.filter((t) => t.id !== id),
        activeTurnId: prev.activeTurnId === id ? undefined : prev.activeTurnId,
      }));
      if (selectedTokenId === id) {
        setSelectedTokenId(null);
      }
    },
    [mutateBoard, selectedTokenId]
  );

  const handleAddWallLine = useCallback(
    (fromCoord: string, toCoord: string) => {
      const id = `wall-${Date.now().toString(36)}`;
      const newWall: ObstacleElement = {
        id,
        name:
          fromCoord === toCoord
            ? `Wall (${fromCoord})`
            : `Wall (${fromCoord}–${toCoord})`,
        kind: 'wall',
        shape: fromCoord === toCoord ? 'cells' : 'line',
        from: fromCoord === toCoord ? undefined : fromCoord,
        to: fromCoord === toCoord ? undefined : toCoord,
        cells: fromCoord === toCoord ? [fromCoord] : undefined,
        blocksLos: true,
        blocksMove: true,
      };
      mutateBoard((prev) => ({
        ...prev,
        obstacles: [...prev.obstacles, newWall],
      }));
    },
    [mutateBoard]
  );

  const handleToggleDoorState = useCallback(
    (obstacleId: string) => {
      mutateBoard((prev) => ({
        ...prev,
        obstacles: prev.obstacles.map((obs) => {
          if (obs.id !== obstacleId || obs.kind !== 'door') return obs;
          const nextState = obs.state === 'open' ? 'closed' : 'open';
          return {
            ...obs,
            state: nextState,
            blocksLos: nextState !== 'open',
            blocksMove: nextState !== 'open',
          };
        }),
      }));
    },
    [mutateBoard]
  );

  const handleToggleDoorOrPlaceObstacle = useCallback(
    (coord: string, existingObstacle?: ObstacleElement) => {
      if (existingObstacle && existingObstacle.kind === 'door') {
        handleToggleDoorState(existingObstacle.id);
        return;
      }

      const kind = placeObstacleKind;
      const blocksLos = kind === 'wall' || kind === 'pillar' || kind === 'door';
      const blocksMove =
        kind === 'wall' ||
        kind === 'pillar' ||
        kind === 'door' ||
        kind === 'window';

      const newObs: ObstacleElement = {
        id: `${kind}-${Date.now().toString(36)}`,
        name: `${kind.charAt(0).toUpperCase() + kind.slice(1)} (${coord})`,
        kind,
        shape: 'cells',
        cells: [coord],
        blocksLos,
        blocksMove,
        state: kind === 'door' ? 'closed' : undefined,
      };

      mutateBoard((prev) => ({
        ...prev,
        obstacles: [...prev.obstacles, newObs],
      }));
    },
    [handleToggleDoorState, mutateBoard, placeObstacleKind]
  );

  const handlePlaceInteractive = useCallback(
    (coord: string) => {
      const kind = placeInteractiveKind;
      const newItem: InteractiveElement = {
        id: `int-${Date.now().toString(36)}`,
        name: `${kind.charAt(0).toUpperCase() + kind.slice(1)} @ ${coord}`,
        kind,
        pos: coord,
        state: kind === 'trap' ? 'armed' : kind === 'light' ? 'lit' : 'closed',
        visibleToPlayer: true,
        radius: kind === 'light' ? 6 : undefined,
      };
      mutateBoard((prev) => ({
        ...prev,
        interactives: [...prev.interactives, newItem],
      }));
      setSelectedTokenId(null);
      setSelectedInteractiveId(newItem.id);
    },
    [mutateBoard, placeInteractiveKind]
  );

  const handlePlaceToken = useCallback(
    (coord: string) => {
      const count = board.tokens.length + 1;
      const prefix =
        placeTokenFaction === 'player'
          ? 'Hero'
          : placeTokenFaction === 'ally'
            ? 'Ally'
            : placeTokenFaction === 'enemy'
              ? 'Hostile'
              : 'NPC';
      const newToken: TokenEntity = {
        id: `${placeTokenFaction}-${Date.now().toString(36)}`,
        name: `${prefix} ${count}`,
        label: `${prefix[0]}${count}`.slice(0, 3).toUpperCase(),
        faction: placeTokenFaction,
        pos: coord,
        size: 1,
        hp: 24,
        maxHp: 24,
        ac: 14,
        initiative: 12,
        speed: 30,
        vision: 18,
        conditions: [],
        tags: {},
      };
      mutateBoard((prev) => ({
        ...prev,
        tokens: [...prev.tokens, newToken],
      }));
      setSelectedInteractiveId(null);
      setSelectedTokenId(newToken.id);
      setToolMode('select');
    },
    [board.tokens.length, mutateBoard, placeTokenFaction]
  );

  const handleEraseAtCell = useCallback(
    (coord: string) => {
      const targetPt = parseCoord(coord);
      if (!targetPt) return;

      mutateBoard((prev) => {
        const nextInteractives = prev.interactives.filter(
          (item) => item.pos.toUpperCase() !== coord.toUpperCase()
        );
        const nextObstacles: ObstacleElement[] = [];

        for (const obs of prev.obstacles) {
          const cells = expandObstacleCells(obs, prev.grid);
          const hasMatch = cells.some(
            (c) => c.x === targetPt.x && c.y === targetPt.y
          );
          if (!hasMatch) {
            nextObstacles.push(obs);
          } else if (
            obs.shape === 'cells' &&
            obs.cells &&
            obs.cells.length > 1
          ) {
            nextObstacles.push({
              ...obs,
              cells: obs.cells.filter(
                (c) => c.toUpperCase() !== coord.toUpperCase()
              ),
            });
          }
        }

        return {
          ...prev,
          interactives: nextInteractives,
          obstacles: nextObstacles,
        };
      });
    },
    [mutateBoard]
  );

  const handleApplyRawJson = useCallback(
    (raw: string) => {
      const res = parseBattleBoardDocument(raw);
      if (!res.ok || !res.state) {
        return { ok: false, error: res.error };
      }
      pushSnapshot('Before JSON Apply');
      setBoard(res.state);
      if (linkedFile) {
        setHasUnsavedDriveEdits(true);
      }
      if (
        selectedTokenId &&
        !res.state.tokens.some((t) => t.id === selectedTokenId)
      ) {
        setSelectedTokenId(null);
      }
      return { ok: true };
    },
    [linkedFile, pushSnapshot, selectedTokenId]
  );

  const handleRequestLoadPreset = (preset: StarterPresetId) => {
    setConfirmConfig({
      title: 'Load 60×60 Map Template?',
      description:
        'This replaces your local map layout with the selected template (a backup snapshot will be saved first). Your Google Drive files will not be modified until you explicitly save.',
      confirmLabel: 'Load Template',
      onConfirm: () => {
        pushSnapshot('Before Map Preset');
        const fresh = createStarterBoard(preset);
        setBoard(fresh);
        setSelectedTokenId(null);
        setSelectedInteractiveId(null);
        if (linkedFile) setHasUnsavedDriveEdits(true);
        setConfirmConfig(null);
        flashNotice(`Loaded "${fresh.title}"`);
      },
    });
  };

  const handleExportAll = useCallback(() => {
    const bundle = buildCampaignBundle({
      board,
      questText,
      gmSecretText,
      boardFileName: linkedFile?.name,
      questFileName: questFile?.name,
      gmSecretFileName: gmSecretFile?.name,
    });
    const slug = slugifyFilename(board.title, 'gridkeeper-campaign');
    downloadTextFile(
      `${slug}.gridkeeper.json`,
      JSON.stringify(bundle, null, 2),
      'application/json;charset=utf-8'
    );
    flashNotice('Exported All (Board + Quest Tracker + GM Secrets)');
  }, [
    board,
    questText,
    gmSecretText,
    linkedFile?.name,
    questFile?.name,
    gmSecretFile?.name,
    flashNotice,
  ]);

  const handleDownloadPlaceholderTemplate = useCallback(() => {
    const templateBundle = createPlaceholderCampaignBundle();
    downloadTextFile(
      'gridkeeper-all-fields-template.json',
      JSON.stringify(templateBundle, null, 2),
      'application/json;charset=utf-8'
    );
    flashNotice('Downloaded All-Fields Placeholder Template (.json)');
  }, [flashNotice]);

  const handleLoadAllFiles = useCallback(
    async (fileList: FileList) => {
      try {
        const loadedFiles = await Promise.all(
          Array.from(fileList).map(async (f) => ({
            name: f.name,
            text: await f.text(),
          }))
        );
        const parsed = parseMultiFileCampaignImport(loadedFiles);
        if (!parsed.ok) {
          setDriveError(parsed.error || 'Could not load selected campaign files.');
          flashNotice(parsed.error || 'Failed to load campaign files.');
          return;
        }

        pushSnapshot('Before Load All');
        if (parsed.board) {
          setBoard(parsed.board);
          setSelectedTokenId(null);
          setSelectedInteractiveId(null);
          if (linkedFile) setHasUnsavedDriveEdits(true);
        }
        if (parsed.questTracker !== undefined) {
          setQuestText(parsed.questTracker);
          if (questFile) setQuestDirty(true);
        }
        if (parsed.gmSecrets !== undefined) {
          setGmSecretText(parsed.gmSecrets);
          if (gmSecretFile) setGmSecretDirty(true);
        }
        setDriveError(null);
        flashNotice(`Loaded: ${parsed.loadedParts.join(' + ')}`);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Failed to read selected files.';
        setDriveError(msg);
        flashNotice(msg);
      }
    },
    [flashNotice, gmSecretFile, linkedFile, pushSnapshot, questFile]
  );

  const handleRequestLoadPlaceholderTemplateAll = useCallback(() => {
    setConfirmConfig({
      title: 'Load All-Fields Placeholder Template?',
      description:
        'Populates Battle Board, Quest Tracker, and GM Secrets (sealed) with [PLACEHOLDER] examples in every schema field so you can see what goes where. Your current campaign is backed up in Snapshots first.',
      details: [
        'Battle Board: All 4 factions, Z-axis flying (+20ft) & tunneling (-10ft), all 8 obstacle types, all 7 interactive types',
        'Quest Tracker: Active Quests, Party Inventory & Gold, NPCs, Clues, Session Log',
        'GM Secrets: Hidden Clocks, Trap DCs, Tactics, Hidden Loot, True Motives (stays sealed)',
      ],
      confirmLabel: 'Load Full Template',
      onConfirm: () => {
        pushSnapshot('Before Full Template');
        setBoard(createPlaceholderBoardTemplate());
        setQuestText(PLACEHOLDER_QUEST_TRACKER_MD);
        setGmSecretText(PLACEHOLDER_GM_SECRETS_MD);
        setSelectedTokenId(null);
        setSelectedInteractiveId(null);
        if (linkedFile) setHasUnsavedDriveEdits(true);
        if (questFile) setQuestDirty(true);
        if (gmSecretFile) setGmSecretDirty(true);
        setConfirmConfig(null);
        flashNotice('Loaded All-Fields Placeholder Template (Board + Quests + GM)');
      },
    });
  }, [flashNotice, gmSecretFile, linkedFile, pushSnapshot, questFile]);

  const handleRequestRestoreSnapshot = useCallback(
    (snapshotId: string) => {
      const target = snapshots.find((s) => s.id === snapshotId);
      if (!target) return;
      setConfirmConfig({
        title: `Restore "${target.label}"?`,
        description:
          'Restores the Battle Board, Quest Tracker, and GM Secrets from this local backup snapshot. Google Drive files are not modified until you explicitly save.',
        details: [
          `Board: ${target.board.title} (Round ${target.board.round})`,
          `Saved: ${new Date(target.createdAt).toLocaleString()}`,
        ],
        confirmLabel: 'Restore Snapshot',
        onConfirm: () => {
          setBoard(target.board);
          setQuestText(target.questText);
          setGmSecretText(target.gmSecretText);
          setSelectedTokenId(null);
          setSelectedInteractiveId(null);
          if (linkedFile) setHasUnsavedDriveEdits(true);
          if (questFile) setQuestDirty(true);
          if (gmSecretFile) setGmSecretDirty(true);
          setConfirmConfig(null);
          flashNotice(`Restored "${target.label}" (Round ${target.board.round})`);
        },
      });
    },
    [flashNotice, gmSecretFile, linkedFile, questFile, snapshots]
  );

  const hasAnyLinkedDriveFile = Boolean(linkedFile || questFile || gmSecretFile);

  const handlePrimaryTopAction = () => {
    if (hasAnyLinkedDriveFile && hasToken) {
      refreshAllLinkedDriveFiles(false);
    } else {
      setDriveModalSlot('board');
      setDriveModalOpen(true);
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0E141B] text-[#E8EDF2]">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-8 border-b border-slate-800 bg-[#121820] px-5">
        {/* Zone 1: Single text element wordmark */}
        <span className="font-display text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          Gridkeeper
        </span>

        {/* Zone 2: 6 concise single-line navigation links */}
        <nav
          aria-label="Workspace navigation"
          className="flex items-center gap-5 text-sm font-medium overflow-x-auto"
        >
          <button
            type="button"
            onClick={() => {
              setDrawerMode('none');
              setInitSidebarOpen(false);
            }}
            className={`whitespace-nowrap shrink-0 border-b-2 py-4 transition-colors ${
              drawerMode === 'none' && !initSidebarOpen
                ? 'border-amber-500 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-100'
            }`}
          >
            Map
          </button>
          <button
            type="button"
            onClick={() => setInitSidebarOpen((v) => !v)}
            className={`whitespace-nowrap shrink-0 border-b-2 py-4 transition-colors ${
              initSidebarOpen
                ? 'border-amber-500 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-100'
            }`}
          >
            Initiative
          </button>
          <button
            type="button"
            onClick={() =>
              setDrawerMode((m) => (m === 'docs' ? 'none' : 'docs'))
            }
            className={`whitespace-nowrap shrink-0 border-b-2 py-4 transition-colors ${
              drawerMode === 'docs'
                ? 'border-amber-500 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-100'
            }`}
          >
            Quests
          </button>
          <button
            type="button"
            onClick={() =>
              setDrawerMode((m) => (m === 'prompt' ? 'none' : 'prompt'))
            }
            className={`whitespace-nowrap shrink-0 border-b-2 py-4 transition-colors ${
              drawerMode === 'prompt'
                ? 'border-amber-500 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-100'
            }`}
          >
            Move Prompt
          </button>
          <button
            type="button"
            onClick={() => {
              setDriveModalSlot('board');
              setDriveModalOpen(true);
            }}
            className="whitespace-nowrap shrink-0 border-b-2 border-transparent py-4 text-slate-400 transition-colors hover:text-slate-100"
          >
            Drive
          </button>
          <button
            type="button"
            onClick={() =>
              setDrawerMode((m) => (m === 'admin' ? 'none' : 'admin'))
            }
            className={`whitespace-nowrap shrink-0 border-b-2 py-4 transition-colors ${
              drawerMode === 'admin'
                ? 'border-amber-500 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-100'
            }`}
          >
            Admin
          </button>
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handlePrimaryTopAction}
            disabled={isSyncingDrive}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-60"
          >
            {hasAnyLinkedDriveFile && hasToken ? (
              <>
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isSyncingDrive ? 'animate-spin' : ''}`}
                />
                {isSyncingDrive ? 'Refreshing...' : 'Refresh Drive'}
              </>
            ) : (
              <>
                <Cloud className="h-3.5 w-3.5" />
                Connect Drive
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Full-Viewport Battle Map Canvas + Optional Slide-Over Drawers */}
      <main className="relative min-h-0 flex-1 overflow-hidden">
        {/* 100% Full-Screen Visual Map */}
        <div className="h-full w-full">
          <BattleBoardSvg
            board={board}
            toolMode={toolMode}
            isAdminMode={drawerMode === 'admin'}
            selectedTokenId={selectedTokenId}
            selectedInteractiveId={selectedInteractiveId}
            showFogOfWar={showFogOfWar}
            showRanges={showRanges}
            showFullTags={showFullTags}
            showTrails={showTrails}
            showHiddenInteractives={
              drawerMode === 'admin' ? showHiddenInteractives : false
            }
            showPlayerCard={drawerMode === 'none'}
            zAxisActive={zAxisActive}
            hasVerticalEntities={hasVerticalEntities}
            zLayerFilter={zLayerFilter}
            linkedFileName={linkedFile?.name}
            autoRefreshSec={autoRefreshSec}
            syncNotice={syncNotice}
            onOpenDriveModal={() => setDriveModalOpen(true)}
            onOpenMovePromptForToken={(tokenId) => {
              setSelectedTokenId(tokenId);
              setDrawerMode('prompt');
            }}
            onToggleFogOfWar={() => setShowFogOfWar((v) => !v)}
            onToggleRanges={() => setShowRanges((v) => !v)}
            onToggleFullTags={() => setShowFullTags((v) => !v)}
            onToggleTrails={() => setShowTrails((v) => !v)}
            onToggleZAxis={() => {
              if (hasVerticalEntities) {
                setZAxisCollapsed((c) => {
                  if (!c) setZLayerFilter('all');
                  return !c;
                });
              } else {
                setZAxisManual((v) => {
                  if (v) setZLayerFilter('all');
                  return !v;
                });
              }
            }}
            onChangeZLayerFilter={setZLayerFilter}
            onSelectToken={setSelectedTokenId}
            onSelectInteractive={setSelectedInteractiveId}
            onUpdateToken={handleUpdateToken}
            onMoveToken={handleMoveToken}
            onAddWallLine={handleAddWallLine}
            onToggleDoorOrPlaceObstacle={handleToggleDoorOrPlaceObstacle}
            onPlaceInteractive={handlePlaceInteractive}
            onPlaceToken={handlePlaceToken}
            onEraseAtCell={handleEraseAtCell}
          />
        </div>

        {/* Left Collapsible Player / Ally Initiative Sidebar (opens when called for) */}
        <InitiativeSidebar
          open={initSidebarOpen}
          board={board}
          selectedTokenId={selectedTokenId}
          onClose={() => setInitSidebarOpen(false)}
          onSelectToken={(id) => {
            setSelectedInteractiveId(null);
            setSelectedTokenId(id);
          }}
          onUpdateToken={handleUpdateToken}
          onSetActiveTurn={(id) =>
            mutateBoard((prev) => ({ ...prev, activeTurnId: id }))
          }
          onAdvanceRound={() =>
            mutateBoard((prev) => ({ ...prev, round: prev.round + 1 }))
          }
        />

        {/* Right Overlay Drawer: Player Quest Tracker & Sealed GM Secrets (.md / .txt) */}
        <CampaignDocsDrawer
          open={drawerMode === 'docs'}
          activeTab={docsTab}
          onChangeTab={setDocsTab}
          onClose={() => setDrawerMode('none')}
          questFile={questFile}
          questText={questText}
          questDirty={questDirty}
          onChangeQuestText={(txt) => {
            setQuestText(txt);
            if (questFile) setQuestDirty(true);
          }}
          onRefreshQuests={async () => {
            if (questFile) {
              await loadCompanionDocById('quests', questFile.id, false);
            }
          }}
          onSaveQuestsToDrive={() => handleRequestSaveCompanionDoc('quests')}
          gmSecretFile={gmSecretFile}
          gmSecretText={gmSecretText}
          gmSecretDirty={gmSecretDirty}
          onChangeGmSecretText={(txt) => {
            setGmSecretText(txt);
            if (gmSecretFile) setGmSecretDirty(true);
          }}
          onRefreshGmSecrets={async () => {
            if (gmSecretFile) {
              await loadCompanionDocById('gmSecrets', gmSecretFile.id, false);
            }
          }}
          onSaveGmSecretsToDrive={() =>
            handleRequestSaveCompanionDoc('gmSecrets')
          }
          hasToken={hasToken}
          isSyncing={isSyncingDrive}
          onOpenDriveForSlot={(slot) => {
            setDriveModalSlot(slot);
            setDriveModalOpen(true);
          }}
        />

        {/* Right Overlay Drawer for Move Prompt or GM Admin Controls (closed by default) */}
        {(drawerMode === 'prompt' || drawerMode === 'admin') && (
          <div className="absolute inset-y-0 right-0 z-30 w-full max-w-[390px]">
            <InspectorPanel
              drawerMode={drawerMode}
              activeTab={adminTab}
              onChangeTab={setAdminTab}
              onClose={() => setDrawerMode('none')}
              board={board}
              toolMode={toolMode}
              onChangeToolMode={setToolMode}
              placeObstacleKind={placeObstacleKind}
              onChangePlaceObstacleKind={setPlaceObstacleKind}
              placeInteractiveKind={placeInteractiveKind}
              onChangePlaceInteractiveKind={setPlaceInteractiveKind}
              placeTokenFaction={placeTokenFaction}
              onChangePlaceTokenFaction={setPlaceTokenFaction}
              selectedTokenId={selectedTokenId}
              selectedInteractiveId={selectedInteractiveId}
              onSelectToken={setSelectedTokenId}
              onSelectInteractive={setSelectedInteractiveId}
              onUpdateToken={handleUpdateToken}
              onMoveToken={handleMoveToken}
              onDeleteToken={handleDeleteToken}
              onSetActiveTurn={(id) =>
                mutateBoard((prev) => ({ ...prev, activeTurnId: id }))
              }
              onUpdateBoardMeta={(patch) =>
                mutateBoard((prev) => ({ ...prev, ...patch }))
              }
              onUpdateInteractive={(id, patch) =>
                mutateBoard((prev) => ({
                  ...prev,
                  interactives: prev.interactives.map((item) =>
                    item.id === id ? { ...item, ...patch } : item
                  ),
                }))
              }
              onDeleteInteractive={(id) => {
                mutateBoard((prev) => ({
                  ...prev,
                  interactives: prev.interactives.filter(
                    (item) => item.id !== id
                  ),
                }));
                if (selectedInteractiveId === id) setSelectedInteractiveId(null);
              }}
              onToggleDoorState={handleToggleDoorState}
              onDeleteObstacle={(id) =>
                mutateBoard((prev) => ({
                  ...prev,
                  obstacles: prev.obstacles.filter((o) => o.id !== id),
                }))
              }
              onApplyRawJson={handleApplyRawJson}
              onRequestLoadPreset={handleRequestLoadPreset}
              showHiddenInteractives={showHiddenInteractives}
              onToggleHiddenInteractives={() =>
                setShowHiddenInteractives((v) => !v)
              }
              zAxisActive={zAxisActive}
              onEnableZAxis={() => {
                setZAxisCollapsed(false);
                setZAxisManual(true);
              }}
              driveFileName={linkedFile?.name}
              questFileName={questFile?.name}
              gmSecretFileName={gmSecretFile?.name}
              canSaveToDrive={Boolean(linkedFile && hasToken)}
              hasUnsavedDriveEdits={hasUnsavedDriveEdits}
              onRequestSaveToDrive={handleRequestSaveToDrive}
              lastMoveInfo={lastMoveInfo}
              snapshots={snapshots}
              onSaveSnapshot={(label) => {
                pushSnapshot(label || 'Manual Backup');
                flashNotice('Saved local backup snapshot');
              }}
              onRequestRestoreSnapshot={handleRequestRestoreSnapshot}
              onExportAll={handleExportAll}
              onLoadAllFiles={handleLoadAllFiles}
              onRequestLoadPlaceholderTemplateAll={
                handleRequestLoadPlaceholderTemplateAll
              }
              onDownloadPlaceholderTemplate={handleDownloadPlaceholderTemplate}
            />
          </div>
        )}
      </main>

      {/* Google Drive Campaign File Sync Modal (Board JSON + Quest Tracker + GM Secrets) */}
      <DriveSyncModal
        open={driveModalOpen}
        initialSlot={driveModalSlot}
        onClose={() => setDriveModalOpen(false)}
        user={user}
        hasToken={hasToken}
        isSigningIn={isSigningIn}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        linkedFiles={{
          board: linkedFile,
          quests: questFile,
          gmSecrets: gmSecretFile,
        }}
        driveFiles={driveFiles}
        isLoadingFiles={isLoadingFiles}
        onSearchFiles={handleSearchDriveFiles}
        onSelectFile={async (slot, id) => {
          if (slot === 'board') {
            await loadDriveFileById(id, false);
          } else {
            await loadCompanionDocById(slot, id, false, true);
          }
        }}
        onRequestCreateFile={handleRequestCreateDriveFile}
        autoRefreshSec={autoRefreshSec}
        onChangeAutoRefreshSec={setAutoRefreshSec}
        driveError={driveError}
        onDisconnectFile={(slot) => {
          if (slot === 'board') {
            setLinkedFile(null);
            setHasUnsavedDriveEdits(false);
          } else if (slot === 'quests') {
            setQuestFile(null);
            setQuestDirty(false);
          } else {
            setGmSecretFile(null);
            setGmSecretDirty(false);
          }
        }}
        onExportAll={handleExportAll}
        onLoadAllFiles={handleLoadAllFiles}
        onRequestLoadPlaceholderTemplateAll={
          handleRequestLoadPlaceholderTemplateAll
        }
        onDownloadPlaceholderTemplate={handleDownloadPlaceholderTemplate}
      />

      {/* Explicit Confirmation Modal for Drive Mutations & Resets */}
      <ConfirmModal
        config={confirmConfig}
        busy={confirmBusy}
        onClose={() => {
          if (!confirmBusy) setConfirmConfig(null);
        }}
      />
    </div>
  );
}
