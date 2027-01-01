import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Download,
  HelpCircle,
  ImagePlus,
  Pencil,
  PenTool,
  Plus,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Annotation, ScreenshotAnnotatorModal } from './ScreenshotAnnotatorModal';
import savedHelpOverrides from '../data/option4HelpSaved.json';
import bundledAssetHelpFallback from '../../public/assets/aistudio/option4HelpSaved_9fb25781.json';

export type HelpCategory = 'guide' | 'error';

export interface HelpScreenshot {
  id: string;
  caption: string;
  dataUrl: string;
  originalDataUrl?: string;
  annotations?: Annotation[];
}

export interface HelpStep {
  id: string;
  title: string;
  text: string;
  screenshot?: HelpScreenshot;
}

export interface HelpTopic {
  id: string;
  category: HelpCategory;
  title: string;
  instructions: string;
  screenshots: HelpScreenshot[];
  steps?: HelpStep[];
  updatedAt: string;
}

const HELP_STORAGE_KEY = 'urc_wesm_opt4_help_v2';
const LEGACY_HELP_STORAGE_KEY = 'urc_wesm_opt4_help_v1';
const HELP_PREFS_STORAGE_KEY = 'urc_wesm_opt4_help_prefs_v2';

interface HelpPrefs {
  selectedId: string;
  filterCategory: 'all' | HelpCategory;
  searchQuery: string;
  draftCategory: HelpCategory;
}

function loadHelpPrefs(): HelpPrefs {
  const fallback: HelpPrefs = {
    selectedId: '',
    filterCategory: 'all',
    searchQuery: '',
    draftCategory: 'guide',
  };
  try {
    const raw = localStorage.getItem(HELP_PREFS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<HelpPrefs>;
    return {
      selectedId: typeof parsed.selectedId === 'string' ? parsed.selectedId : '',
      filterCategory:
        parsed.filterCategory === 'guide' ||
        parsed.filterCategory === 'error' ||
        parsed.filterCategory === 'all'
          ? parsed.filterCategory
          : 'all',
      searchQuery: typeof parsed.searchQuery === 'string' ? parsed.searchQuery : '',
      draftCategory:
        parsed.draftCategory === 'guide' || parsed.draftCategory === 'error'
          ? parsed.draftCategory
          : 'guide',
    };
  } catch {
    return fallback;
  }
}

function saveHelpPrefs(prefs: HelpPrefs): void {
  try {
    localStorage.setItem(HELP_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

// Edit mode is only allowed inside Google AI Studio (Vite dev mode, non-desktop).
// Built/production apps and the Windows .exe always render as a read-only tutorial.
const CAN_EDIT_HELP =
  import.meta.env.DEV &&
  !(typeof window !== 'undefined' && Boolean(window.desktopAPI?.isDesktop));

const DEFAULT_TOPICS: HelpTopic[] = [];

function normalizeScreenshot(s: unknown): HelpScreenshot | null {
  if (!s || typeof s !== 'object') return null;
  const rec = s as Partial<HelpScreenshot>;
  if (typeof rec.dataUrl !== 'string' || !rec.dataUrl) return null;
  const shotId =
    typeof rec.id === 'string' && rec.id ? rec.id : `img_${Math.random().toString(36).slice(2, 7)}`;
  const hasAnnotations = Array.isArray(rec.annotations) && rec.annotations.length > 0;
  return {
    id: shotId,
    caption: typeof rec.caption === 'string' ? rec.caption : '',
    dataUrl: rec.dataUrl,
    ...(typeof rec.originalDataUrl === 'string' && rec.originalDataUrl
      ? { originalDataUrl: rec.originalDataUrl }
      : {}),
    ...(hasAnnotations ? { annotations: rec.annotations as Annotation[] } : {}),
  };
}

function normalizeTopicsList(parsed: unknown): HelpTopic[] | null {
  if (!Array.isArray(parsed)) return null;
  return parsed.map((item) => {
    const rec = item as Partial<HelpTopic>;
    const id =
      typeof rec?.id === 'string' && rec.id
        ? rec.id
        : `topic_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const parsedShots = Array.isArray(rec?.screenshots)
      ? rec.screenshots
          .map(normalizeScreenshot)
          .filter((x): x is HelpScreenshot => Boolean(x))
      : [];
    const parsedSteps = Array.isArray(rec?.steps)
      ? rec.steps
          .filter((st) => st && typeof st === 'object')
          .map((st) => {
            const stepRec = st as Partial<HelpStep>;
            const shot = normalizeScreenshot(stepRec.screenshot);
            return {
              id:
                typeof stepRec.id === 'string' && stepRec.id
                  ? stepRec.id
                  : `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              title: typeof stepRec.title === 'string' ? stepRec.title : '',
              text: typeof stepRec.text === 'string' ? stepRec.text : '',
              ...(shot ? { screenshot: shot } : {}),
            };
          })
      : [];
    return {
      id,
      category: rec?.category === 'error' ? 'error' : 'guide',
      title: typeof rec?.title === 'string' ? rec.title : 'Untitled Guide',
      instructions: typeof rec?.instructions === 'string' ? rec.instructions : '',
      screenshots: parsedShots,
      ...(parsedSteps.length > 0 ? { steps: parsedSteps } : {}),
      updatedAt: typeof rec?.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString().slice(0, 10),
    };
  });
}

const LEGACY_DEFAULT_TOPIC_IDS = new Set([
  'guide-how-to-use',
  'error-extension-setup',
  'error-upload-not-working',
  'error-screenshot-not-working',
]);

function loadBundledTopics(): HelpTopic[] {
  const fromSaved = normalizeTopicsList(savedHelpOverrides);
  if (fromSaved !== null && fromSaved.length > 0) return fromSaved;
  const fromAsset = normalizeTopicsList(bundledAssetHelpFallback);
  if (fromAsset !== null && fromAsset.length > 0) return fromAsset;
  return DEFAULT_TOPICS;
}

function readLocalHelpTopics(): { hasKey: boolean; topics: HelpTopic[] } {
  try {
    const raw = localStorage.getItem(HELP_STORAGE_KEY);
    if (raw !== null) {
      const fromStorage = normalizeTopicsList(JSON.parse(raw));
      if (fromStorage !== null) {
        return { hasKey: true, topics: fromStorage };
      }
    }
  } catch {
    // ignore
  }
  return { hasKey: false, topics: [] };
}

function recoverLegacyCustomTopics(): HelpTopic[] {
  try {
    const raw = localStorage.getItem(LEGACY_HELP_STORAGE_KEY);
    if (!raw) return [];
    const parsed = normalizeTopicsList(JSON.parse(raw));
    if (!parsed) return [];
    return parsed.filter((t) => !LEGACY_DEFAULT_TOPIC_IDS.has(t.id));
  } catch {
    return [];
  }
}

function loadHelpTopics(): HelpTopic[] {
  if (!CAN_EDIT_HELP) {
    return loadBundledTopics();
  }
  const local = readLocalHelpTopics();
  if (local.hasKey) {
    if (local.topics.length > 0) return local.topics;
    const bundled = loadBundledTopics();
    if (bundled.length > 0) return bundled;
    const recovered = recoverLegacyCustomTopics();
    if (recovered.length > 0) return recovered;
    return [];
  }
  const bundled = loadBundledTopics();
  if (bundled.length > 0) return bundled;
  const recovered = recoverLegacyCustomTopics();
  if (recovered.length > 0) return recovered;
  return [];
}

function writeLocalHelpTopics(topics: HelpTopic[]): { ok: boolean; error?: string } {
  try {
    localStorage.setItem(HELP_STORAGE_KEY, JSON.stringify(topics));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Storage is full. Try removing an older screenshot or using fewer images.',
    };
  }
}

async function syncHelpTopicsToProject(
  topics: HelpTopic[]
): Promise<{ ok: boolean; error?: string }> {
  try {
    const resp = await fetch('/api/dev/option4-help-guides', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topics }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) {
      return {
        ok: false,
        error:
          (data && typeof data.error === 'string' && data.error) ||
          `Server returned HTTP ${resp.status}.`,
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Could not reach the project server to save guides for .exe packaging.',
    };
  }
}

async function saveHelpTopics(
  topics: HelpTopic[]
): Promise<{ ok: boolean; synced: boolean; error?: string }> {
  if (!CAN_EDIT_HELP) {
    return { ok: false, synced: false, error: 'Editing is disabled in built releases.' };
  }
  const localRes = writeLocalHelpTopics(topics);
  if (!localRes.ok) {
    return { ok: false, synced: false, error: localRes.error };
  }
  const syncRes = await syncHelpTopicsToProject(topics);
  return {
    ok: true,
    synced: syncRes.ok,
    ...(syncRes.ok ? {} : { error: syncRes.error }),
  };
}

function compressImageToDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const maxW = 1280;
        const maxH = 900;
        let { width, height } = img;
        if (width > maxW) {
          height = Math.round((height * maxW) / width);
          width = maxW;
        }
        if (height > maxH) {
          width = Math.round((width * maxH) / height);
          height = maxH;
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        try {
          const webp = canvas.toDataURL('image/webp', 0.8);
          if (webp.startsWith('data:image/webp')) {
            resolve(webp);
            return;
          }
        } catch {
          // fallback to jpeg
        }
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

type AnnotateTarget =
  | { scope: 'general'; shotId: string }
  | { scope: 'step'; stepId: string };

interface Option4HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLog?: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
}

export const Option4HelpModal: React.FC<Option4HelpModalProps> = ({ isOpen, onClose, onLog }) => {
  const [topics, setTopics] = useState<HelpTopic[]>(() => loadHelpTopics());
  const [selectedId, setSelectedId] = useState<string>(() => {
    const prefs = loadHelpPrefs();
    const list = loadHelpTopics();
    return list.some((t) => t.id === prefs.selectedId) ? prefs.selectedId : list[0]?.id || '';
  });
  const [filterCategory, setFilterCategory] = useState<'all' | HelpCategory>(
    () => loadHelpPrefs().filterCategory
  );
  const [searchQuery, setSearchQuery] = useState<string>(() => loadHelpPrefs().searchQuery);

  const [isEditing, setIsEditing] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftCategory, setDraftCategory] = useState<HelpCategory>(
    () => loadHelpPrefs().draftCategory
  );
  const [draftInstructions, setDraftInstructions] = useState('');
  const [draftScreenshots, setDraftScreenshots] = useState<HelpScreenshot[]>([]);
  const [draftSteps, setDraftSteps] = useState<HelpStep[]>([]);
  const [focusedStepId, setFocusedStepId] = useState<string | null>(null);
  const [showOptionalNotes, setShowOptionalNotes] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');
  const [syncWarning, setSyncWarning] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [lightboxShot, setLightboxShot] = useState<HelpScreenshot | null>(null);
  const [annotateTarget, setAnnotateTarget] = useState<AnnotateTarget | null>(null);

  const generalFileInputRef = useRef<HTMLInputElement>(null);
  const stepFileInputRef = useRef<HTMLInputElement>(null);
  const importJsonInputRef = useRef<HTMLInputElement>(null);
  const pendingStepUploadIdRef = useRef<string | null>(null);

  useEffect(() => {
    saveHelpPrefs({
      selectedId,
      filterCategory,
      searchQuery,
      draftCategory,
    });
  }, [draftCategory, filterCategory, searchQuery, selectedId]);

  useEffect(() => {
    if (!isOpen) {
      setIsEditing(false);
      setConfirmDeleteId(null);
      setConfirmClearAll(false);
      setLightboxShot(null);
      setAnnotateTarget(null);
      setFocusedStepId(null);
      setFeedbackError('');
      setSyncWarning('');
      setIsSaving(false);
      return;
    }
    const loaded = loadHelpTopics();
    const prefs = loadHelpPrefs();
    setTopics(loaded);
    setFilterCategory(loaded.length > 0 ? prefs.filterCategory : 'all');
    setSearchQuery(loaded.length > 0 ? prefs.searchQuery : '');
    setDraftCategory(prefs.draftCategory);
    setSelectedId((prev) => {
      if (loaded.some((t) => t.id === prefs.selectedId)) return prefs.selectedId;
      if (loaded.some((t) => t.id === prev)) return prev;
      return loaded[0]?.id || '';
    });

    if (!CAN_EDIT_HELP) return;

    let cancelled = false;
    void (async () => {
      try {
        const resp = await fetch('/api/dev/option4-help-guides');
        const data = await resp.json().catch(() => null);
        if (cancelled || !resp.ok || !data?.ok || !Array.isArray(data.topics)) return;
        const serverTopics = normalizeTopicsList(data.topics) || [];
        if (loaded.length === 0 && serverTopics.length > 0) {
          writeLocalHelpTopics(serverTopics);
          setTopics(serverTopics);
          setSelectedId((prev) =>
            serverTopics.some((t) => t.id === prev) ? prev : serverTopics[0]?.id || ''
          );
          setSyncWarning('');
        } else if (loaded.length > 0 && serverTopics.length === 0) {
          const synced = await syncHelpTopicsToProject(loaded);
          if (!cancelled && !synced.ok) {
            setSyncWarning(
              synced.error || 'Guide is only in browser cache right now and not yet saved to the project file.'
            );
          }
        }
      } catch {
        // ignore network check failure
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const filteredTopics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return topics.filter((t) => {
      if (filterCategory !== 'all' && t.category !== filterCategory) return false;
      if (!q) return true;
      const inSteps = (t.steps || []).some(
        (st) => st.title.toLowerCase().includes(q) || st.text.toLowerCase().includes(q)
      );
      return (
        t.title.toLowerCase().includes(q) ||
        t.instructions.toLowerCase().includes(q) ||
        inSteps
      );
    });
  }, [filterCategory, searchQuery, topics]);

  const activeTopic = useMemo(
    () => topics.find((t) => t.id === selectedId) || filteredTopics[0] || null,
    [filteredTopics, selectedId, topics]
  );

  const attachGeneralImageFiles = async (files: File[]) => {
    setFeedbackError('');
    const imageFiles = files.filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      setFeedbackError('Please choose or paste an image file (PNG, JPG, or WebP).');
      return;
    }
    try {
      const added: HelpScreenshot[] = [];
      for (const file of imageFiles) {
        const dataUrl = await compressImageToDataUrl(file);
        added.push({
          id: `shot_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          caption: '',
          dataUrl,
        });
      }
      setDraftScreenshots((prev) => [...prev, ...added]);
      setShowOptionalNotes(true);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : 'Failed to attach screenshot.');
    }
  };

  const attachStepImageFile = async (stepId: string, file: File) => {
    setFeedbackError('');
    if (!file.type.startsWith('image/')) {
      setFeedbackError('Please choose or paste an image file (PNG, JPG, or WebP).');
      return;
    }
    try {
      const dataUrl = await compressImageToDataUrl(file);
      const shot: HelpScreenshot = {
        id: `shot_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        caption: '',
        dataUrl,
      };
      setDraftSteps((prev) =>
        prev.map((st) => (st.id === stepId ? { ...st, screenshot: shot } : st))
      );
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : 'Failed to attach step screenshot.');
    }
  };

  useEffect(() => {
    if (!CAN_EDIT_HELP || !isOpen || !isEditing || annotateTarget) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        if (focusedStepId && draftSteps.some((st) => st.id === focusedStepId)) {
          void attachStepImageFile(focusedStepId, imageFiles[0]);
        } else {
          void attachGeneralImageFiles(imageFiles);
        }
      }
    };
    window.addEventListener('paste', handlePaste, true);
    return () => window.removeEventListener('paste', handlePaste, true);
  }, [annotateTarget, draftSteps, focusedStepId, isEditing, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (annotateTarget) return;
      if (e.key === 'Escape') {
        if (lightboxShot) {
          setLightboxShot(null);
        } else if (CAN_EDIT_HELP && isEditing) {
          setIsEditing(false);
          setFeedbackError('');
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [annotateTarget, isEditing, isOpen, lightboxShot, onClose]);

  if (!isOpen) return null;

  const createEmptyStep = (): HelpStep => ({
    id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: '',
    text: '',
  });

  const startAddTopic = () => {
    if (!CAN_EDIT_HELP) return;
    const firstStep = createEmptyStep();
    setEditId(null);
    setDraftTitle('');
    setDraftCategory(
      filterCategory === 'guide' || filterCategory === 'error'
        ? filterCategory
        : loadHelpPrefs().draftCategory
    );
    setDraftInstructions('');
    setDraftScreenshots([]);
    setDraftSteps([firstStep]);
    setFocusedStepId(firstStep.id);
    setShowOptionalNotes(false);
    setFeedbackError('');
    setConfirmDeleteId(null);
    setConfirmClearAll(false);
    setIsEditing(true);
  };

  const startEditTopic = (topic: HelpTopic) => {
    if (!CAN_EDIT_HELP) return;
    setEditId(topic.id);
    setDraftTitle(topic.title);
    setDraftCategory(topic.category);
    setDraftInstructions(topic.instructions);
    setDraftScreenshots(topic.screenshots.map((s) => ({ ...s })));
    const copiedSteps = (topic.steps || []).map((st) => ({
      ...st,
      ...(st.screenshot ? { screenshot: { ...st.screenshot } } : {}),
    }));
    const stepsToUse = copiedSteps.length > 0 ? copiedSteps : [createEmptyStep()];
    setDraftSteps(stepsToUse);
    setFocusedStepId(stepsToUse[0]?.id || null);
    setShowOptionalNotes(Boolean(topic.instructions.trim() || topic.screenshots.length > 0));
    setFeedbackError('');
    setConfirmDeleteId(null);
    setConfirmClearAll(false);
    setIsEditing(true);
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    setDraftSteps((prev) => {
      const targetIdx = index + delta;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(targetIdx, 0, item);
      return next;
    });
  };

  const handleSaveDraft = async () => {
    if (!CAN_EDIT_HELP || isSaving) return;
    const title = draftTitle.trim();
    if (!title) {
      setFeedbackError('Please add a title before saving.');
      return;
    }
    const cleanSteps = draftSteps
      .map((st) => ({
        ...st,
        title: st.title.trim(),
        text: st.text.trim(),
      }))
      .filter((st) => st.title || st.text || st.screenshot);

    const todayStr = new Date().toISOString().slice(0, 10);
    let nextTopics: HelpTopic[];
    let targetId = editId || '';

    if (editId) {
      nextTopics = topics.map((t) =>
        t.id === editId
          ? {
              ...t,
              title,
              category: draftCategory,
              instructions: draftInstructions.trim(),
              screenshots: draftScreenshots,
              steps: cleanSteps,
              updatedAt: todayStr,
            }
          : t
      );
    } else {
      targetId = `topic_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const newTopic: HelpTopic = {
        id: targetId,
        category: draftCategory,
        title,
        instructions: draftInstructions.trim(),
        screenshots: draftScreenshots,
        steps: cleanSteps,
        updatedAt: todayStr,
      };
      nextTopics = [...topics, newTopic];
    }

    setIsSaving(true);
    setFeedbackError('');
    try {
      const res = await saveHelpTopics(nextTopics);
      if (!res.ok) {
        setFeedbackError(res.error || 'Could not save guide.');
        return;
      }

      setTopics(nextTopics);
      setSelectedId(targetId);
      setIsEditing(false);
      setSyncWarning(res.synced ? '' : res.error || 'Saved locally only — not yet synced to project file.');
      onLog?.(
        res.synced
          ? `Saved Help guide to project: ${title}`
          : `Saved Help guide locally (project sync failed): ${title}`,
        res.synced ? 'success' : 'warn'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteTopic = async (id: string) => {
    if (!CAN_EDIT_HELP || isSaving) return;
    setIsSaving(true);
    try {
      const nextTopics = topics.filter((t) => t.id !== id);
      const res = await saveHelpTopics(nextTopics);
      if (!res.ok) {
        setFeedbackError(res.error || 'Could not delete guide.');
        return;
      }
      setTopics(nextTopics);
      setConfirmDeleteId(null);
      setSyncWarning(res.synced ? '' : res.error || 'Deleted locally only — project sync failed.');
      if (selectedId === id) {
        setSelectedId(nextTopics[0]?.id || '');
      }
      if (nextTopics.length === 0) {
        setSearchQuery('');
        setFilterCategory('all');
      }
      onLog?.('Deleted Help guide.', 'info');
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearAll = async () => {
    if (!CAN_EDIT_HELP || isSaving) return;
    setIsSaving(true);
    try {
      const res = await saveHelpTopics([]);
      if (!res.ok) {
        setFeedbackError(res.error || 'Could not clear guides.');
        return;
      }
      setTopics([]);
      setSelectedId('');
      setSearchQuery('');
      setFilterCategory('all');
      setIsEditing(false);
      setConfirmClearAll(false);
      setFeedbackError('');
      setSyncWarning(res.synced ? '' : res.error || 'Cleared locally only — project sync failed.');
      onLog?.('Cleared all Help guides.', 'info');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownloadForExe = () => {
    if (!CAN_EDIT_HELP) return;
    try {
      const jsonText = `${JSON.stringify(topics, null, 2)}\n`;
      const blob = new Blob([jsonText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'option4HelpSaved.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onLog?.('Downloaded option4HelpSaved.json for .exe build.', 'success');
    } catch {
      setFeedbackError('Could not download Help guide file.');
    }
  };

  const handleImportJsonFile = async (file: File) => {
    if (!CAN_EDIT_HELP || isSaving) return;
    setFeedbackError('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const imported = normalizeTopicsList(parsed);
      if (!imported) {
        setFeedbackError('Invalid Help guide file. Please select option4HelpSaved.json.');
        return;
      }
      setIsSaving(true);
      const res = await saveHelpTopics(imported);
      if (!res.ok) {
        setFeedbackError(res.error || 'Could not import Help guides.');
        return;
      }
      setTopics(imported);
      setSelectedId(imported[0]?.id || '');
      setIsEditing(false);
      setSyncWarning(res.synced ? '' : res.error || 'Imported locally only — project sync failed.');
      onLog?.(`Imported ${imported.length} Help guide(s).`, 'success');
    } catch {
      setFeedbackError('Could not read the selected JSON file.');
    } finally {
      setIsSaving(false);
    }
  };

  const activeAnnotateShot: HelpScreenshot | null = (() => {
    if (!annotateTarget) return null;
    if (annotateTarget.scope === 'general') {
      return draftScreenshots.find((s) => s.id === annotateTarget.shotId) || null;
    }
    return draftSteps.find((st) => st.id === annotateTarget.stepId)?.screenshot || null;
  })();

  const applyAnnotatedScreenshot = (annotatedDataUrl: string, annotations: Annotation[]) => {
    if (!annotateTarget) return;
    const updateShot = (s: HelpScreenshot): HelpScreenshot => {
      const baseOriginal = s.originalDataUrl || s.dataUrl;
      if (annotations.length === 0) {
        return {
          id: s.id,
          caption: s.caption,
          dataUrl: baseOriginal,
        };
      }
      return {
        id: s.id,
        caption: s.caption,
        dataUrl: annotatedDataUrl,
        originalDataUrl: baseOriginal,
        annotations,
      };
    };

    if (annotateTarget.scope === 'general') {
      setDraftScreenshots((prev) =>
        prev.map((s) => (s.id === annotateTarget.shotId ? updateShot(s) : s))
      );
    } else {
      setDraftSteps((prev) =>
        prev.map((st) =>
          st.id === annotateTarget.stepId && st.screenshot
            ? { ...st, screenshot: updateShot(st.screenshot) }
            : st
        )
      );
    }
    setAnnotateTarget(null);
  };

  const activeSteps = activeTopic?.steps || [];
  const hasTopics = topics.length > 0;

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in">
      <div
        className="flex h-[82vh] w-[900px] max-w-[96vw] flex-col overflow-hidden rounded-3xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--theme-card)',
          borderColor: 'var(--theme-border)',
          color: 'var(--theme-text)',
        }}
      >
        {/* Simple Header */}
        <div
          className="flex shrink-0 items-center justify-between gap-4 border-b px-5 py-4"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <div className="flex items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-white"
              style={{ backgroundColor: 'var(--theme-acc1)' }}
            >
              <HelpCircle className="h-5 w-5" />
            </span>
            <div>
              <h3 className="font-display text-base font-extrabold leading-tight">Help Guide</h3>
              <p className="text-xs" style={{ color: 'var(--theme-sub)' }}>
                {CAN_EDIT_HELP
                  ? 'Add simple step-by-step guides and screenshots for beginners.'
                  : 'Easy step-by-step instructions and fixes.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border p-2 transition-colors hover:bg-white/10 cursor-pointer"
            style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
            aria-label="Close help"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row overflow-hidden">
          {/* Left Sidebar — simple and calm */}
          {(hasTopics || CAN_EDIT_HELP) && (
            <div
              className="flex w-full md:w-64 shrink-0 flex-col border-b md:border-b-0 md:border-r max-h-[32vh] md:max-h-none"
              style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
            >
              <div className="space-y-2.5 p-3">
                {CAN_EDIT_HELP && (
                  <button
                    type="button"
                    onClick={startAddTopic}
                    className="btn-3d flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold text-white cursor-pointer"
                    style={{ backgroundColor: 'var(--theme-acc2)' }}
                  >
                    <Plus className="h-4 w-4" />
                    Add Guide
                  </button>
                )}

                {hasTopics && (
                  <>
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 opacity-60"
                        style={{ color: 'var(--theme-sub)' }}
                      />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search..."
                        className="w-full rounded-xl border py-2 pr-3 pl-9 text-xs outline-none"
                        style={{
                          backgroundColor: 'var(--theme-input)',
                          borderColor: 'var(--theme-border)',
                          color: 'var(--theme-text)',
                        }}
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'guide', label: 'Guides' },
                          { id: 'error', label: 'Fixes' },
                        ] as const
                      ).map((tab) => {
                        const active = filterCategory === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setFilterCategory(tab.id)}
                            className="rounded-lg border px-2 py-1.5 text-xs font-bold transition-colors cursor-pointer"
                            style={{
                              backgroundColor: active ? 'var(--theme-acc1)' : 'var(--theme-input)',
                              borderColor: active ? 'var(--theme-acc1)' : 'var(--theme-border)',
                              color: active ? '#ffffff' : 'var(--theme-sub)',
                            }}
                          >
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              <div className="flex-1 overflow-y-auto px-2.5 pb-2.5 space-y-1">
                {!hasTopics ? (
                  <p
                    className="px-3 py-6 text-center text-xs leading-relaxed"
                    style={{ color: 'var(--theme-sub)' }}
                  >
                    Your guides will appear here.
                  </p>
                ) : filteredTopics.length === 0 ? (
                  <p
                    className="px-3 py-6 text-center text-xs"
                    style={{ color: 'var(--theme-sub)' }}
                  >
                    No matching guides.
                  </p>
                ) : (
                  filteredTopics.map((topic) => {
                    const isSelected = !(CAN_EDIT_HELP && isEditing) && activeTopic?.id === topic.id;
                    return (
                      <button
                        key={topic.id}
                        type="button"
                        onClick={() => {
                          setSelectedId(topic.id);
                          setIsEditing(false);
                          setConfirmDeleteId(null);
                          setFeedbackError('');
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors hover:bg-white/5 cursor-pointer"
                        style={{
                          backgroundColor: isSelected ? 'var(--theme-input)' : 'transparent',
                          borderColor: isSelected ? 'var(--theme-glow)' : 'transparent',
                        }}
                      >
                        {topic.category === 'error' ? (
                          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                        ) : (
                          <BookOpen className="h-4 w-4 shrink-0 text-sky-400" />
                        )}
                        <span
                          className="truncate text-xs font-bold"
                          style={{ color: 'var(--theme-text)' }}
                        >
                          {topic.title}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              {CAN_EDIT_HELP && (
                <div className="border-t p-2.5 space-y-1.5" style={{ borderColor: 'var(--theme-border)' }}>
                  <input
                    ref={importJsonInputRef}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void handleImportJsonFile(file);
                    }}
                  />
                  {hasTopics && (
                    <button
                      type="button"
                      onClick={handleDownloadForExe}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold hover:bg-white/5 cursor-pointer"
                      style={{
                        borderColor: 'rgba(56, 189, 248, 0.45)',
                        backgroundColor: 'rgba(56, 189, 248, 0.1)',
                        color: '#7DD3FC',
                      }}
                      title="Download option4HelpSaved.json and place it in src/data/ before building your .exe"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Save for .EXE (.json)
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => importJsonInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold hover:bg-white/5 cursor-pointer disabled:opacity-50"
                    style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Load Guide File (.json)
                  </button>
                  {hasTopics &&
                    (!confirmClearAll ? (
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(true)}
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold hover:bg-white/5 cursor-pointer"
                        style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Clear All Guides
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleClearAll}
                          className="flex-1 rounded-xl bg-rose-600 px-2 py-1.5 text-xs font-bold text-white cursor-pointer"
                        >
                          Confirm Clear
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearAll(false)}
                          className="flex-1 rounded-xl border px-2 py-1.5 text-xs font-semibold cursor-pointer"
                          style={{ borderColor: 'var(--theme-border)' }}
                        >
                          Cancel
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* Right Pane: Empty / View / Simple Editor */}
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6">
            {feedbackError && (
              <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{feedbackError}</span>
              </div>
            )}
            {CAN_EDIT_HELP && syncWarning && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-200">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{syncWarning}</span>
                </div>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={async () => {
                    setIsSaving(true);
                    const res = await syncHelpTopicsToProject(topics);
                    setIsSaving(false);
                    if (res.ok) {
                      setSyncWarning('');
                      onLog?.('Synced Help guides to project file.', 'success');
                    } else {
                      setSyncWarning(res.error || 'Project sync failed.');
                    }
                  }}
                  className="rounded-lg bg-amber-500/25 px-2.5 py-1 text-xs font-bold text-amber-100 hover:bg-amber-500/40 cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? 'Syncing...' : 'Retry Sync'}
                </button>
              </div>
            )}

            {CAN_EDIT_HELP && isEditing ? (
              <div className="mx-auto w-full max-w-xl space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-display text-base font-extrabold">
                    {editId ? 'Edit Guide' : 'New Guide'}
                  </h4>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDraftCategory('guide')}
                      className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer"
                      style={{
                        backgroundColor:
                          draftCategory === 'guide' ? 'rgba(56, 189, 248, 0.2)' : 'var(--theme-input)',
                        borderColor:
                          draftCategory === 'guide' ? 'rgba(56, 189, 248, 0.55)' : 'var(--theme-border)',
                        color: draftCategory === 'guide' ? '#7DD3FC' : 'var(--theme-sub)',
                      }}
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      How to Use
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraftCategory('error')}
                      className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer"
                      style={{
                        backgroundColor:
                          draftCategory === 'error' ? 'rgba(245, 158, 11, 0.2)' : 'var(--theme-input)',
                        borderColor:
                          draftCategory === 'error' ? 'rgba(245, 158, 11, 0.55)' : 'var(--theme-border)',
                        color: draftCategory === 'error' ? '#FCD34D' : 'var(--theme-sub)',
                      }}
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Fix a Problem
                    </button>
                  </div>
                </div>

                {/* Title */}
                <div>
                  <label
                    className="mb-1.5 block text-xs font-bold"
                    style={{ color: 'var(--theme-sub)' }}
                  >
                    Title
                  </label>
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder="Example: How to Take a Screenshot"
                    className="w-full rounded-xl border px-3.5 py-2.5 text-sm font-semibold outline-none"
                    style={{
                      backgroundColor: 'var(--theme-input)',
                      borderColor: 'var(--theme-border)',
                      color: 'var(--theme-text)',
                    }}
                  />
                </div>

                {/* Simple Steps */}
                <div className="space-y-3">
                  <div className="text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
                    Steps
                  </div>

                  <input
                    ref={stepFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      const targetId = pendingStepUploadIdRef.current;
                      pendingStepUploadIdRef.current = null;
                      if (file && targetId) {
                        void attachStepImageFile(targetId, file);
                      }
                    }}
                  />

                  {draftSteps.map((step, idx) => {
                    const isFocused = focusedStepId === step.id;
                    return (
                      <div
                        key={step.id}
                        onClick={() => setFocusedStepId(step.id)}
                        className="space-y-3 rounded-2xl border p-4 transition-colors"
                        style={{
                          backgroundColor: 'var(--theme-panel)',
                          borderColor: isFocused ? 'var(--theme-glow)' : 'var(--theme-border)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <span
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white"
                              style={{ backgroundColor: 'var(--theme-acc1)' }}
                            >
                              {idx + 1}
                            </span>
                            <input
                              type="text"
                              value={step.title}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDraftSteps((prev) =>
                                  prev.map((s) => (s.id === step.id ? { ...s, title: val } : s))
                                );
                              }}
                              placeholder={`Step ${idx + 1} title (optional)`}
                              className="min-w-0 flex-1 rounded-xl border px-3 py-1.5 text-sm font-bold outline-none"
                              style={{
                                backgroundColor: 'var(--theme-input)',
                                borderColor: 'var(--theme-border)',
                                color: 'var(--theme-text)',
                              }}
                            />
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {draftSteps.length > 1 && (
                              <>
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    moveStep(idx, -1);
                                  }}
                                  className="rounded-lg border p-1.5 disabled:opacity-30 hover:bg-white/10 cursor-pointer"
                                  style={{ borderColor: 'var(--theme-border)' }}
                                  title="Move up"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === draftSteps.length - 1}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    moveStep(idx, 1);
                                  }}
                                  className="rounded-lg border p-1.5 disabled:opacity-30 hover:bg-white/10 cursor-pointer"
                                  style={{ borderColor: 'var(--theme-border)' }}
                                  title="Move down"
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDraftSteps((prev) => prev.filter((s) => s.id !== step.id));
                                  }}
                                  className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-1.5 text-rose-400 hover:bg-rose-500/20 cursor-pointer"
                                  title="Remove step"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        <textarea
                          value={step.text}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraftSteps((prev) =>
                              prev.map((s) => (s.id === step.id ? { ...s, text: val } : s))
                            );
                          }}
                          rows={2}
                          placeholder="Write simple instructions for this step..."
                          className="w-full rounded-xl border px-3 py-2 text-sm leading-relaxed outline-none"
                          style={{
                            backgroundColor: 'var(--theme-input)',
                            borderColor: 'var(--theme-border)',
                            color: 'var(--theme-text)',
                          }}
                        />

                        {step.screenshot ? (
                          <div
                            className="overflow-hidden rounded-xl border"
                            style={{
                              borderColor: 'var(--theme-border)',
                              backgroundColor: 'var(--theme-card)',
                            }}
                          >
                            <div className="relative">
                              <img
                                src={step.screenshot.dataUrl}
                                alt={step.screenshot.caption || `Step ${idx + 1} image`}
                                referrerPolicy="no-referrer"
                                className="h-44 w-full object-contain bg-black/30"
                              />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setAnnotateTarget({ scope: 'step', stepId: step.id });
                                }}
                                className="absolute top-2 left-2 inline-flex items-center gap-1.5 rounded-lg bg-sky-600/95 px-2.5 py-1.5 text-xs font-bold text-white shadow-md hover:bg-sky-500 cursor-pointer"
                              >
                                <PenTool className="h-3.5 w-3.5" />
                                Draw / Label
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDraftSteps((prev) =>
                                    prev.map((s) =>
                                      s.id === step.id ? { ...s, screenshot: undefined } : s
                                    )
                                  );
                                }}
                                className="absolute top-2 right-2 rounded-lg bg-black/75 p-1.5 text-white hover:bg-rose-600 cursor-pointer"
                                title="Remove image"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                            <input
                              type="text"
                              value={step.screenshot.caption}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDraftSteps((prev) =>
                                  prev.map((s) =>
                                    s.id === step.id && s.screenshot
                                      ? { ...s, screenshot: { ...s.screenshot, caption: val } }
                                      : s
                                  )
                                );
                              }}
                              placeholder="Short caption under image (optional)"
                              className="w-full border-t px-3 py-2 text-xs outline-none"
                              style={{
                                backgroundColor: 'var(--theme-input)',
                                borderColor: 'var(--theme-border)',
                                color: 'var(--theme-text)',
                              }}
                            />
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setFocusedStepId(step.id);
                              pendingStepUploadIdRef.current = step.id;
                              stepFileInputRef.current?.click();
                            }}
                            className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed px-3 py-2.5 text-xs font-semibold hover:bg-white/5 cursor-pointer"
                            style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
                          >
                            <ImagePlus className="h-4 w-4 text-emerald-400" />
                            Add Screenshot (or press Ctrl+V)
                          </button>
                        )}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => {
                      const newStep = createEmptyStep();
                      setDraftSteps((prev) => [...prev, newStep]);
                      setFocusedStepId(newStep.id);
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed px-4 py-3 text-sm font-bold hover:bg-white/5 cursor-pointer"
                    style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-text)' }}
                  >
                    <Plus className="h-4 w-4" />
                    Add Another Step
                  </button>
                </div>

                {/* Collapsible Optional Section */}
                <div
                  className="rounded-2xl border"
                  style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
                >
                  <button
                    type="button"
                    onClick={() => setShowOptionalNotes((v) => !v)}
                    className="flex w-full items-center justify-between px-4 py-3 text-xs font-bold cursor-pointer"
                    style={{ color: 'var(--theme-sub)' }}
                  >
                    <span>
                      Optional: Extra Note or Images
                      {draftScreenshots.length > 0 ? ` (${draftScreenshots.length})` : ''}
                    </span>
                    {showOptionalNotes ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                  </button>

                  {showOptionalNotes && (
                    <div
                      className="space-y-4 border-t p-4"
                      style={{ borderColor: 'var(--theme-border)' }}
                    >
                      <textarea
                        value={draftInstructions}
                        onChange={(e) => setDraftInstructions(e.target.value)}
                        rows={2}
                        placeholder="Short tip or intro shown above the steps (optional)"
                        className="w-full rounded-xl border px-3 py-2 text-xs leading-relaxed outline-none"
                        style={{
                          backgroundColor: 'var(--theme-input)',
                          borderColor: 'var(--theme-border)',
                          color: 'var(--theme-text)',
                        }}
                      />

                      <div className="space-y-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setFocusedStepId(null);
                            generalFileInputRef.current?.click();
                          }}
                          className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold hover:bg-white/5 cursor-pointer"
                          style={{
                            backgroundColor: 'var(--theme-input)',
                            borderColor: 'var(--theme-border)',
                            color: 'var(--theme-text)',
                          }}
                        >
                          <ImagePlus className="h-4 w-4 text-emerald-400" />
                          Add Extra Image
                        </button>
                        <input
                          ref={generalFileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          multiple
                          className="hidden"
                          onChange={(e) => {
                            const files = e.target.files ? Array.from(e.target.files) : [];
                            e.target.value = '';
                            if (files.length > 0) void attachGeneralImageFiles(files);
                          }}
                        />

                        {draftScreenshots.length > 0 && (
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            {draftScreenshots.map((shot) => (
                              <div
                                key={shot.id}
                                className="overflow-hidden rounded-xl border"
                                style={{
                                  borderColor: 'var(--theme-border)',
                                  backgroundColor: 'var(--theme-card)',
                                }}
                              >
                                <div className="relative">
                                  <img
                                    src={shot.dataUrl}
                                    alt={shot.caption || 'Extra image'}
                                    referrerPolicy="no-referrer"
                                    className="h-32 w-full object-contain bg-black/30"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setAnnotateTarget({ scope: 'general', shotId: shot.id })
                                    }
                                    className="absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-lg bg-sky-600/95 px-2 py-1 text-[11px] font-bold text-white cursor-pointer"
                                  >
                                    <PenTool className="h-3 w-3" />
                                    Draw
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDraftScreenshots((prev) =>
                                        prev.filter((s) => s.id !== shot.id)
                                      )
                                    }
                                    className="absolute top-1.5 right-1.5 rounded-lg bg-black/75 p-1 text-white hover:bg-rose-600 cursor-pointer"
                                    aria-label="Remove image"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                <input
                                  type="text"
                                  value={shot.caption}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDraftScreenshots((prev) =>
                                      prev.map((s) =>
                                        s.id === shot.id ? { ...s, caption: val } : s
                                      )
                                    );
                                  }}
                                  placeholder="Optional caption"
                                  className="w-full border-t px-2.5 py-1.5 text-xs outline-none"
                                  style={{
                                    backgroundColor: 'var(--theme-input)',
                                    borderColor: 'var(--theme-border)',
                                    color: 'var(--theme-text)',
                                  }}
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Save / Cancel */}
                <div className="flex items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditing(false);
                      setFeedbackError('');
                    }}
                    className="btn-3d rounded-xl border px-4 py-2.5 text-sm font-bold cursor-pointer"
                    style={{ borderColor: 'var(--theme-border)' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleSaveDraft}
                    className="btn-3d inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white cursor-pointer disabled:opacity-50"
                    style={{ backgroundColor: 'var(--theme-acc1)' }}
                  >
                    <Save className="h-4 w-4" />
                    {isSaving ? 'Saving...' : 'Save Guide'}
                  </button>
                </div>
              </div>
            ) : activeTopic ? (
              <div className="mx-auto w-full max-w-2xl space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold ${
                        activeTopic.category === 'error'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-sky-500/20 text-sky-300'
                      }`}
                    >
                      {activeTopic.category === 'error' ? (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      ) : (
                        <BookOpen className="h-3.5 w-3.5" />
                      )}
                      {activeTopic.category === 'error' ? 'Fix a Problem' : 'How to Use'}
                    </span>
                    <h4 className="font-display text-xl font-extrabold leading-snug">
                      {activeTopic.title}
                    </h4>
                  </div>

                  {CAN_EDIT_HELP && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditTopic(activeTopic)}
                        className="btn-3d inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer"
                        style={{
                          backgroundColor: 'var(--theme-input)',
                          borderColor: 'var(--theme-border)',
                          color: 'var(--theme-text)',
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      {confirmDeleteId !== activeTopic.id ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(activeTopic.id)}
                          className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-2 text-rose-400 hover:bg-rose-500/20 cursor-pointer"
                          aria-label="Delete guide"
                          title="Delete guide"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDeleteTopic(activeTopic.id)}
                            className="rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white cursor-pointer"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-xl border px-2.5 py-2 text-xs font-semibold cursor-pointer"
                            style={{ borderColor: 'var(--theme-border)' }}
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {activeTopic.instructions && (
                  <div
                    className="rounded-2xl border p-4 whitespace-pre-wrap text-sm leading-relaxed"
                    style={{
                      backgroundColor: 'var(--theme-panel)',
                      borderColor: 'var(--theme-border)',
                      color: 'var(--theme-text)',
                    }}
                  >
                    {activeTopic.instructions}
                  </div>
                )}

                {activeSteps.length > 0 && (
                  <div className="space-y-4">
                    {activeSteps.map((step, idx) => (
                      <div
                        key={step.id}
                        className="rounded-2xl border p-4 space-y-3"
                        style={{
                          backgroundColor: 'var(--theme-panel)',
                          borderColor: 'var(--theme-border)',
                        }}
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold text-white shadow-sm"
                            style={{ backgroundColor: 'var(--theme-acc1)' }}
                          >
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1 space-y-1 pt-0.5">
                            {step.title && (
                              <h5 className="font-display text-sm font-extrabold">{step.title}</h5>
                            )}
                            {step.text && (
                              <p
                                className="whitespace-pre-wrap text-sm leading-relaxed"
                                style={{ color: 'var(--theme-text)' }}
                              >
                                {step.text}
                              </p>
                            )}
                          </div>
                        </div>

                        {step.screenshot && (
                          <button
                            type="button"
                            onClick={() => setLightboxShot(step.screenshot!)}
                            className="no-btn-3d block w-full overflow-hidden rounded-xl border text-left transition-all hover:brightness-110 cursor-zoom-in"
                            style={{
                              borderColor: 'var(--theme-border)',
                              backgroundColor: 'var(--theme-card)',
                            }}
                          >
                            <img
                              src={step.screenshot.dataUrl}
                              alt={step.screenshot.caption || step.title || `Step ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="max-h-80 w-full object-contain bg-black/30"
                            />
                            {step.screenshot.caption && (
                              <div
                                className="border-t px-3.5 py-2 text-xs font-medium"
                                style={{
                                  borderColor: 'var(--theme-border)',
                                  color: 'var(--theme-sub)',
                                }}
                              >
                                {step.screenshot.caption}
                              </div>
                            )}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {activeTopic.screenshots.length > 0 && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {activeTopic.screenshots.map((shot) => (
                      <button
                        key={shot.id}
                        type="button"
                        onClick={() => setLightboxShot(shot)}
                        className="no-btn-3d overflow-hidden rounded-2xl border text-left transition-all hover:brightness-110 cursor-zoom-in"
                        style={{
                          borderColor: 'var(--theme-border)',
                          backgroundColor: 'var(--theme-panel)',
                        }}
                      >
                        <img
                          src={shot.dataUrl}
                          alt={shot.caption || activeTopic.title}
                          referrerPolicy="no-referrer"
                          className="h-48 w-full object-contain bg-black/30"
                        />
                        {shot.caption && (
                          <div
                            className="border-t px-3 py-2 text-xs font-medium"
                            style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
                          >
                            {shot.caption}
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                )}

                {CAN_EDIT_HELP && activeSteps.length === 0 && activeTopic.screenshots.length === 0 && (
                  <button
                    type="button"
                    onClick={() => startEditTopic(activeTopic)}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed px-4 py-6 text-sm font-semibold hover:bg-white/5 cursor-pointer"
                    style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
                  >
                    <ImagePlus className="h-5 w-5" />
                    No steps yet — click to add them
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center px-4">
                <span
                  className="flex h-14 w-14 items-center justify-center rounded-2xl border"
                  style={{
                    backgroundColor: 'var(--theme-panel)',
                    borderColor: 'var(--theme-border)',
                    color: 'var(--theme-sub)',
                  }}
                >
                  <BookOpen className="h-7 w-7 opacity-75" />
                </span>
                <div className="space-y-1.5 max-w-sm">
                  <h4 className="font-display text-lg font-extrabold">No guides yet</h4>
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--theme-sub)' }}>
                    {CAN_EDIT_HELP
                      ? 'Add your own simple step-by-step instructions and screenshots to help beginners.'
                      : 'Step-by-step guides will appear here once added.'}
                  </p>
                </div>
                {CAN_EDIT_HELP && (
                  <button
                    type="button"
                    onClick={startAddTopic}
                    className="btn-3d mt-1 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white cursor-pointer"
                    style={{ backgroundColor: 'var(--theme-acc2)' }}
                  >
                    <Plus className="h-4 w-4" />
                    Add Your First Guide
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Full-size Screenshot Lightbox */}
      {lightboxShot && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/90 p-6 backdrop-blur-sm animate-fade-in"
          onClick={() => setLightboxShot(null)}
        >
          <div
            className="relative flex max-h-full max-w-full flex-col items-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxShot(null)}
              className="absolute -top-3 -right-3 rounded-full bg-rose-600 p-1.5 text-white shadow-lg hover:bg-rose-500 cursor-pointer"
              aria-label="Close image preview"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={lightboxShot.dataUrl}
              alt={lightboxShot.caption || 'Screenshot preview'}
              referrerPolicy="no-referrer"
              className="max-h-[82vh] max-w-[90vw] rounded-2xl border border-white/20 object-contain shadow-2xl"
            />
            {lightboxShot.caption && (
              <div className="rounded-xl bg-black/70 px-3 py-1.5 text-xs font-medium text-slate-200">
                {lightboxShot.caption}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Screenshot Annotation Editor (Google AI Studio Dev Mode Only) */}
      {CAN_EDIT_HELP && activeAnnotateShot && (
        <ScreenshotAnnotatorModal
          imageSrc={activeAnnotateShot.originalDataUrl || activeAnnotateShot.dataUrl}
          initialAnnotations={activeAnnotateShot.annotations || []}
          caption={activeAnnotateShot.caption}
          onCancel={() => setAnnotateTarget(null)}
          onSave={applyAnnotatedScreenshot}
        />
      )}
    </div>,
    document.body
  );
};
