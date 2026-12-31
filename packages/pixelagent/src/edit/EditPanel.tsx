import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type {
  ApplyPayload,
  ElementState,
  HandoffEdit,
  StyleChange,
  TargetScope,
} from '@pixelagent/shared';
import {
  countElementInstances,
  detectStylingSystem,
  getAllInstancesSelector,
  getApplyStylingSystem,
  getCssSelector,
  getEditableTextInfo,
  getElementDisplayLabel,
  getPreviewTargets,
  getRelevantComputedStyles,
  getScopeSelector,
  pinState,
  readElementVariables,
  readReactSource,
  readRootVariants,
  setRootVariant,
  variantRuleSelector,
} from '@pixelagent/shared';
import { ElementOverlay } from '../annotate/ElementOverlay';
import { GlassButton, GlassPanel } from '../glass';
import { useDraggable } from '../hooks/useDraggable';
import { INTERACT_KEY_LABEL, forwardLinkClick, useInteractKey } from '../hooks/useInteractKey';
import { ElementLabel } from '../ui/ElementLabel';
import { MoveIcon } from '../ui/icons';
import {
  IconMore,
  IconBorder,
  IconContent,
  IconFile,
  IconFill,
  IconLayout,
  IconMotion,
  IconTransform,
  IconPointer,
  IconTargeting,
  IconTypography,
  IconUndo,
  IconVariables,
} from './EditActionIcons';
import {
  getDefaultOpenSections,
  sectionForProperty,
  type EditSectionId,
} from './editSectionDefaults.js';
import { colorLabel } from './colorModel.js';
import { readMotionRows } from './motion.js';
import { EditPropertiesPanel } from './EditPropertiesPanel';
import { MatchDesignPopover } from './MatchDesignPopover';
import { peekReorder, type PendingReorder } from './reorder';
import type { EditPreviewApi, VersionCompanion } from './useEditPreview';
import { useEditPreview } from './useEditPreview';
import { handleTop, ItemOutline, labelTop } from './ItemOutline';
import { useGridResize } from './useGridResize';
import { ImageFocusHandle } from './ImageFocusHandle';
import { ThreeObjectOutline, ThreeSections } from './TransformSection';
import { useThreeObject } from './useThreeObject';
import { SelectionLine } from './SelectionLine';
import { SpacingOverlay } from './SpacingOverlay';
import { useReorder } from './useReorder';
import { SIZE_HANDLES, useResizeHandles } from './useResizeHandles';
import { applyStatusTone } from './submitApply';
import { drawThumb, type VersionThumb } from './versionThumb';

function sectionPeek(section: string | undefined, el: Element | null): string | undefined {
  if (!el || !section) return undefined;
  const cs = getComputedStyle(el);
  if (section === 'typography') return `${Math.round(parseFloat(cs.fontSize))}px / ${cs.fontWeight}`;
  if (section === 'fill') return colorLabel(cs.backgroundColor);
  if (section === 'border') return `${cs.borderTopWidth} · radius ${cs.borderTopLeftRadius}`;
  if (section === 'layout') {
    const box = el.getBoundingClientRect();
    return `${cs.display} · ${Math.round(box.width)} × ${Math.round(box.height)}`;
  }
  return undefined;
}

const SECTIONS: { id: EditSectionId; label: string; Icon: typeof IconUndo }[] = [
  { id: 'targeting', label: 'Targeting', Icon: IconTargeting },
  { id: 'content', label: 'Content', Icon: IconContent },
  { id: 'typography', label: 'Typography', Icon: IconTypography },
  { id: 'layout', label: 'Layout', Icon: IconLayout },
  { id: 'fill', label: 'Fill', Icon: IconFill },
  { id: 'border', label: 'Border', Icon: IconBorder },
  { id: 'motion', label: 'Motion', Icon: IconMotion },
  { id: 'variables', label: 'Variables', Icon: IconVariables },
  { id: 'transform', label: 'Transform', Icon: IconTransform },
];

const FLYOUT_WIDTH = 272;
/** Width the rail gains when it shows names; matches `.pa-edit-rail--wide` in pixelagent.css. */
const RAIL_NAMES_WIDTH = 108;
/** How long widening and narrowing play; the keyframes in pixelagent.css end inside these. */
const RAIL_OPEN_MS = 900;
const RAIL_CLOSE_MS = 300;
const CHANGE_INLINE_MAX_CHARS = 16;

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

interface EditPanelProps {
  selectedElement: Element | null;
  hoveredElement: Element | null;
  onSelectElement: (el: Element | null) => void;
  onHoverElement: (el: Element | null) => void;
  targetScope: TargetScope;
  onTargetScopeChange: (scope: TargetScope) => void;
  /** The `@media` condition new overrides are scoped to; undefined for every width. */
  onlyMedia: string | undefined;
  onOnlyMediaChange: (media: string | undefined) => void;
  elementState: ElementState;
  onElementStateChange: (state: ElementState) => void;
  onApply: (
    pendingByElement: Map<Element, Map<ElementState, StyleChange[]>>,
    reorders: PendingReorder[],
    /** One edit per changed three.js object, each written as JSX props. */
    objects: HandoffEdit[]
  ) => Promise<{
    applied: boolean;
    skipRevert?: boolean;
    afterRevert?: () => void;
    /** Changes a partly written Apply left out; they stay pending. */
    unwritten?: Map<Element, Map<ElementState, StyleChange[]>>;
    /** The same for three.js objects: the props that were not written. */
    unwrittenObjects?: ApplyPayload[];
  }>;
  applyStatus: string | null;
  applyStatusDetail?: string | null;
  isToolbarTarget: (target: EventTarget | null) => boolean;
  onPreviewApi?: (api: EditPreviewApi | null) => void;
  handoff?: boolean;
  /** Changes pending outside this panel that `onApply` sends along, e.g. lint fixes. */
  extraPendingCount?: number;
  /** Pending counts and the Apply / Reset actions, for a host that offers them outside the panel. */
  onToolbarApi?: (api: EditToolbarApi | null) => void;
  /** The rail shows names beside its icons; the host keeps it so it survives leaving Edit. */
  railNames?: boolean;
  onRailNamesChange?: (names: boolean) => void;
  onDeactivate: () => void;
}

export interface EditToolbarApi {
  /** Everything Apply would send, lint fixes included. */
  pendingCount: number;
  /** The panel's own changes, which leaving Edit would drop. */
  ownPendingCount: number;
  apply: () => void;
  canUndo: boolean;
  /** Takes back the last change, one pointer press or keystroke at a time. */
  undo: () => void;
  /** Takes back the changes of the version on the page; the other versions keep theirs. */
  reset: () => void;
  /** Saved sets of style changes; the active one is on the page and is what Apply sends. */
  versions: { id: number; count: number; summary: string[]; thumb?: VersionThumb }[];
  activeVersion: number;
  addVersion: () => void;
  selectVersion: (id: number) => void;
  removeVersion: (id: number) => void;
  /** The version deleted last, while it can still be put back. */
  removedVersion: number | null;
  restoreVersion: () => void;
}

/** The versions an Apply would drop, as "V1, V3"; empty when there is only one. */
export function discardedByApply({
  versions,
  activeVersion,
}: Pick<EditToolbarApi, 'versions' | 'activeVersion'>): string {
  return versions
    .filter((v) => v.id !== activeVersion)
    .map((v) => `V${v.id}`)
    .join(', ');
}

export function EditPanel({
  selectedElement,
  hoveredElement,
  onSelectElement,
  onHoverElement,
  targetScope,
  onTargetScopeChange,
  onlyMedia,
  onOnlyMediaChange,
  elementState,
  onElementStateChange,
  onApply,
  applyStatus,
  applyStatusDetail,
  isToolbarTarget,
  onPreviewApi,
  handoff,
  extraPendingCount = 0,
  onToolbarApi,
  railNames,
  onRailNamesChange,
  onDeactivate,
}: EditPanelProps) {
  const [pinned, setPinned] = useState<{
    element: Element;
    state: Exclude<ElementState, 'normal'>;
  } | null>(null);
  const objectVersions = useRef<VersionCompanion | null>(null);
  const {
    values,
    textKind,
    textValue,
    pendingChanges,
    pendingByElement,
    totalPendingCount: stylePendingCount,
    restores,
    clearAllPending,
    canUndo,
    pushUndo,
    updateProperty,
    updateProperties,
    updateElements,
    updateVariable,
    refreshValues,
    updateText,
    undo,
    reset,
    clearPreviews,
    revertPreviews,
    peekOriginal,
    versions,
    activeVersion,
    addVersion,
    selectVersion,
    removeVersion,
    removedVersion,
    restoreVersion,
  } = useEditPreview(
    selectedElement,
    targetScope,
    elementState,
    pinned?.state ?? null,
    objectVersions
  );

  const unpinRef = useRef<(() => void) | null>(null);
  const pin = useMemo(
    () =>
      pinned
        ? {
            release: () => {
              unpinRef.current?.();
              unpinRef.current = null;
            },
            hold: () => {
              unpinRef.current ??= pinState(pinned.element, pinned.state);
            },
          }
        : null,
    [pinned]
  );
  useEffect(() => {
    if (!pin) return;
    pin.hold();
    return () => {
      pin.release();
      pin.hold = () => {};
    };
  }, [pin]);

  const togglePin = () => {
    if (pinned || !selectedElement) {
      setPinned(null);
      return;
    }
    setPinned({ element: selectedElement, state: elementState === 'normal' ? 'hover' : elementState });
    onElementStateChange('normal');
  };

  const [variants, setVariants] = useState(readRootVariants);
  const variantsRef = useRef(variants);
  variantsRef.current = variants;
  const [writeVariant, setWriteVariant] = useState('');
  useEffect(() => {
    return () => {
      variantsRef.current.forEach((variant, i) => {
        if (variant.current !== variants[i].current) setRootVariant(variant, variants[i].current);
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeVariant = (attr: string, value: string) => {
    const variant = variants.find((v) => v.attr === attr);
    if (variant) setRootVariant(variant, value || null);
    if (!value && attr === writeVariant) setWriteVariant('');
    setVariants(variants.map((v) => (v === variant ? { ...v, current: value || null } : v)));
    requestAnimationFrame(() => {
      void Promise.allSettled(
        (selectedElement?.getAnimations() ?? []).map((a) => a.finished)
      ).then(refreshValues);
    });
  };

  const reorder = useReorder(selectedElement, !!handoff, pushUndo, onSelectElement);
  const interacting = useInteractKey();
  const three = useThreeObject(selectedElement, interacting, pushUndo, onSelectElement);
  objectVersions.current = three.versions;
  const totalPendingCount =
    stylePendingCount + reorder.pending.length + three.pendingCount + extraPendingCount;
  const resize = useResizeHandles(selectedElement, updateProperties, undo, onSelectElement);
  const gridResize = useGridResize(
    selectedElement,
    values,
    pendingChanges,
    updateProperties,
    onSelectElement
  );
  const { blockMove } = reorder;

  useEffect(() => {
    if (!selectedElement?.isConnected) return;
    const selector = getCssSelector(selectedElement, { disambiguate: false });
    const observer = new MutationObserver(() => {
      if (selectedElement.isConnected) return;
      const matches = document.querySelectorAll(selector);
      if (matches.length === 1) onSelectElement(matches[0]);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [selectedElement, onSelectElement]);

  const selectedIsGridItem = gridResize.spans !== null && gridResize.target === selectedElement;
  const sizeHandles = selectedIsGridItem ? [] : resize.handles;

  const {
    elementRef: panelRef,
    position,
    setPosition,
    isDragging,
    style,
    dragHandleProps,
  } = useDraggable({
    computeDefaultPosition: (rect) => ({
      x: window.innerWidth - rect.width - 16,
      y: 16,
    }),
  });

  const [activeSection, setActiveSection] = useState<EditSectionId | 'changes' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);
  const [comparing, setComparing] = useState(false);
  const putBackRef = useRef<(() => void) | null>(null);
  const startCompare = useCallback(() => {
    if (putBackRef.current || stylePendingCount + reorder.pending.length + three.pendingCount === 0) {
      return;
    }
    const putBackStyles = peekOriginal();
    const putBackOrders = reorder.pending.map(peekReorder);
    const putBackObjects = three.peekOriginal();
    putBackRef.current = () => {
      putBackStyles();
      putBackObjects();
      for (const putBack of putBackOrders) putBack();
    };
    setComparing(true);
  }, [peekOriginal, stylePendingCount, reorder.pending, three.pendingCount, three.peekOriginal]);
  const endCompare = useCallback(() => {
    putBackRef.current?.();
    putBackRef.current = null;
    setComparing(false);
  }, []);
  useEffect(() => endCompare, [endCompare]);
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      const field = e.target;
      const typing =
        field instanceof HTMLElement &&
        (field.matches('input, textarea, select') || field.isContentEditable);
      if (e.code !== 'Backslash' || e.repeat || typing || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      startCompare();
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === 'Backslash') endCompare();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', endCompare);
    window.addEventListener('pointerdown', endCompare, true);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', endCompare);
      window.removeEventListener('pointerdown', endCompare, true);
    };
  }, [startCompare, endCompare]);

  // A flyout opened from the keyboard appears without its enter transition.
  const [openedByKey, setOpenedByKey] = useState(false);

  // Escape steps back one level: blur a field, close the flyout, clear the
  // selection, then leave Edit mode. The last two wait for nothing to be
  // pending, because clearing the selection drops unapplied changes; Escape
  // then says so instead. An open picker popover closes itself.
  // Digits 1-8 toggle the rail sections in order while an element is selected.
  const canExitWithEscape = !selectedElement && totalPendingCount === 0;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const field = e.target;
      const typing =
        field instanceof HTMLElement &&
        (field.matches('input, textarea, select') || field.isContentEditable);

      const section = SECTIONS[Number(e.key) - 1];
      if (section && selectedElement && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setOpenedByKey(true);
        setActiveSection((current) => (current === section.id ? null : section.id));
        return;
      }

      if (e.key.toLowerCase() === 'z' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !typing) {
        if (!canUndo) return;
        e.preventDefault();
        undo();
        return;
      }

      if (e.key !== 'Escape') return;
      if (document.querySelector('[data-pixelagent-picker-portal]')) return;
      if (typing && field instanceof HTMLElement && panelRef.current?.contains(field)) {
        field.blur();
        return;
      }
      if (selectedElement && activeSection) setActiveSection(null);
      else if (selectedElement && totalPendingCount === 0) onSelectElement(null);
      else if (canExitWithEscape) onDeactivate();
      else if (totalPendingCount > 0) {
        setNotice(`${totalPendingCount} unapplied · Apply or Reset`);
        window.clearTimeout(noticeTimer.current);
        noticeTimer.current = window.setTimeout(() => setNotice(null), 2500);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    activeSection,
    canExitWithEscape,
    canUndo,
    undo,
    onDeactivate,
    onSelectElement,
    selectedElement,
    totalPendingCount,
  ]);

  // Open the most relevant section for the newly selected element so its
  // values are visible without a click. Read the DOM directly: `textKind` and
  // `values` from useEditPreview arrive a render late.
  const keepSection = useRef(false);
  useEffect(() => {
    if (!selectedElement) {
      setActiveSection(null);
      return;
    }
    if (keepSection.current) {
      keepSection.current = false;
      return;
    }
    const [first] = getDefaultOpenSections(
      selectedElement,
      getEditableTextInfo(selectedElement).kind,
      getRelevantComputedStyles(selectedElement)
    );
    setActiveSection(first);
  }, [selectedElement]);

  const pickedObject = three.picked?.object;
  useEffect(() => {
    setActiveSection((current) =>
      pickedObject ? 'transform' : current === 'transform' ? 'layout' : current
    );
  }, [pickedObject]);

  useEffect(() => {
    if (totalPendingCount > 0) return;
    setNotice(null);
    setActiveSection((current) => (current === 'changes' ? null : current));
  }, [totalPendingCount]);

  useEffect(() => {
    onPreviewApi?.({ clearPreviews, revertPreviews });
    return () => onPreviewApi?.(null);
  }, [onPreviewApi, clearPreviews, revertPreviews]);


  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (interacting || isToolbarTarget(e.target)) return;

      const elements = document.elementsFromPoint(e.clientX, e.clientY);
      const target = elements.find(
        (el) =>
          el instanceof Element &&
          !el.closest(
            '[data-pixelagent-root],[data-pixelagent-toolbar-portal],[data-pixelagent-picker-portal]'
          )
      );
      onHoverElement(target ?? null);
    },
    [isToolbarTarget, onHoverElement, interacting]
  );

  const handleClick = useCallback(
    (e: MouseEvent) => {
      if (interacting) {
        forwardLinkClick(e);
        return;
      }
      if (isToolbarTarget(e.target)) return;

      e.preventDefault();
      e.stopPropagation();

      const elements = document.elementsFromPoint(e.clientX, e.clientY);
      const target = elements.find(
        (el) =>
          el instanceof Element &&
          !el.closest(
            '[data-pixelagent-root],[data-pixelagent-toolbar-portal],[data-pixelagent-picker-portal]'
          )
      );
      onSelectElement(target ?? null);
    },
    [isToolbarTarget, onSelectElement, interacting]
  );

  useEffect(() => {
    document.addEventListener('mousemove', handleMouseMove, true);
    document.addEventListener('click', handleClick, true);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove, true);
      document.removeEventListener('click', handleClick, true);
    };
  }, [handleMouseMove, handleClick]);

  const handleApply = async () => {
    if (totalPendingCount === 0) return;
    const variant = variants.find((v) => v.attr === writeVariant && v.current);
    const pending = new Map(pendingByElement);
    if (variant?.current) {
      const under = { attr: variant.attr, value: variant.current };
      for (const [element, stateMap] of pendingByElement) {
        if (getApplyStylingSystem(element, targetScope) !== 'global-css') continue;
        const stamped = new Map(stateMap);
        for (const [state, changes] of stateMap) {
          const ruleSelector = variantRuleSelector(getAllInstancesSelector(element), state, under);
          if (!ruleSelector) continue;
          stamped.set(
            state,
            changes.map((c) =>
              c.ruleSelector || c.property === 'textContent' || c.property === 'value'
                ? c
                : { ...c, ruleSelector }
            )
          );
        }
        pending.set(element, stamped);
      }
    }
    const result = await onApply(
      pending,
      reorder.pending,
      three.pending.map(({ tag, payload }) => ({ ...payload, tagName: tag }))
    );
    if (!result.applied) return;
    const kept: typeof pendingByElement = new Map();
    for (const [element, states] of pendingByElement) {
      const left = new Map<ElementState, StyleChange[]>();
      for (const [state, changes] of states) {
        const unwritten = result.unwritten?.get(element)?.get(state) ?? [];
        const list = changes.filter((c) => unwritten.some((u) => u.property === c.property));
        if (list.length > 0) left.set(state, list);
      }
      if (left.size > 0) kept.set(element, left);
    }
    clearAllPending(kept);
    three.applied(result.unwrittenObjects);
    // Runtime mode commits the inline preview as the final resting style,
    // so reverting would erase the applied edit. The file-patch path needs
    // the revert so the patched source/sidecar takes over rendering.
    if (!result.skipRevert) revertPreviews(kept);
    result.afterRevert?.();
  };

  const resetAll = () => {
    reset();
    reorder.reset();
    three.reset();
  };

  // Note: one picture per version, of whichever element was selected when it was last drawn.
  const [thumbs, setThumbs] = useState<Record<number, VersionThumb>>({});
  const frames = useRef<Parameters<typeof drawThumb>[1]>(new WeakMap());
  const pictured = selectedElement ?? pendingByElement.keys().next().value;
  useEffect(() => {
    if (versions.length < 2 && stylePendingCount === 0) {
      setThumbs({});
      frames.current = new WeakMap();
      return;
    }
    if (!(pictured instanceof HTMLElement)) return;
    const id = activeVersion;
    const timer = window.setTimeout(() => {
      void drawThumb(pictured, frames.current).then(
        (thumb) => setThumbs((shown) => ({ ...shown, [id]: thumb })),
        () => {}
      );
    }, 250);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pictured, pendingByElement, activeVersion]);

  const addPicturedVersion = () => {
    const from = activeVersion;
    const to = versions[versions.length - 1].id + 1;
    addVersion();
    setThumbs((shown) => (shown[from] ? { ...shown, [to]: shown[from] } : shown));
    if (!(pictured instanceof HTMLElement)) return;
    void drawThumb(pictured, frames.current).then(
      (thumb) => setThumbs((shown) => ({ ...shown, [from]: thumb, [to]: thumb })),
      () => {}
    );
  };

  const ownPendingCount = stylePendingCount + reorder.pending.length + three.pendingCount;
  const actions = {
    apply: handleApply,
    reset: resetAll,
    undo,
    addVersion: addPicturedVersion,
    selectVersion,
    removeVersion,
    restoreVersion,
  };
  const toolbarActions = useRef(actions);
  toolbarActions.current = actions;
  const versionKey = versions.map((v) => `${v.id}:${v.summary}`).join('|');
  useEffect(() => {
    onToolbarApi?.({
      pendingCount: totalPendingCount,
      ownPendingCount,
      apply: () => void toolbarActions.current.apply(),
      canUndo,
      undo: () => toolbarActions.current.undo(),
      reset: () => toolbarActions.current.reset(),
      versions: versions.map((v) => ({ ...v, thumb: thumbs[v.id] })),
      activeVersion,
      addVersion: () => toolbarActions.current.addVersion(),
      selectVersion: (id) => toolbarActions.current.selectVersion(id),
      removeVersion: (id) => toolbarActions.current.removeVersion(id),
      removedVersion,
      restoreVersion: () => toolbarActions.current.restoreVersion(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onToolbarApi, totalPendingCount, ownPendingCount, canUndo, versionKey, activeVersion, thumbs, removedVersion]);
  useEffect(() => () => onToolbarApi?.(null), [onToolbarApi]);

  const source = selectedElement ? readReactSource(selectedElement) : null;
  const stylingSystem = selectedElement ? detectStylingSystem(selectedElement) : null;
  const tagName = selectedElement?.tagName.toLowerCase() ?? '';
  const instanceCount = selectedElement ? countElementInstances(selectedElement) : 0;
  const scopeSelector = selectedElement
    ? getScopeSelector(selectedElement, 'all-instances')
    : '';

  const stateHint =
    elementState !== 'normal' && stylingSystem === 'tailwind'
      ? 'Tailwind variant preview: matching hover:/focus:/… classes are applied without the prefix.'
      : elementState !== 'normal'
        ? 'State preview uses focus/disabled simulation where possible.'
        : null;

  const widthHint =
    onlyMedia && !handoff && selectedElement && getApplyStylingSystem(selectedElement, targetScope) === 'inline'
      ? 'This instance is written as an inline style, which applies at every width. Use scope All for one width only.'
      : null;

  const scopeHint =
    instanceCount > 1
      ? targetScope === 'all-instances'
        ? `Preview & Apply on ${instanceCount} elements (${scopeSelector}).`
        : `This instance only — ${instanceCount - 1} other on page.`
      : targetScope === 'all-instances'
        ? 'Only one match — scope has no effect.'
        : null;

  const scopeMatchedElements = useMemo(() => {
    if (!selectedElement || targetScope !== 'all-instances') return [];
    return getPreviewTargets(selectedElement, 'all-instances');
  }, [selectedElement, targetScope]);

  const changedSections = new Set(pendingChanges.map((c) => sectionForProperty(c.property)));
  if (three.pendingCount > 0) changedSections.add('transform');
  const noVariables = useMemo(
    () => !selectedElement || readElementVariables(selectedElement).length === 0,
    [selectedElement]
  );
  const emptySections = new Set<EditSectionId>();
  if (selectedElement && textKind === 'none') emptySections.add('content');
  if (selectedElement && readMotionRows(values).length === 0) emptySections.add('motion');
  if (selectedElement && noVariables) emptySections.add('variables');
  if (selectedElement && !three.picked) emptySections.add('transform');
  const changeGroups = [...pendingByElement].flatMap(([el, byState]) =>
    [...byState]
      .filter(([, changes]) => changes.length > 0)
      .map(([state, changes]) => ({ el, state, changes }))
  );
  const pendingLabel = `${totalPendingCount} pending change${totalPendingCount !== 1 ? 's' : ''}`;
  const changesLabel = `${totalPendingCount} change${totalPendingCount !== 1 ? 's' : ''}`;
  const discards = discardedByApply({ versions, activeVersion });
  const applyNaming = (label: string) =>
    discards ? `Apply V${activeVersion}, ${label}. Discards ${discards}` : `Apply ${label}`;
  const status = comparing ? 'Original · release to return' : (applyStatus ?? notice);

  const flyoutSide = (position?.x ?? Infinity) < FLYOUT_WIDTH + 24 ? 'right' : 'left';

  // Drop the flyout below (or above) the selected element when it would sit on
  // top of it. Note: measured on select, section change and drag, not on
  // page scroll; add a scroll listener if covered-after-scroll shows up.
  const [flyoutTop, setFlyoutTop] = useState(0);
  const railX = position?.x;
  const railY = position?.y;
  useLayoutEffect(() => {
    const flyout = panelRef.current?.querySelector('.pa-edit-flyout');
    if (!flyout || !selectedElement || railY === undefined) {
      setFlyoutTop(0);
      return;
    }
    const box = flyout.getBoundingClientRect();
    // The flyout may be clipped by the max-height of its last position; place it by its full height.
    const scroll = flyout.querySelector('.pa-edit-panel-scroll');
    const height = box.height + (scroll ? scroll.scrollHeight - scroll.clientHeight : 0);
    const target = selectedElement.getBoundingClientRect();
    const covers =
      target.left < box.right &&
      target.right > box.left &&
      target.top < railY + height &&
      target.bottom > railY;
    const below = target.bottom + 12;
    const above = target.top - 40 - height;
    if (!covers) setFlyoutTop(0);
    else if (below + height <= window.innerHeight - 8) setFlyoutTop(below - railY);
    else if (above >= 8) setFlyoutTop(above - railY);
    else setFlyoutTop(0);
  }, [selectedElement, activeSection, railX, railY, flyoutSide, panelRef]);

  // Rail tooltips: a short wait on the first one, none while moving between
  // buttons, none for keyboard focus.
  const [tip, setTip] = useState<{ text: string; peek?: string; top: number; far: boolean } | null>(
    null
  );
  const tipTimer = useRef(0);
  const tipHiddenAt = useRef(0);
  const showTip = (target: EventTarget, wait: boolean) => {
    const button = target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null;
    const panel = panelRef.current;
    if (!button || !panel) return;
    const text = button.dataset.tip ?? '';
    const peek = sectionPeek(button.dataset.section, selectedElement);
    if (wide && !peek && text.replace(/ · \d$/, '') === button.dataset.label) return hideTip();
    const next = {
      text,
      peek,
      far: button.classList.contains('pa-edit-rail-fold'),
      top:
        button.getBoundingClientRect().top -
        panel.getBoundingClientRect().top +
        button.offsetHeight / 2,
    };
    window.clearTimeout(tipTimer.current);
    if (!wait || tip || performance.now() - tipHiddenAt.current < 300) setTip(next);
    else tipTimer.current = window.setTimeout(() => setTip(next), 350);
  };
  const hideTip = () => {
    window.clearTimeout(tipTimer.current);
    setTip((current) => {
      if (current) tipHiddenAt.current = performance.now();
      return null;
    });
  };
  useEffect(() => () => window.clearTimeout(tipTimer.current), []);
  const tipHandlers = {
    onPointerOver: (e: ReactPointerEvent) => showTip(e.target, true),
    onPointerLeave: hideTip,
    onPointerDown: hideTip,
    onFocus: (e: FocusEvent) => {
      if (e.target.matches(':focus-visible')) showTip(e.target, false);
    },
    onBlur: hideTip,
  };

  // The rail with names grows towards the flyout, and its names go on that
  // side, so with the flyout on the left the rail moves left by what it gains
  // and the icons stay where they were. A panel that opens with names is
  // placed by its wide box.
  // Note: within RAIL_NAMES_WIDTH of the point where the flyout changes
  // side, widening moves the rail across it and the icons do jump once.
  const [ownWide, setOwnWide] = useState(false);
  const wide = railNames ?? ownWide;
  // Widening and narrowing play once, on the toggle. The box itself changes
  // width at once (the glass would redraw its lens every frame otherwise); a
  // clip on the panel makes it look as if it grew or shrank. Narrowing plays
  // in the wide box and the box narrows when it is over. The end of either is
  // an effect of `motion`, so it cannot be lost: a timer started in the click
  // handler was, when the module hot-reloaded, and left the rail wide and empty.
  const [motion, setMotion] = useState<'opening' | 'closing' | null>(null);
  const setWide = (next: boolean) => {
    const shift = flyoutSide === 'left' ? (next ? -RAIL_NAMES_WIDTH : RAIL_NAMES_WIDTH) : 0;
    setPosition((p) => p && { ...p, x: p.x + shift });
    setOwnWide(next);
    onRailNamesChange?.(next);
  };
  const finishMotion = useRef(() => {});
  finishMotion.current = () => {
    if (motion === 'closing') setWide(false);
    setMotion(null);
  };
  useEffect(() => {
    if (!motion) return;
    const timer = window.setTimeout(
      () => finishMotion.current(),
      motion === 'closing' ? RAIL_CLOSE_MS : RAIL_OPEN_MS
    );
    return () => window.clearTimeout(timer);
  }, [motion]);
  const toggleWide = () => {
    if (motion === 'closing') return;
    hideTip();
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!wide) {
      setWide(true);
      if (!still) setMotion('opening');
    } else if (still) setWide(false);
    else setMotion('closing');
  };

  const [showEmpty, setShowEmpty] = useState(false);
  useEffect(() => setShowEmpty(false), [selectedElement]);
  // Empty sections sit after the More button, shown or not, so the buttons
  // above it never move; one opened by its digit shows there too.
  const tail = SECTIONS.filter(({ id }) => emptySections.has(id) && !changedSections.has(id));
  const tailIds = new Set(tail.map(({ id }) => id));
  const sectionButton = ({ id, label, Icon }: (typeof SECTIONS)[number]) => {
    const key = SECTIONS.findIndex((s) => s.id === id) + 1;
    return (
      <GlassButton
        key={id}
        variant="ghost"
        className={`pa-edit-rail-btn${activeSection === id ? ' pa-glass-btn--active' : ''}${emptySections.has(id) ? ' pa-edit-rail-btn--empty' : ''}`}
        aria-label={label}
        aria-pressed={activeSection === id}
        data-section={id}
        data-label={label}
        data-key={key}
        data-tip={`${label}${changedSections.has(id) ? ' (changed)' : ''}${emptySections.has(id) ? ' (empty)' : ''} · ${key}`}
        disabled={!selectedElement}
        onClick={() => {
          setOpenedByKey(false);
          setActiveSection(activeSection === id ? null : id);
        }}
      >
        <Icon />
        {changedSections.has(id) ? <span className="pa-edit-rail-dot" aria-hidden="true" /> : null}
      </GlassButton>
    );
  };

  const railRef = useRef<HTMLDivElement>(null);
  const [activeTop, setActiveTop] = useState<number | null>(null);
  useLayoutEffect(() => {
    const pressed = railRef.current?.querySelector<HTMLElement>('[data-section][aria-pressed="true"]');
    setActiveTop(pressed ? pressed.offsetTop : null);
    railRef.current
      ?.querySelectorAll<HTMLElement>('.pa-edit-rail-btn, .pa-edit-panel-drag')
      .forEach((row, i) => row.style.setProperty('--pa-row', String(i)));
  });


  const quiet = activeSection === 'motion' || !!three.picked;
  const selectedShown = three.picked ? null : selectedElement;

  return (
    <>
      <ThreeObjectOutline three={three} />
      <div className={`pa-edit-outlines${interacting ? ' pa-passthrough' : ''}`}>
        {selectedElement && !reorder.isDragging && !quiet ? (
          <SpacingOverlay
            element={selectedElement}
            state={elementState}
            onlyMedia={onlyMedia}
            onChange={updateProperties}
          />
        ) : null}
        <div className={reorder.pressedItem ? 'pa-outline-receded' : undefined}>
          <ElementOverlay
            element={
              (targetScope === 'all-instances' && !handoff) ||
              hoveredElement === three.picked?.canvas ||
              three.overUnwritten
                ? null
                : hoveredElement
            }
            selected={selectedShown}
            multiSelected={three.picked ? [] : scopeMatchedElements}
            primarySelected={selectedShown}
            outlineOnly
            primaryAction={quiet ? <SelectionLine /> : (
              <>
                <SelectionLine />
                {selectedElement ? (
                  <ImageFocusHandle element={selectedElement} values={values} onChange={updateProperties} />
                ) : null}
                {reorder.canReorder ? (
                  <button
                    type="button"
                    className={`pa-reorder-handle ${reorder.isDragging ? 'pa-reorder-handle--dragging' : ''}`}
                    aria-label="Drag to reorder"
                    title="Drag to reorder"
                    {...reorder.handleProps}
                  >
                    <span className="pa-reorder-grip" aria-hidden="true">
                      <span /><span /><span /><span /><span /><span />
                    </span>
                  </button>
                ) : null}
                {sizeHandles.map((handle) => (
                  <span
                    key={handle}
                    className={`pa-size-handle pa-size-handle--${handle}`}
                    aria-hidden="true"
                    {...resize.handleProps(handle)}
                  />
                ))}
                {resize.label ? <span className="pa-size-label">{resize.label}</span> : null}
                {blockMove ? (
                  <div className="pa-block-move">
                    <button
                      type="button"
                      className={`pa-block-drag ${reorder.isDragging ? 'pa-block-drag--dragging' : ''}`}
                      aria-label="Drag to move"
                      title="Drag to move"
                      {...blockMove.dragProps}
                    >
                      <span className="pa-reorder-grip" aria-hidden="true">
                        <span /><span /><span /><span /><span /><span />
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label="Move up"
                      title="Move up (Alt+↑)"
                      disabled={!blockMove.canMoveUp}
                      onClick={() => blockMove.move(-1)}
                    >
                      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                        <path d="M6 10V2M2.5 5.5 6 2l3.5 3.5" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      aria-label="Move down"
                      title="Move down (Alt+↓)"
                      disabled={!blockMove.canMoveDown}
                      onClick={() => blockMove.move(1)}
                    >
                      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                        <path d="M6 2v8M2.5 6.5 6 10l3.5-3.5" />
                      </svg>
                    </button>
                  </div>
                ) : null}
              </>
            )}
          />
        </div>

        {reorder.items.map((item) => (
          <ItemOutline
            key={item.position}
            rect={item.rect}
            isSelected={item.isSelected}
            isEmptySlot={item.isSelected && reorder.ghost !== null}
          >
            {item.isSelected ? (
              <button
                type="button"
                className={`pa-reorder-handle ${reorder.isDragging ? 'pa-reorder-handle--dragging' : ''}`}
                style={{ top: handleTop(item.rect) }}
                aria-label={`Drag to reorder ${item.label}`}
                title="Drag to reorder"
                {...reorder.itemHandleProps}
              >
                <span className="pa-reorder-grip" aria-hidden="true">
                  <span /><span /><span /><span /><span /><span />
                </span>
              </button>
            ) : null}
          </ItemOutline>
        ))}

        {reorder.pressedItem ? (
          <div
            className="pa-tooltip"
            style={{
              top: Math.max(0, labelTop(reorder.pressedItem.rect)),
              left: reorder.pressedItem.rect.left,
            }}
          >
            {`${reorder.pressedItem.position + 1}. ${reorder.pressedItem.label}`}
          </div>
        ) : null}
      </div>

      {resize.guide ? (
        <div
          className="pa-column-guide"
          aria-hidden="true"
          style={{
            left: resize.guide.left,
            top: resize.guide.top,
            width: resize.guide.width,
            height: resize.guide.height,
            columnGap: resize.guide.gap,
          }}
        >
          {resize.guide.covered.map((on, i) => (
            <span key={i} className={on ? 'pa-column-guide-on' : undefined} />
          ))}
        </div>
      ) : null}

      {reorder.ghost ? (
        <div
          className={`pa-reorder-ghost ${reorder.ghost.isSettling ? 'pa-reorder-ghost--settling' : ''}`}
          style={reorder.ghost.style}
          ref={(el) => el?.replaceChildren(reorder.ghost!.canvas)}
        />
      ) : null}

      {gridResize.target && gridResize.spans && !quiet ? (
        <div className={`pa-reorder-target pa-span-target${interacting ? ' pa-passthrough' : ''}`}>
          <ElementOverlay
            element={null}
            selected={gridResize.target}
            outlineOnly
            primaryAction={
              <>
                {SIZE_HANDLES.filter(
                  (handle) => handle !== 'se' && (selectedIsGridItem || handle.length === 2)
                ).map((handle) => (
                  <span
                    key={handle}
                    className={`pa-size-handle pa-size-handle--${handle}`}
                    aria-hidden="true"
                    {...gridResize.handleProps(handle)}
                  />
                ))}
                <button
                  type="button"
                  className="pa-size-handle pa-size-handle--se pa-resize-handle"
                  aria-label={`Grid span ${plural(gridResize.spans.column, 'column')} by ${plural(gridResize.spans.row, 'row')}. Drag or use arrow keys to resize`}
                  title="Drag to resize"
                  {...gridResize.handleProps('se')}
                  onKeyDown={gridResize.onKeyDown}
                />
              </>
            }
          />
        </div>
      ) : null}

      {reorder.movingAncestor ? (
        <div className="pa-reorder-target">
          <ElementOverlay
            element={null}
            selected={reorder.movingAncestor}
            outlineOnly
          />
        </div>
      ) : null}

      <div
        ref={panelRef}
        className={`pa-edit-panel-float ${isDragging ? 'pa-edit-panel-float--dragging' : ''}${motion ? ` pa-edit-panel-float--rail-${motion} pa-edit-panel-float--rail-${flyoutSide}` : ''}`}
        style={
          {
            ...style,
            '--pa-edit-flyout-max': `calc(100vh - ${(position?.y ?? 16) + flyoutTop + 16}px)`,
            '--pa-edit-flyout-top': `${flyoutTop}px`,
          } as CSSProperties
        }
      >
        <button
          type="button"
          className={`pa-edit-rail-fold pa-edit-rail-fold--${flyoutSide}${(flyoutSide === 'left') === wide ? ' pa-edit-rail-fold--flip' : ''}`}
          aria-label={wide ? 'Hide names' : 'Show names'}
          aria-expanded={wide}
          data-tip={wide ? 'Hide names' : 'Show names'}
          onClick={toggleWide}
          {...tipHandlers}
        >
          <IconMore />
        </button>
        <GlassPanel variant="sheet" side="right" className="pa-edit-panel-glass pa-edit-rail-glass">
          <div
            ref={railRef}
            className={`pa-edit-rail${wide ? ` pa-edit-rail--wide pa-edit-rail--names-${flyoutSide}` : ''}${motion ? ` pa-edit-rail--${motion}` : ''}`}
            role="toolbar"
            aria-label="Edit sections"
            aria-orientation="vertical"
            {...tipHandlers}
          >
            {activeTop === null ? null : (
              <span
                className={`pa-edit-rail-active${openedByKey ? ' pa-edit-rail-active--instant' : ''}`}
                style={{ transform: `translateY(${activeTop}px)` }}
                aria-hidden="true"
              />
            )}
            <button
              type="button"
              className="pa-edit-panel-drag"
              aria-label="Drag edit panel"
              data-tip="Drag to move"
              data-label="Drag to move"
              {...dragHandleProps}
            >
              <MoveIcon />
            </button>

            <span className="pa-edit-rail-divider" aria-hidden="true" />

            {SECTIONS.filter(({ id }) => !tailIds.has(id)).map(sectionButton)}

            <MatchDesignPopover element={selectedElement} onApply={updateElements} />

            {tail.length > 0 ? (
              <GlassButton
                variant="ghost"
                className="pa-edit-rail-btn pa-edit-rail-more"
                aria-label={showEmpty ? 'Less: hide empty sections' : `More: ${tail.length} empty`}
                aria-expanded={showEmpty}
                data-label={showEmpty ? 'Less' : `More (${tail.length})`}
                data-tip={showEmpty ? 'Less' : `More · ${tail.map(({ label }) => label).join(', ')}`}
                onClick={() => setShowEmpty(!showEmpty)}
              >
                <IconMore />
              </GlassButton>
            ) : null}

            {tail.filter(({ id }) => showEmpty || activeSection === id).map(sectionButton)}

            {totalPendingCount > 0 ? (
              <>
                <span className="pa-edit-rail-divider" aria-hidden="true" />
                <GlassButton
                  variant="ghost"
                  className={`pa-edit-rail-btn${activeSection === 'changes' ? ' pa-glass-btn--active' : ''}`}
                  aria-label={`Review ${pendingLabel}`}
                  aria-pressed={activeSection === 'changes'}
                  data-section="changes"
                  data-label="Changes"
                  data-tip={'Review changes · hold \\ for original'}
                  onClick={() => {
                    setOpenedByKey(false);
                    setActiveSection(activeSection === 'changes' ? null : 'changes');
                  }}
                >
                  <span className="pa-edit-rail-count">{totalPendingCount}</span>
                </GlassButton>
              </>
            ) : null}
          </div>
        </GlassPanel>

        {!selectedElement || activeSection ? (
          <GlassPanel
            variant="sheet"
            side="right"
            className={`pa-edit-panel-glass pa-edit-flyout pa-edit-flyout--${flyoutSide}${openedByKey ? ' pa-edit-flyout--instant' : ''}`}
          >
            <div className="pa-edit-panel-inner">
              {!selectedElement || !activeSection ? (
                <div className="pa-edit-empty">
                  <span className="pa-edit-empty-icon">
                    <IconPointer />
                  </span>
                  <div className="pa-edit-empty-text">
                    <p className="pa-edit-empty-title">Pick an element</p>
                    <p className="pa-edit-empty-sub">
                      Its text and styles open here
                    </p>
                    <p className="pa-edit-empty-sub">
                      Hold <kbd className="pa-kbd">{INTERACT_KEY_LABEL}</kbd> to click the page
                    </p>
                    {canExitWithEscape ? (
                      <p className="pa-edit-empty-sub">
                        <kbd className="pa-kbd">Esc</kbd> to exit
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : activeSection === 'changes' ? (
                <>
                  <div className="pa-edit-panel-scroll">
                    <section className="pa-edit-section">
                      <div className="pa-edit-section-header pa-changes-header">
                        <h4 className="pa-edit-section-title">Changes</h4>
                        {stylePendingCount + reorder.pending.length + three.pendingCount > 0 ? (
                          <button
                            type="button"
                            className="pa-compare-btn"
                            aria-pressed={comparing}
                            title="Hold to see the page without your changes"
                            onPointerDown={startCompare}
                            onPointerUp={endCompare}
                            onPointerLeave={endCompare}
                            onPointerCancel={endCompare}
                          >
                            Hold for original <kbd className="pa-kbd">{'\\'}</kbd>
                          </button>
                        ) : null}
                      </div>
                      <div className="pa-changes">
                        {changeGroups.map(({ el, state, changes }) => (
                          <div key={`${getCssSelector(el)}|${state}`} className="pa-changes-group">
                            <div className="pa-edit-meta-row">
                              <ElementLabel
                                tag={el.tagName.toLowerCase()}
                                label={getElementDisplayLabel(el)}
                              />
                              {state !== 'normal' ? (
                                <span className="pa-edit-meta-badge">{state}</span>
                              ) : null}
                            </div>
                            <ul className="pa-changes-list">
                              {changes.map((c) => (
                                <li
                                  key={c.property}
                                  className={`pa-changes-row${
                                    c.oldValue.length + c.newValue.length > CHANGE_INLINE_MAX_CHARS
                                      ? ' pa-changes-row--stacked'
                                      : ''
                                  }`}
                                >
                                  <span className="pa-changes-prop">
                                    {c.property === 'textContent' || c.property === 'value'
                                      ? 'text'
                                      : c.property}
                                  </span>
                                  <span className="pa-changes-old" title={c.oldValue}>
                                    {c.oldValue || 'none'}
                                  </span>
                                  <span className="pa-changes-new" title={c.newValue}>
                                    {c.newValue}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                        {three.pending.map(({ label, tag, payload }) => (
                          <div
                            key={`${payload.sourceFile}:${payload.lineNumber}:${tag}:${label}`}
                            className="pa-changes-group"
                          >
                            <div className="pa-edit-meta-row">
                              <ElementLabel tag={tag} label={label} />
                            </div>
                            <ul className="pa-changes-list">
                              {payload.changes.map((c) => (
                                <li key={c.property} className="pa-changes-row pa-changes-row--stacked">
                                  <span className="pa-changes-prop">{c.property}</span>
                                  <span className="pa-changes-old" title={c.oldValue}>
                                    {c.oldValue}
                                  </span>
                                  <span className="pa-changes-new" title={c.newValue}>
                                    {c.newValue}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                        {reorder.pending.map((r, i) => (
                          <div key={i} className="pa-changes-group">
                            <div className="pa-edit-meta-row">
                              <ElementLabel
                                tag={r.parent.tagName.toLowerCase()}
                                label={getElementDisplayLabel(r.parent)}
                              />
                            </div>
                            <ul className="pa-changes-list">
                              <li className="pa-changes-row">
                                <span className="pa-changes-prop">order</span>
                                <span className="pa-changes-new">
                                  {r.order.filter((from, to) => from !== to).length} of{' '}
                                  {r.order.length} moved
                                </span>
                              </li>
                            </ul>
                          </div>
                        ))}
                      </div>
                    </section>
                  </div>
                  {discards && !handoff ? (
                    <p className="pa-changes-discards">Discards {discards}</p>
                  ) : null}
                  <GlassButton
                    variant="glass-primary"
                    className="pa-changes-apply"
                    aria-label={handoff ? undefined : applyNaming(changesLabel)}
                    onClick={handleApply}
                  >
                    {handoff ? 'Copy handoff' : `Apply ${discards ? `V${activeVersion}, ` : ''}${changesLabel}`}
                  </GlassButton>
                </>
              ) : activeSection === 'transform' ? (
                <>
                  {three.picked ? (
                    <div className="pa-edit-meta">
                      <div className="pa-edit-meta-row">
                        <ElementLabel
                          tag={three.picked.tagName}
                          label={three.picked.label}
                        />
                      </div>
                      <div className="pa-edit-meta-row pa-edit-meta-row--spread">
                        {three.picked.sourceFile ? (
                          <>
                            <span
                              className="pa-edit-source"
                              title={`${three.picked.sourceFile}:${three.picked.lineNumber}`}
                            >
                              <IconFile className="pa-edit-source-icon" />
                              <code>
                                {three.picked.sourceFile.split('/').pop()}:{three.picked.lineNumber}
                              </code>
                            </span>
                            <span className="pa-edit-meta-badge">jsx props</span>
                          </>
                        ) : (
                          <>
                            {three.picked.made ? (
                              <span
                                className="pa-edit-source"
                                title={`${three.picked.made.around ? 'Inside' : 'Made as'} ${three.picked.made.name} at ${three.picked.made.at}`}
                              >
                                <IconFile className="pa-edit-source-icon" />
                                <code>{three.picked.made.at.split('/').pop()}</code>
                              </span>
                            ) : null}
                            <span
                              className="pa-edit-meta-badge"
                              title="Not written in JSX: Apply copies these changes for your agent"
                            >
                              copy only
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  ) : null}
                  <div className="pa-edit-panel-scroll">
                    <ThreeSections three={three} />
                  </div>
                </>
              ) : (
                <>
                  <div className="pa-edit-meta">
                    <div
                      className="pa-edit-meta-row"
                      title={`This instance: ${getCssSelector(selectedElement)}\nAll instances: ${scopeSelector}`}
                    >
                      <ElementLabel tag={tagName} label={getElementDisplayLabel(selectedElement)} />
                    </div>
                    {(source?.sourceFile || stylingSystem || !handoff) && (
                      <div className="pa-edit-meta-row pa-edit-meta-row--spread">
                        {!source?.sourceFile && !handoff && (
                          <span
                            className="pa-edit-source pa-edit-source--note"
                            title="No source file found for this element. Apply copies the selector and changes to the clipboard."
                          >
                            No source · Apply copies
                          </span>
                        )}
                        {source?.sourceFile && (
                          <span
                            className="pa-edit-source"
                            title={`${source.sourceFile}${source.lineNumber ? `:${source.lineNumber}` : ''}`}
                          >
                            <IconFile className="pa-edit-source-icon" />
                            <code>
                              {source.sourceFile.split('/').pop()}
                              {source.lineNumber ? `:${source.lineNumber}` : ''}
                            </code>
                          </span>
                        )}
                        {stylingSystem && <span className="pa-edit-meta-badge">{stylingSystem}</span>}
                      </div>
                    )}
                  </div>

                  <div className="pa-edit-panel-scroll">
                    <EditPropertiesPanel
                      selectedElement={selectedElement}
                      activeSection={activeSection}
                      values={values}
                      pendingChanges={pendingChanges}
                      onPropertyChange={updateProperty}
                      onApplyPreset={updateProperties}
                      textKind={textKind}
                      textValue={textValue}
                      onTextChange={updateText}
                      targetScope={targetScope}
                      onTargetScopeChange={onTargetScopeChange}
                      onlyMedia={onlyMedia}
                      onOnlyMediaChange={onOnlyMediaChange}
                      elementState={elementState}
                      onElementStateChange={onElementStateChange}
                      onSelectElement={(el) => {
                        keepSection.current = true;
                        onSelectElement(el);
                      }}
                      instanceCount={instanceCount}
                      scopeHint={scopeHint}
                      stateHint={stateHint}
                      sizeHint={
                        selectedIsGridItem
                          ? 'Sized by its grid. Drag a handle to change the span.'
                          : null
                      }
                      onVariableChange={updateVariable}
                      pendingByElement={pendingByElement}
                      restores={restores}
                      pinLabel={
                        pinned
                          ? `${pinned.state} on ${getElementDisplayLabel(pinned.element) || pinned.element.tagName.toLowerCase()}`
                          : null
                      }
                      onTogglePin={togglePin}
                      pin={pin}
                      variants={variants}
                      onVariantChange={changeVariant}
                      writeVariant={writeVariant}
                      onWriteVariantChange={setWriteVariant}
                      widthHint={widthHint}
                    />
                  </div>
                </>
              )}
            </div>
          </GlassPanel>
        ) : null}

        {tip ? (
          <span
            className={`pa-edit-rail-tip pa-edit-rail-tip--${flyoutSide}${tip.far ? ' pa-edit-rail-tip--far' : ''}`}
            style={{ top: tip.top }}
            aria-hidden="true"
          >
            {tip.text}
            {tip.peek ? <span className="pa-edit-rail-tip-peek">{tip.peek}</span> : null}
          </span>
        ) : null}

        {status ? (
          <span
            role="status"
            title={applyStatusDetail ?? undefined}
            className={`pa-edit-rail-status pa-edit-rail-status--${flyoutSide} pa-change-count ${
              applyStatus ? `pa-change-count--${applyStatusTone(applyStatus)}` : ''
            }`}
          >
            {status}
          </span>
        ) : null}
      </div>
    </>
  );
}
