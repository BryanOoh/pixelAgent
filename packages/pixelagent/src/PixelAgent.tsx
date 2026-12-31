import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AnnotateCaptureMode,
  ApplyPayload,
  HandoffEdit,
  ApplyVisualDiffResult,
  ElementState,
  HostTheme,
  PixelAgentUiSettings,
  TargetScope,
} from '@pixelagent/shared';
import {
  changesByScope,
  copyToClipboard,
  formatUnwritten,
  getApplyStylingSystem,
  splitByMedia,
  formatAllAnnotations,
  formatAnnotation,
  formatHandoff,
  countElementInstances,
  getScopeSelector,
  getElementsInArea,
  getPreviewTargets,
  readReactSource,
} from '@pixelagent/shared';
import { buildHandoff } from './edit/buildHandoff';
import { EditPanel, type EditToolbarApi } from './edit/EditPanel';
import type { PendingReorder } from './edit/reorder';
import { applyStatus, submitApply, summarizeApply, type ApplyAttempt } from './edit/submitApply';
import { ApplyReportPanel, type ApplyReport } from './edit/ApplyReportPanel';
import { useVerifyPastedHandoff, type HandoffVerdict } from './edit/useVerifyPastedHandoff';
import { summarizeChecks, verifyAfterApply, type VerifyEdit } from './edit/verifyApply';
import { AnnotationPopover } from './annotate/AnnotationPopover';
import { AreaSelectOverlay } from './annotate/AreaSelectOverlay';
import { buildAnnotationEntry } from './annotate/buildAnnotationEntry';
import { AnnotationBadgesOverlay } from './annotate/AnnotationBadgesOverlay';
import { ElementOverlay } from './annotate/ElementOverlay';
import {
  isPixelAgentElement,
  pickElementAt,
  pickObjectAt,
  PA_OWN_SELECTOR,
} from './annotate/pickElement';
import { ObjectOverlay } from './annotate/ObjectOverlay';
import type { ObjectHit } from './edit/threeObject';
import { SessionPanel } from './annotate/SessionPanel';
import { Toolbar } from './shadow/Toolbar';
import { CheckPanel } from './check/CheckPanel';
import type { LintFixes } from './lint/LintSection';
import { mergePending } from './lint/lintRules';
import { useAnnotationSession } from './hooks/useAnnotationSession';
import { forwardLinkClick, useInteractKey } from './hooks/useInteractKey';
import { usePixelAgentUi } from './ui/usePixelAgentUi';
import pixelagentBaseCss from './styles/pixelagent.css?inline';

const BASE_STYLE_ELEMENT_ID = 'pixelagent-base-styles';

/**
 * Inject the toolbar's base stylesheet once, when the overlay first mounts.
 * Shipped inline in the JS bundle so consumers don't need a separate
 * `import 'pixelagent/style.css'`. The UI portals into the light DOM
 * (`document.body`), so a global <style> in the head is what reaches it.
 * Idempotent across HMR / multiple mounts.
 */
function ensureBaseStyles(): void {
  if (document.getElementById(BASE_STYLE_ELEMENT_ID)) return;
  const tag = document.createElement('style');
  tag.id = BASE_STYLE_ELEMENT_ID;
  tag.textContent = pixelagentBaseCss;
  document.head.appendChild(tag);
}

export type PixelAgentMode = 'annotate' | 'edit' | 'check' | 'idle';

export interface PixelAgentProps {
  /** Glass chrome + host theme sync; extend as new UI knobs ship. */
  ui?: PixelAgentUiSettings;
  /** Controlled host page theme (e.g. demo `data-theme`). */
  hostTheme?: HostTheme;
  /** @deprecated Never called: the settings menu no longer has a theme control. */
  onHostThemeChange?: (theme: HostTheme) => void;
  /**
   * Explicit POST endpoint for Apply. When unset, the component auto-probes
   * the standard Vite plugin path (`/__pixelagent/apply`) at mount; if that
   * fails it falls back to clipboard.
   */
  applyEndpoint?: string;
  /** Custom transport. Takes precedence over `applyEndpoint`. */
  onApply?: (payload: ApplyPayload) => Promise<ApplyVisualDiffResult | null>;
  /**
   * Demo mode: Apply writes normal-state edits as permanent inline styles and
   * non-normal-state edits into a managed `<style>` tag in `document.head`,
   * skipping the source-patching pipeline entirely. Useful when there's no
   * Vite dev server (e.g. a Vercel deployment) — changes look real in the
   * page but reset on reload. When this is on, `applyEndpoint`/`onApply`
   * are ignored.
   */
  runtimeStateStyles?: boolean;
  /**
   * Handoff mode, for preview deployments reviewed by people without the
   * repo. Apply becomes "Copy handoff": every pending edit plus the
   * annotation session is copied as one bundle for the developer's agent
   * (`apply_handoff`), and the edits stay on the page. Scope defaults to
   * all instances. `applyEndpoint`, `onApply` and `runtimeStateStyles` are
   * ignored. A handoff copied from annotate mode carries notes only: pending
   * edits live in the Edit panel, which is closed there.
   */
  handoff?: boolean;
}

const AUTO_APPLY_PATH = '/__pixelagent/apply';
const AUTO_APPLY_PROBE_HEADER = 'x-pixelagent-apply';
const VERIFY_STATUS_MS = 10_000;
const RUNTIME_STYLE_ELEMENT_ID = 'pixelagent-runtime-styles';
let runtimeClassCounter = 0;
const runtimeClassByElement = new WeakMap<Element, string>();

function getOrAssignRuntimeClass(element: Element): string {
  let cls = runtimeClassByElement.get(element);
  if (cls) return cls;
  // Re-use an existing pa-runtime-* class already on the element (e.g. after
  // a remount); otherwise mint a fresh one.
  for (const c of Array.from(element.classList)) {
    if (c.startsWith('pa-runtime-')) {
      runtimeClassByElement.set(element, c);
      return c;
    }
  }
  runtimeClassCounter += 1;
  cls = `pa-runtime-${runtimeClassCounter}`;
  runtimeClassByElement.set(element, cls);
  element.classList.add(cls);
  return cls;
}

function ensureRuntimeStyleTag(): HTMLStyleElement {
  let tag = document.getElementById(RUNTIME_STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  if (!tag) {
    tag = document.createElement('style');
    tag.id = RUNTIME_STYLE_ELEMENT_ID;
    document.head.appendChild(tag);
  }
  return tag;
}

/**
 * Upsert `.<className>:<state> { property: value !important }` into the
 * runtime style tag. Existing properties on the same rule are updated in
 * place; new ones get appended inside the same block.
 */
function upsertRuntimeRule(
  className: string,
  state: string,
  property: string,
  newValue: string
) {
  const tag = ensureRuntimeStyleTag();
  const escaped = className.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const ruleRegex = new RegExp(
    `(\\.${escaped}:${state}\\s*\\{)([\\s\\S]*?)(\\})`,
    'm'
  );
  const declaration = `${property}: ${newValue} !important`;
  let content = tag.textContent ?? '';
  const match = content.match(ruleRegex);
  if (match) {
    const inner = match[2];
    const propRegex = new RegExp(`(\\s*${property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*)[^;]+;?`);
    let nextInner: string;
    if (propRegex.test(inner)) {
      nextInner = inner.replace(propRegex, `$1${newValue} !important;`);
    } else {
      const trimmed = inner.replace(/\s+$/, '');
      const sep = trimmed.endsWith(';') || trimmed === '' ? '' : ';';
      nextInner = `${trimmed}${sep}\n  ${declaration};\n`;
    }
    content = content.replace(ruleRegex, `$1${nextInner}$3`);
  } else {
    if (content && !content.endsWith('\n')) content += '\n';
    content += `\n.${className}:${state} {\n  ${declaration};\n}\n`;
  }
  tag.textContent = content;
}

interface AreaDragState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

interface PendingAnnotation {
  elements: Element[];
  areaBbox?: { x: number; y: number; width: number; height: number };
  /** A three.js object on the canvas that is the only element. */
  object?: ObjectHit;
}

const SAME_SPOT_PX = 4;

function normalizeAreaRect(drag: AreaDragState) {
  const x = Math.min(drag.startX, drag.currentX);
  const y = Math.min(drag.startY, drag.currentY);
  const width = Math.abs(drag.currentX - drag.startX);
  const height = Math.abs(drag.currentY - drag.startY);
  return { x, y, width, height };
}

export function PixelAgent(props: PixelAgentProps = {}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    ensureBaseStyles();
    setMounted(true);
  }, []);
  return mounted ? <PixelAgentOverlay {...props} /> : null;
}

function PixelAgentOverlay({
  ui,
  hostTheme,
  applyEndpoint,
  onApply,
  runtimeStateStyles,
  handoff,
}: PixelAgentProps) {
  const pixelAgentUi = usePixelAgentUi({ ui, hostTheme });
  const [autoEndpoint, setAutoEndpoint] = useState<string | null>(null);

  // Auto-probe the Vite plugin endpoint. The plugin answers HEAD with a marker
  // header (older plugins answer 405), which confirms the middleware is
  // mounted. Anything else, including the dev server's HTML fallback → skip.
  useEffect(() => {
    if (applyEndpoint || onApply || handoff) return;
    let cancelled = false;
    fetch(AUTO_APPLY_PATH, { method: 'HEAD' })
      .then((res) => {
        if (cancelled) return;
        if (res.headers.has(AUTO_APPLY_PROBE_HEADER) || res.status === 405) {
          setAutoEndpoint(AUTO_APPLY_PATH);
        }
      })
      .catch(() => {
        /* no plugin — clipboard fallback */
      });
    return () => {
      cancelled = true;
    };
  }, [applyEndpoint, onApply, handoff]);
  const [active, setActive] = useState(false);
  const [mode, setMode] = useState<PixelAgentMode>('idle');
  const [captureMode, setCaptureMode] = useState<AnnotateCaptureMode>('element');
  const {
    annotations,
    setAnnotations,
    updateAnnotation,
    removeAnnotation,
  } = useAnnotationSession();

  const [hoveredElement, setHoveredElement] = useState<Element | null>(null);
  const [selectedElement, setSelectedElement] = useState<Element | null>(null);
  const [hoveredObject, setHoveredObject] = useState<ObjectHit | null>(null);
  const lastObjectClick = useRef({ x: -1, y: -1, step: 0 });
  const [multiSelected, setMultiSelected] = useState<Element[]>([]);
  const [pendingAnnotation, setPendingAnnotation] = useState<PendingAnnotation | null>(null);
  const [areaDrag, setAreaDrag] = useState<AreaDragState | null>(null);
  const [sessionDismissed, setSessionDismissed] = useState(false);
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);

  const sessionVisible =
    active && mode === 'annotate' && annotations.length > 0 && !sessionDismissed;
  const [targetScope, setTargetScope] = useState<TargetScope>(
    handoff ? 'all-instances' : 'this-instance'
  );
  const [elementState, setElementState] = useState<ElementState>('normal');
  const [onlyMedia, setOnlyMedia] = useState<string>();
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [copyStatusDetail, setCopyStatusDetail] = useState<string | null>(null);
  const [applyReport, setApplyReport] = useState<ApplyReport | null>(null);
  const [copiedEntryId, setCopiedEntryId] = useState<string | null>(null);
  const [copyAllFrom, setCopyAllFrom] = useState<'toolbar' | 'session' | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const copyStatusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showCopyStatus = useCallback(
    (
      message: string,
      options?: { entryId?: string; copyAllFrom?: 'toolbar' | 'session'; detail?: string }
    ) => {
      if (copyStatusTimer.current) clearTimeout(copyStatusTimer.current);
      setCopyStatus(message);
      setCopyStatusDetail(options?.detail ?? null);
      setCopiedEntryId(options?.entryId ?? null);
      setCopyAllFrom(options?.copyAllFrom ?? null);
      copyStatusTimer.current = setTimeout(
        () => {
          setCopyStatus(null);
          setCopyStatusDetail(null);
          setCopiedEntryId(null);
          setCopyAllFrom(null);
        },
        options?.detail ? VERIFY_STATUS_MS : 2500
      );
    },
    []
  );

  const copyText = useCallback(
    async (
      text: string,
      successMessage: string,
      options?: { entryId?: string; copyAllFrom?: 'toolbar' | 'session' }
    ) => {
      if (!text) return;
      try {
        await copyToClipboard(text);
        showCopyStatus(successMessage, options);
      } catch {
        showCopyStatus('Copy failed — check clipboard permissions', options);
      }
    },
    [showCopyStatus]
  );

  const openAnnotationPopover = useCallback(
    (elements: Element[], areaBbox?: PendingAnnotation['areaBbox']) => {
      if (elements.length === 0 && !areaBbox) return;
      setPendingAnnotation({ elements, areaBbox });
      setSelectedElement(elements[0] ?? null);
    },
    []
  );

  const interacting = useInteractKey(active);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const point = lastPointer.current;
    const resume =
      !interacting &&
      point &&
      !(mode === 'annotate' && captureMode === 'area') &&
      !isPixelAgentElement(document.elementFromPoint(point.x, point.y));
    setHoveredElement(resume ? pickElementAt(point.x, point.y) : null);
    setHoveredObject(null);
  }, [interacting]);

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      lastPointer.current = { x: e.clientX, y: e.clientY };
      if (interacting) return;
      if (!active || mode !== 'annotate' || isPixelAgentElement(e.target)) return;

      if (areaDrag) {
        setAreaDrag((prev) =>
          prev ? { ...prev, currentX: e.clientX, currentY: e.clientY } : prev
        );
        return;
      }

      if (captureMode !== 'area') {
        const object = pickObjectAt(e.clientX, e.clientY);
        setHoveredObject((prev) => (prev?.object === object?.object ? prev : object));
        setHoveredElement(object ? null : pickElementAt(e.clientX, e.clientY));
      }
    },
    [active, mode, areaDrag, captureMode, interacting]
  );

  const handleMouseDown = useCallback(
    (e: MouseEvent) => {
      if (interacting) return;
      if (!active || mode !== 'annotate' || isPixelAgentElement(e.target)) return;
      if (captureMode !== 'area' || e.button !== 0) return;

      e.preventDefault();
      e.stopPropagation();
      setAreaDrag({
        startX: e.clientX,
        startY: e.clientY,
        currentX: e.clientX,
        currentY: e.clientY,
      });
      setPendingAnnotation(null);
    },
    [active, mode, captureMode, interacting]
  );

  const handleMouseUp = useCallback(() => {
      if (!areaDrag) return;

      const area = normalizeAreaRect(areaDrag);
      setAreaDrag(null);

      if (area.width < 8 || area.height < 8) return;

      const elements = getElementsInArea(area, PA_OWN_SELECTOR);
    openAnnotationPopover(elements, area);
  }, [areaDrag, openAnnotationPopover]);

  const handleClick = useCallback(
    (e: MouseEvent) => {
      if (interacting) {
        if (mode === 'annotate') forwardLinkClick(e);
        return;
      }
      if (!active || mode !== 'annotate' || isPixelAgentElement(e.target)) return;
      if (captureMode === 'area') return;

      e.preventDefault();
      e.stopPropagation();

      const last = lastObjectClick.current;
      const again = Math.hypot(e.clientX - last.x, e.clientY - last.y) < SAME_SPOT_PX;
      const step = again ? last.step + 1 : 0;
      lastObjectClick.current = { x: e.clientX, y: e.clientY, step };
      const object = pickObjectAt(e.clientX, e.clientY, step);
      if (object) {
        setPendingAnnotation({ elements: [object.canvas], object });
        setSelectedElement(null);
        return;
      }

      const target = pickElementAt(e.clientX, e.clientY);
      if (!target) return;

      if (e.shiftKey || captureMode === 'multi') {
        setMultiSelected((prev) => {
          const exists = prev.includes(target);
          return exists ? prev.filter((el) => el !== target) : [...prev, target];
        });
        setSelectedElement(target);
        return;
      }

      const elements = multiSelected.length > 0 ? multiSelected : [target];
      openAnnotationPopover(elements.includes(target) ? elements : [target]);
    },
    [active, mode, captureMode, multiSelected, openAnnotationPopover, interacting]
  );

  useEffect(() => {
    if (handoff || !selectedElement || targetScope !== 'all-instances') return;
    if (countElementInstances(selectedElement) <= 1) {
      setTargetScope('this-instance');
    }
  }, [selectedElement, targetScope, handoff]);

  useEffect(() => {
    if (!selectedElement) return;
    const observer = new MutationObserver(() => {
      if (selectedElement.isConnected) return;
      setSelectedElement(null);
      setPendingAnnotation(null);
      setMultiSelected((prev) => prev.filter((el) => el.isConnected));
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [selectedElement]);

  useEffect(() => {
    if (!active) return;

    document.addEventListener('mousemove', handleMouseMove, true);
    document.addEventListener('mousedown', handleMouseDown, true);
    document.addEventListener('mouseup', handleMouseUp, true);
    document.addEventListener('click', handleClick, true);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove, true);
      document.removeEventListener('mousedown', handleMouseDown, true);
      document.removeEventListener('mouseup', handleMouseUp, true);
      document.removeEventListener('click', handleClick, true);
    };
  }, [active, handleMouseMove, handleMouseDown, handleMouseUp, handleClick]);

  const addAnnotation = useCallback(
    (note: string) => {
      if (!pendingAnnotation || !note.trim()) return;

      const { elements, areaBbox, object } = pendingAnnotation;
      if (elements.length === 0 && !areaBbox) return;

      const entry = buildAnnotationEntry({
        elements,
        note,
        areaBbox,
        object,
      });

      setAnnotations((prev) => [...prev, entry]);
      setSessionDismissed(false);

      setPendingAnnotation(null);
      setSelectedElement(null);
      setMultiSelected([]);
    },
    [pendingAnnotation, setAnnotations]
  );

  const cancelAnnotation = useCallback(() => {
    setPendingAnnotation(null);
    setSelectedElement(null);
  }, []);

  const copyHandoff = useCallback(
    async (
      pendingByElement: Map<Element, Map<ElementState, ApplyPayload['changes']>>,
      from?: 'toolbar' | 'session',
      reorders?: PendingReorder[],
      objects?: HandoffEdit[]
    ) => {
      const bundle = buildHandoff(
        pendingByElement,
        annotations,
        targetScope,
        reorders,
        onlyMedia,
        objects
      );
      if (!bundle) return;
      await copyText(
        formatHandoff(bundle),
        'Handoff copied',
        from ? { copyAllFrom: from } : undefined
      );
    },
    [annotations, targetScope, onlyMedia, copyText]
  );

  const copyAllAnnotations = useCallback(
    async (from: 'toolbar' | 'session') => {
      if (handoff) {
        await copyHandoff(new Map(), from);
        return;
      }
      const markdown = formatAllAnnotations(annotations);
      await copyText(markdown, 'Copied all!', { copyAllFrom: from });
    },
    [annotations, copyText, handoff, copyHandoff]
  );

  const [lintFixes, setLintFixes] = useState<LintFixes>(new Map());
  const lintChanges = useMemo(() => {
    const changes = new Map<Element, ApplyPayload['changes']>();
    for (const fix of lintFixes.values()) {
      for (const [element, list] of fix.changes) {
        changes.set(element, [...(changes.get(element) ?? []), ...list]);
      }
    }
    return changes;
  }, [lintFixes]);

  const copyOneAnnotation = useCallback(
    async (id: string) => {
      const entry = annotations.find((a) => a.id === id);
      if (!entry) return;
      await copyText(formatAnnotation(entry), 'Copied!', { entryId: id });
    },
    [annotations, copyText]
  );

  const handleApply = useCallback(
    async (
      pendingByElement: Map<Element, Map<ElementState, ApplyPayload['changes']>>,
      reorders: PendingReorder[],
      objects: HandoffEdit[] = []
    ): Promise<{
      applied: boolean;
      skipRevert?: boolean;
      afterRevert?: () => void;
      unwritten?: Map<Element, Map<ElementState, ApplyPayload['changes']>>;
      unwrittenObjects?: ApplyPayload[];
    }> => {
      if (handoff) {
        await copyHandoff(pendingByElement, undefined, reorders, objects);
        return { applied: false };
      }

      const entries: Array<[Element, ElementState, ApplyPayload['changes']]> = [];
      for (const [element, stateMap] of pendingByElement) {
        for (const [state, changes] of stateMap) {
          if (changes.length > 0) entries.push([element, state, changes]);
        }
      }
      if (entries.length === 0 && objects.length === 0) return { applied: false };

      if (runtimeStateStyles) {
        // Demo mode: commit non-normal edits via a managed <style> tag and
        // turn normal-state previews into permanent inline styles. Order
        // matters — non-normal cleanup must remove its hover preview before
        // we re-apply normal inline values on top.
        for (const [element, state, changes] of entries) {
          if (state === 'normal') continue;
          const cls = getOrAssignRuntimeClass(element);
          for (const c of changes) {
            (element as HTMLElement).style.removeProperty(c.property);
            upsertRuntimeRule(cls, state, c.property, c.newValue);
          }
        }
        for (const [element, state, changes] of entries) {
          if (state !== 'normal') continue;
          for (const c of changes) {
            (element as HTMLElement).style.setProperty(c.property, c.newValue);
          }
        }
        showCopyStatus('Change applied');
        return { applied: true, skipRevert: true };
      }

      const effectiveEndpoint = applyEndpoint ?? autoEndpoint ?? undefined;
      const attempts: ApplyAttempt[] = [];
      const unwrittenByElement = new Map<Element, Map<ElementState, ApplyPayload['changes']>>();
      const applied: VerifyEdit[] = [];
      for (const [element, state, changes] of entries) {
        const source = readReactSource(element);
        for (const scoped of changesByScope(changes, targetScope)) {
          const elementSelector = getScopeSelector(element, scoped.scope);
          const scopedAttempts: ApplyAttempt[] = [];
          for (const group of splitByMedia(element, state, scoped.changes, onlyMedia)) {
            const payload: ApplyPayload = {
              schemaVersion: 1,
              elementSelector,
              sourceFile: source.sourceFile,
              lineNumber: source.lineNumber,
              targetScope: scoped.scope,
              state,
              stylingSystem: getApplyStylingSystem(element, scoped.scope),
              ...group,
            };
            scopedAttempts.push({
              payload,
              transport: await submitApply(payload, { applyEndpoint: effectiveEndpoint, onApply }),
            });
          }
          attempts.push(...scopedAttempts);
          const skipped = new Set(
            summarizeApply(scopedAttempts).unwritten.flatMap((edit) =>
              edit.changes.map((change) => change.property)
            )
          );
          const writtenChanges = scoped.changes.filter((change) => !skipped.has(change.property));
          if (writtenChanges.length < scoped.changes.length) {
            const states = unwrittenByElement.get(element) ?? new Map();
            states.set(state, [
              ...(states.get(state) ?? []),
              ...scoped.changes.filter((change) => skipped.has(change.property)),
            ]);
            unwrittenByElement.set(element, states);
          }
          if (writtenChanges.length > 0) {
            applied.push({
              elementSelector,
              state,
              changes: writtenChanges,
              elements: getPreviewTargets(element, scoped.scope),
            });
          }
        }
      }
      const objectAttempts: ApplyAttempt[] = [];
      for (const payload of objects) {
        objectAttempts.push({
          payload,
          transport: await submitApply(payload, { applyEndpoint: effectiveEndpoint, onApply }),
        });
      }
      attempts.push(...objectAttempts);

      const { connected, written, unwritten, notes } = summarizeApply(attempts);
      const unwrittenCount = unwritten.reduce((sum, edit) => sum + edit.changes.length, 0);
      if (notes.length > 0) console.warn(`[pixelagent] Apply notes:\n${notes.join('\n')}`);
      let copied = false;
      if (unwrittenCount === 0) {
        showCopyStatus(applyStatus(written, 0));
      } else {
        const detail = formatUnwritten(unwritten);
        console.warn(`[pixelagent] ${detail}`);
        copied = await copyToClipboard(detail).then(
          () => true,
          () => false
        );
        showCopyStatus(applyStatus(written, unwrittenCount, copied, connected), { detail });
      }
      setApplyReport(unwrittenCount > 0 || notes.length > 0 ? { unwritten, notes, copied } : null);

      if (written === 0) return { applied: false };

      const afterRevert = () => {
        void verifyAfterApply(applied).then((checks) => {
          const { total, mismatched, notChecked, detail } = summarizeChecks(checks);
          if (mismatched === 0 && notChecked === 0) return;
          console.warn(`[pixelagent] Apply verification:\n${detail}`);
          showCopyStatus(
            mismatched > 0
              ? `${mismatched} of ${total} did not match`
              : `Change applied, ${notChecked} not checked`,
            { detail }
          );
        });
      };
      return {
        applied: true,
        afterRevert,
        unwritten: unwrittenByElement,
        unwrittenObjects: summarizeApply(objectAttempts).unwritten,
      };
    },
    [
      targetScope,
      onlyMedia,
      applyEndpoint,
      autoEndpoint,
      onApply,
      runtimeStateStyles,
      showCopyStatus,
      handoff,
      copyHandoff,
    ]
  );

  const lintPendingCount = Array.from(lintChanges.values()).reduce(
    (count, changes) => count + changes.length,
    0
  );

  const applyWithFixes = useCallback(
    async (
      pendingByElement: Map<Element, Map<ElementState, ApplyPayload['changes']>>,
      reorders: PendingReorder[],
      objects: HandoffEdit[] = []
    ) => {
      const result = await handleApply(
        mergePending(lintChanges, pendingByElement),
        reorders,
        objects
      );
      if (result.applied) setLintFixes(new Map());
      return result;
    },
    [handleApply, lintChanges]
  );

  const showHandoffVerdict = useCallback(
    ({ message, detail }: HandoffVerdict) => {
      if (detail) console.warn(`[pixelagent] Handoff verification:\n${detail}`);
      showCopyStatus(message, { detail });
    },
    [showCopyStatus]
  );
  useVerifyPastedHandoff(
    active && mode === 'edit' && !selectedElement && !handoff && !runtimeStateStyles,
    showHandoffVerdict
  );

  const [editApi, setEditApi] = useState<EditToolbarApi | null>(null);
  const [blockedMode, setBlockedMode] = useState<PixelAgentMode | null>(null);
  const blockedTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(blockedTimer.current), []);

  const activateMode = (nextMode: PixelAgentMode) => {
    window.clearTimeout(blockedTimer.current);
    if (active && mode === 'edit' && !handoff && (editApi?.ownPendingCount ?? 0) > 0) {
      setBlockedMode(nextMode);
      blockedTimer.current = window.setTimeout(() => setBlockedMode(null), 6000);
      return;
    }
    setBlockedMode(null);
    pixelAgentUi.setSettingsOpen(false);
    setActive(true);
    setMode(nextMode);
    setSelectedElement(null);
    setHoveredElement(null);
    setHoveredObject(null);
    setPendingAnnotation(null);
    setMultiSelected([]);
    setAreaDrag(null);
    setActiveAnnotationId(null);
    if (nextMode === 'annotate') setSessionDismissed(false);
  };

  const editOwnPending = editApi?.ownPendingCount ?? 0;
  const lastEditOwnPending = useRef(0);
  useEffect(() => {
    if (blockedMode && editOwnPending === 0) activateMode(blockedMode);
    else if (editOwnPending > lastEditOwnPending.current) setBlockedMode(null);
    lastEditOwnPending.current = editOwnPending;
  }, [editOwnPending]);

  const deactivate = () => {
    window.clearTimeout(blockedTimer.current);
    setBlockedMode(null);
    setActive(false);
    setMode('idle');
    setSelectedElement(null);
    setHoveredElement(null);
    setHoveredObject(null);
    setPendingAnnotation(null);
    setMultiSelected([]);
    setAreaDrag(null);
    setSessionDismissed(false);
    setActiveAnnotationId(null);
  };

  const areaRect = areaDrag ? normalizeAreaRect(areaDrag) : null;

  return (
    <div
      ref={containerRef}
      className="pa-root"
      data-pixelagent-root
      {...pixelAgentUi.rootAttributes}
    >
      <Toolbar
        rootAttributes={pixelAgentUi.rootAttributes}
        hostTheme={pixelAgentUi.hostTheme}
        chrome={pixelAgentUi.chrome}
        chromeMode={pixelAgentUi.chromeMode}
        onChromeModeChange={pixelAgentUi.setChromeMode}
        applyCopiesOnly={
          !handoff && !runtimeStateStyles && !onApply && !(applyEndpoint ?? autoEndpoint)
        }
        settingsOpen={pixelAgentUi.settingsOpen}
        onToggleSettings={pixelAgentUi.toggleSettings}
        onCloseSettings={() => pixelAgentUi.setSettingsOpen(false)}
        active={active}
        mode={mode}
        captureMode={captureMode}
        annotationCount={annotations.length}
        multiSelectCount={multiSelected.length}
        copyStatus={copyStatus}
        copyAllFrom={copyAllFrom}
        onActivate={activateMode}
        editApi={editApi}
        blockedMode={blockedMode}
        handoff={!!handoff}
        onDeactivate={deactivate}
        onCopyAll={() => copyAllAnnotations('toolbar')}
        onCaptureModeChange={setCaptureMode}
        onConfirmMultiSelect={() => {
          if (multiSelected.length > 0) openAnnotationPopover(multiSelected);
        }}
      />

      {active && mode === 'annotate' && (
        <>
          <ElementOverlay
            element={hoveredElement}
            selected={selectedElement}
            multiSelected={multiSelected}
            countNoun="elements"
          />
          <ObjectOverlay hovered={hoveredObject} selected={pendingAnnotation?.object ?? null} />
          <AnnotationBadgesOverlay
            annotations={annotations}
            activeId={activeAnnotationId}
            onActiveChange={setActiveAnnotationId}
            onOpen={() => setSessionDismissed(false)}
          />
          <AreaSelectOverlay area={areaRect} isDragging={!!areaDrag} />
        </>
      )}

      {active && mode === 'annotate' && pendingAnnotation && (
        <AnnotationPopover
          elements={pendingAnnotation.elements}
          areaBbox={pendingAnnotation.areaBbox}
          object={pendingAnnotation.object}
          onSubmit={addAnnotation}
          onCancel={cancelAnnotation}
        />
      )}

      {active && mode === 'edit' && (
        <EditPanel
          railNames={pixelAgentUi.railNames}
          onRailNamesChange={pixelAgentUi.setRailNames}
          selectedElement={selectedElement}
          hoveredElement={hoveredElement}
          onSelectElement={setSelectedElement}
          onHoverElement={setHoveredElement}
          targetScope={targetScope}
          onTargetScopeChange={setTargetScope}
          onlyMedia={onlyMedia}
          onOnlyMediaChange={setOnlyMedia}
          elementState={elementState}
          onElementStateChange={setElementState}
          onApply={applyWithFixes}
          extraPendingCount={lintPendingCount}
          applyStatus={mode === 'edit' ? copyStatus : null}
          applyStatusDetail={copyStatusDetail}
          isToolbarTarget={isPixelAgentElement}
          handoff={handoff}
          onToolbarApi={setEditApi}
          onDeactivate={deactivate}
        />
      )}

      {active && mode === 'check' && (
        <CheckPanel
          annotations={annotations}
          onClose={() => setMode('idle')}
          fixes={lintFixes}
          onFixesChange={setLintFixes}
          onApply={() => applyWithFixes(new Map(), [])}
          applyStatus={copyStatus}
          handoff={handoff}
          onAddNote={(elements, note) =>
            setAnnotations((prev) => [
              ...prev,
              buildAnnotationEntry({ elements, note }),
            ])
          }
        />
      )}

      {active && applyReport && (
        <ApplyReportPanel
          report={applyReport}
          onCopy={() =>
            void copyToClipboard(formatUnwritten(applyReport.unwritten)).then(
              () => setApplyReport({ ...applyReport, copied: true }),
              () => setApplyReport({ ...applyReport, copied: false })
            )
          }
          onClose={() => setApplyReport(null)}
        />
      )}

      {sessionVisible && (
        <SessionPanel
          annotations={annotations}
          onClose={() => setSessionDismissed(true)}
          escapeCloses={!pendingAnnotation}
          onCopyAll={() => copyAllAnnotations('session')}
          onCopyOne={copyOneAnnotation}
          onRemove={removeAnnotation}
          onUpdate={updateAnnotation}
          activeId={activeAnnotationId}
          onActiveChange={setActiveAnnotationId}
          copyStatus={copyStatus}
          copiedEntryId={copiedEntryId}
          copyAllFrom={copyAllFrom}
        />
      )}
    </div>
  );
}

export { PixelAgent as default };
