import { useCallback, useEffect, useRef, useState } from 'react';
import type { ElementState, StyleChange, TargetScope } from '@pixelagent/shared';
import {
  applyTailwindStatePreview,
  captureInlineStyles,
  captureTextSnapshot,
  clearTailwindStatePreview,
  getEditableTextInfo,
  getPreviewTargets,
  getRelevantComputedStyles,
  readStateRuleDeclarations,
  restoreInlineStyles,
  restoreTextSnapshot,
  setEditableTextPreview,
  type InlineStyleSnapshot,
  type TextEditKind,
  type TextSnapshot,
} from '@pixelagent/shared';
import { hasPositiveBorderWidth } from './propertyControls.js';

const MAX_UNDO = 50;

const STYLE_PROP_KEYS = [
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'text-align',
  'text-decoration',
  'color',
  'background-color',
  'padding',
  'margin',
  'width',
  'height',
  'gap',
  'display',
  'border-width',
  'border-style',
  'border-color',
  'border-radius',
  'opacity',
] as const;

interface HistoryFrame {
  inline: InlineStyleSnapshot[];
  text: TextSnapshot[];
  /** Undoes a change that is not an inline style or text, e.g. a reorder. */
  revert?: () => void;
}

/** A reorder outlives the selection it was made under; style and text frames belong to that selection. */
function withoutStyleFrames(frames: HistoryFrame[]): HistoryFrame[] {
  return frames.flatMap((frame) => (frame.revert ? [{ inline: [], text: [], revert: frame.revert }] : []));
}

export interface EditPreviewApi {
  clearPreviews: () => void;
  revertPreviews: () => void;
}

export function useEditPreview(
  selectedElement: Element | null,
  targetScope: TargetScope,
  elementState: ElementState
) {
  const targetsRef = useRef<HTMLElement[]>([]);
  const touchedRef = useRef<Set<HTMLElement>>(new Set());
  const initialInlineRef = useRef<InlineStyleSnapshot[]>([]);
  const initialTextRef = useRef<TextSnapshot[]>([]);
  const undoStackRef = useRef<HistoryFrame[]>([]);
  // Tracks the (element, state) pair the state-change effect last serviced
  // so we can distinguish "user toggled the state" from "selectedElement
  // just changed". Without this, the state effect overwrites the fresh
  // values from the selection effect with stale originalValues.
  const lastStateContextRef = useRef<{ element: Element | null; state: ElementState } | null>(
    null
  );

  const [values, setValues] = useState<Record<string, string>>({});
  const [originalValues, setOriginalValues] = useState<Record<string, string>>({});
  const [textKind, setTextKind] = useState<TextEditKind>('none');
  const [textValue, setTextValue] = useState('');
  const [originalText, setOriginalText] = useState('');
  // Pending changes are keyed by (element, state). Switching layers preserves
  // edits across elements; switching the pseudo-state on a layer preserves
  // each state's edits so hover changes don't bleed into the normal-state
  // payload. The badge sums across every (element, state) bucket; Apply
  // dispatches one payload per bucket.
  const [pendingByElement, setPendingByElement] = useState<
    Map<Element, Map<ElementState, StyleChange[]>>
  >(() => new Map());
  const [canUndo, setCanUndo] = useState(false);
  const pendingRef = useRef(pendingByElement);
  pendingRef.current = pendingByElement;

  const captureFrame = useCallback((): HistoryFrame => {
    const elements = Array.from(touchedRef.current);
    const kind = textKind;
    return {
      inline: captureInlineStyles(elements, [...STYLE_PROP_KEYS]),
      text: kind !== 'none' ? elements.map((el) => captureTextSnapshot(el, kind)) : [],
    };
  }, [textKind]);

  const pushUndo = useCallback((revert?: () => void) => {
    undoStackRef.current.push({ ...captureFrame(), revert });
    if (undoStackRef.current.length > MAX_UNDO) {
      undoStackRef.current.shift();
    }
    setCanUndo(undoStackRef.current.length > 0);
  }, [captureFrame]);

  const syncTargets = useCallback(
    (reapplyPending: boolean) => {
      if (!selectedElement) return;

      const prevTouched = Array.from(touchedRef.current);
      restoreInlineStyles(initialInlineRef.current.filter((s) => prevTouched.includes(s.element)));
      for (const snap of initialTextRef.current) {
        if (prevTouched.includes(snap.element)) restoreTextSnapshot(snap);
      }

      const targets = getPreviewTargets(selectedElement, targetScope);
      targetsRef.current = targets;
      touchedRef.current = new Set(targets);

      // Expanding scope (e.g. this-instance → all-instances) pulls in elements
      // the selection effect never snapshotted. Capture their clean initial
      // styles (and text) now — after the restore above, before pending is
      // re-applied — so reset/revert/state-switch can return them to baseline.
      // Without this the extra instances keep their overrides forever.
      const known = new Set(initialInlineRef.current.map((s) => s.element));
      const fresh = targets.filter((el) => !known.has(el));
      if (fresh.length > 0) {
        initialInlineRef.current = [
          ...initialInlineRef.current,
          ...captureInlineStyles(fresh, [...STYLE_PROP_KEYS]),
        ];
        if (textKind !== 'none') {
          const kind = textKind;
          initialTextRef.current = [
            ...initialTextRef.current,
            ...fresh.map((el) => captureTextSnapshot(el, kind)),
          ];
        }
      }

      clearTailwindStatePreview(prevTouched);
      applyTailwindStatePreview(targets, elementState);

      const currentPending = selectedElement
        ? (pendingByElement.get(selectedElement)?.get(elementState) ?? [])
        : [];
      if (reapplyPending && currentPending.length > 0) {
        for (const change of currentPending) {
          if (change.property === 'textContent' || change.property === 'value') {
            for (const el of targets) {
              setEditableTextPreview(el, change.property as TextEditKind, change.newValue);
            }
          } else {
            for (const el of targets) {
              el.style.setProperty(change.property, change.newValue);
            }
          }
        }
      }
    },
    [selectedElement, targetScope, elementState, pendingByElement, textKind]
  );

  useEffect(() => {
    if (!selectedElement) {
      targetsRef.current = [];
      touchedRef.current = new Set();
      initialInlineRef.current = [];
      initialTextRef.current = [];
      undoStackRef.current = withoutStyleFrames(undoStackRef.current);
      setValues({});
      setOriginalValues({});
      setTextKind('none');
      setTextValue('');
      setOriginalText('');
      setPendingByElement(new Map());
      setCanUndo(undoStackRef.current.length > 0);
      return;
    }

    const targets = getPreviewTargets(selectedElement, targetScope);
    targetsRef.current = targets;
    touchedRef.current = new Set(targets);
    const kept = pendingByElement.size > 0 ? initialInlineRef.current : [];
    const known = new Set(kept.map((s) => s.element));
    const fresh = targets.filter((el) => !known.has(el));
    initialInlineRef.current = [...kept, ...captureInlineStyles(fresh, [...STYLE_PROP_KEYS])];
    undoStackRef.current = withoutStyleFrames(undoStackRef.current);
    setCanUndo(undoStackRef.current.length > 0);

    restoreInlineStyles(kept.filter((s) => targets.includes(s.element)));
    const styles = getRelevantComputedStyles(selectedElement);
    const pendingStates = pendingByElement.get(selectedElement);
    const previewed: Record<string, string> = {};
    for (const change of pendingStates?.get(elementState) ?? []) {
      if (change.property !== 'textContent' && change.property !== 'value') {
        previewed[change.property] = change.newValue;
      }
    }
    setValues({ ...styles, ...previewed });
    setOriginalValues(styles);

    const textInfo = getEditableTextInfo(selectedElement);
    const pendingText = [...(pendingStates?.values() ?? [])]
      .flat()
      .find((change) => change.property === textInfo.kind);
    setTextKind(textInfo.kind);
    setTextValue(textInfo.value);
    setOriginalText(pendingText?.oldValue ?? textInfo.value);
    const textKindAtSelect = textInfo.kind;
    const keptText = pendingByElement.size > 0 ? initialTextRef.current : [];
    const knownText = new Set(keptText.map((s) => s.element));
    initialTextRef.current = [
      ...keptText,
      ...(textKindAtSelect !== 'none'
        ? targets
            .filter((el) => !knownText.has(el))
            .map((el) => captureTextSnapshot(el, textKindAtSelect))
        : []),
    ];

    // Intentionally NOT clearing pendingByElement on element switch — pending
    // edits on other elements stay tracked so the badge accumulates across
    // layers and switching back restores in-progress work.
    applyTailwindStatePreview(targets, elementState);

    return () => clearTailwindStatePreview(targets);
  }, [selectedElement]);

  useEffect(() => {
    if (!selectedElement) return;
    syncTargets(true);
  }, [targetScope]);

  useEffect(() => {
    if (!selectedElement) return;
    const targets = getPreviewTargets(selectedElement, targetScope);
    targetsRef.current = targets;

    // Drop the previous state's inline preview (so hover edits don't bleed
    // into the normal-state DOM when the user toggles back), then re-apply
    // whatever the new state has pending. Normal-state pending becomes the
    // resting inline preview; hover/focus/etc. pending shows the element as
    // though it's in that state while editing.
    restoreInlineStyles(
      initialInlineRef.current.filter((s) => targets.includes(s.element))
    );

    // Read the resting baseline AFTER the revert but BEFORE we apply any
    // state overlay, so the panel display starts from real computed styles
    // for the current element (avoids stale-originalValues races).
    const baseline = getRelevantComputedStyles(selectedElement);

    // Pull `:state` rule declarations from the page's stylesheets so the
    // user sees the element rendered as if in that state, and so the panel
    // reflects e.g. an existing `:hover { background: red }` before they
    // even start editing.
    const stateRules =
      elementState === 'normal'
        ? {}
        : readStateRuleDeclarations(selectedElement, elementState);
    const overlaid: Array<[HTMLElement, string, string]> = [];
    for (const [prop, val] of Object.entries(stateRules)) {
      for (const el of targets) {
        overlaid.push([el, prop, el.style.getPropertyValue(prop)]);
        el.style.setProperty(prop, val);
      }
    }

    const pendingForState =
      pendingByElement.get(selectedElement)?.get(elementState) ?? [];
    for (const change of pendingForState) {
      if (change.property === 'textContent' || change.property === 'value') continue;
      for (const el of targets) {
        el.style.setProperty(change.property, change.newValue);
      }
    }

    // Reset panel values when the user toggled state on the same element,
    // OR when they switched to a different element while a non-normal state
    // is active (so the new element's :state styling shows up). On a fresh
    // selection in normal state, defer to the selection effect's setValues
    // so it isn't fighting with this one.
    const ctx = lastStateContextRef.current;
    const stateChanged =
      ctx !== null && ctx.element === selectedElement && ctx.state !== elementState;
    const elementChangedInNonNormal =
      ctx !== null && ctx.element !== selectedElement && elementState !== 'normal';
    if (stateChanged || elementChangedInNonNormal) {
      const nextValues: Record<string, string> = { ...baseline, ...stateRules };
      for (const change of pendingForState) {
        if (change.property === 'textContent' || change.property === 'value') continue;
        nextValues[change.property] = change.newValue;
      }
      setValues(nextValues);
    }
    lastStateContextRef.current = { element: selectedElement, state: elementState };

    clearTailwindStatePreview(Array.from(touchedRef.current));
    applyTailwindStatePreview(targets, elementState);
    touchedRef.current = new Set(targets);

    if (elementState === 'normal') return;
    return () => {
      restoreInlineStyles(initialInlineRef.current.filter((s) => targets.includes(s.element)));
      for (const [el, prop, prior] of overlaid) {
        if (prior) el.style.setProperty(prop, prior);
        else el.style.removeProperty(prop);
      }
      for (const change of pendingRef.current.get(selectedElement)?.get('normal') ?? []) {
        if (change.property === 'textContent' || change.property === 'value') continue;
        for (const el of targets) el.style.setProperty(change.property, change.newValue);
      }
    };
    // pendingByElement intentionally omitted — updateProperty applies new
    // edits inline directly, so re-running this effect on every keystroke
    // would just flicker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elementState, selectedElement, targetScope]);

  const upsertChange = useCallback(
    (property: string, oldValue: string, newValue: string) => {
      if (!selectedElement) return;
      setPendingByElement((prev) => {
        const next = new Map(prev);
        const stateMap = new Map(next.get(selectedElement) ?? new Map<ElementState, StyleChange[]>());
        const existing = stateMap.get(elementState) ?? [];
        const filtered = existing.filter((c) => c.property !== property);
        if (newValue === oldValue) {
          if (filtered.length === 0) stateMap.delete(elementState);
          else stateMap.set(elementState, filtered);
        } else {
          stateMap.set(elementState, [...filtered, { property, oldValue, newValue }]);
        }
        if (stateMap.size === 0) next.delete(selectedElement);
        else next.set(selectedElement, stateMap);
        return next;
      });
    },
    [selectedElement, elementState]
  );

  const updateProperties = useCallback(
    (changes: Record<string, string>) => {
      if (!selectedElement) return;

      const batch: Record<string, string> = { ...changes };
      if (
        batch['border-width'] !== undefined &&
        !('border-style' in batch) &&
        (values['border-style'] ?? 'none') === 'none' &&
        hasPositiveBorderWidth(batch['border-width'])
      ) {
        batch['border-style'] = 'solid';
      }

      pushUndo();
      setValues((prev) => ({ ...prev, ...batch }));
      for (const [prop, val] of Object.entries(batch)) {
        const oldValue = originalValues[prop] ?? '';
        for (const el of targetsRef.current) {
          el.style.setProperty(prop, val);
          touchedRef.current.add(el);
        }
        upsertChange(prop, oldValue, val);
      }
    },
    [selectedElement, originalValues, values, pushUndo, upsertChange]
  );

  const updateProperty = useCallback(
    (property: string, newValue: string) => {
      updateProperties({ [property]: newValue });
    },
    [updateProperties]
  );

  const updateText = useCallback(
    (newValue: string) => {
      if (!selectedElement || textKind === 'none') return;
      pushUndo();
      setTextValue(newValue);
      for (const el of targetsRef.current) {
        setEditableTextPreview(el, textKind, newValue);
        touchedRef.current.add(el);
      }
      upsertChange(textKind, originalText, newValue);
    },
    [selectedElement, textKind, originalText, pushUndo, upsertChange]
  );

  const undo = useCallback(() => {
    const frame = undoStackRef.current.pop();
    if (!frame) return;
    restoreInlineStyles(frame.inline);
    for (const snap of frame.text) restoreTextSnapshot(snap);
    frame.revert?.();
    setCanUndo(undoStackRef.current.length > 0);

    if (selectedElement) {
      setValues(getRelevantComputedStyles(selectedElement));
      const textInfo = getEditableTextInfo(selectedElement);
      if (textInfo.kind !== 'none') setTextValue(textInfo.value);
    }
  }, [selectedElement]);

  const revertPreviews = useCallback(() => {
    restoreInlineStyles(initialInlineRef.current);
    for (const snap of initialTextRef.current) restoreTextSnapshot(snap);
    const current = (s: { element: HTMLElement }) => targetsRef.current.includes(s.element);
    initialInlineRef.current = initialInlineRef.current.filter(current);
    initialTextRef.current = initialTextRef.current.filter(current);
  }, []);

  const reset = useCallback(() => {
    revertPreviews();
    undoStackRef.current = [];
    setCanUndo(false);
    setPendingByElement(new Map());
    if (selectedElement) {
      setValues(getRelevantComputedStyles(selectedElement));
      const textInfo = getEditableTextInfo(selectedElement);
      setTextValue(textInfo.value);
    }
  }, [selectedElement, revertPreviews]);

  const clearPreviews = useCallback(() => {
    revertPreviews();
    clearTailwindStatePreview(Array.from(touchedRef.current));
    undoStackRef.current = [];
    setCanUndo(false);
    setPendingByElement(new Map());
    if (selectedElement) {
      setValues(getRelevantComputedStyles(selectedElement));
      const textInfo = getEditableTextInfo(selectedElement);
      if (textInfo.kind !== 'none') setTextValue(textInfo.value);
    }
  }, [revertPreviews, selectedElement]);

  const currentPending = selectedElement
    ? (pendingByElement.get(selectedElement)?.get(elementState) ?? [])
    : [];

  let totalPendingCount = 0;
  for (const stateMap of pendingByElement.values()) {
    for (const arr of stateMap.values()) totalPendingCount += arr.length;
  }

  const clearAllPending = useCallback(() => {
    setPendingByElement(new Map());
  }, []);

  return {
    values,
    textKind,
    textValue,
    pendingChanges: currentPending,
    pendingByElement,
    totalPendingCount,
    clearAllPending,
    canUndo,
    pushUndo,
    updateProperty,
    updateProperties,
    updateText,
    undo,
    reset,
    clearPreviews,
    revertPreviews,
  };
}
