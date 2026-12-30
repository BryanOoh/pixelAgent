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
  INSTANCE_ONLY_PROPERTIES,
  readStateRuleDeclarations,
  restoreInlineStyles,
  restoreTextSnapshot,
  setEditableTextPreview,
  type ElementVariable,
  pinnedRuleSelector,
  type InlineStyleSnapshot,
  type TextEditKind,
  type TextSnapshot,
} from '@pixelagent/shared';
import { MATCH_EXTRA_PROPERTIES } from './matchDesign.js';
import { fitSpanPreview } from './gridResize.js';
import { isMotionProperty, MOTION_PROPERTIES } from './motion.js';
import { hasPositiveBorderWidth } from './propertyControls.js';

const MAX_UNDO = 50;

const STYLE_PROP_KEYS = [
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-decoration',
  'color',
  'background-color',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'width',
  'height',
  'min-height',
  'max-width',
  'flex-basis',
  'flex-grow',
  'gap',
  'row-gap',
  'column-gap',
  'display',
  'border-width',
  'border-style',
  'border-color',
  'border-radius',
  'opacity',
  'grid-column',
  'grid-row',
  ...MOTION_PROPERTIES,
  'object-position',
  'background-position',
  ...MATCH_EXTRA_PROPERTIES,
] as const;

type PendingByElement = Map<Element, Map<ElementState, StyleChange[]>>;

function targetsOf(property: string, selected: Element, targets: HTMLElement[]): HTMLElement[] {
  return INSTANCE_ONLY_PROPERTIES.has(property) ? [selected as HTMLElement] : targets;
}

/** Longhands the page overlay writes; the panel's fields show their shorthand. */
const LONGHANDS: Record<string, string[]> = {
  padding: ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'],
  margin: ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'],
  gap: ['row-gap', 'column-gap'],
};

function shorthandOf(property: string): string | undefined {
  return Object.keys(LONGHANDS).find((shorthand) => LONGHANDS[shorthand].includes(property));
}

interface HistoryFrame {
  inline: InlineStyleSnapshot[];
  text: TextSnapshot[];
  /** The pending changes before this step. Left out once the frame outlives its selection. */
  pending?: PendingByElement;
  /** Undoes a change that is not an inline style or text, e.g. a reorder. */
  revert?: () => void;
}

/** The size on the page of an element no edit sets one on: other edits, like a grid span, change it. */
function unsetSize(element: HTMLElement): Record<string, string> {
  const computed = getComputedStyle(element);
  return Object.fromEntries(
    ['width', 'height']
      .filter((property) => !element.style.getPropertyValue(property))
      .map((property) => [property, computed.getPropertyValue(property)])
  );
}

/** A reorder outlives the selection it was made under; style and text frames belong to that selection. */
function withoutStyleFrames(frames: HistoryFrame[]): HistoryFrame[] {
  return frames.flatMap((frame) => (frame.revert ? [{ inline: [], text: [], revert: frame.revert }] : []));
}

/** What a version that is not on the page needs to come back exactly as it was left. */
/**
 * Changes kept outside this hook that belong to a version as well, such as
 * edits to three.js objects. Its functions read live state, so they can be
 * called in the render that changed it.
 */
export interface VersionCompanion {
  /** Takes the changes off the page and returns them. */
  stash: () => unknown;
  /** Puts stashed changes back on the page. */
  show: (stashed: unknown) => void;
  /** How many changes, in a stash or, without one, on the page. */
  count: (stashed?: unknown) => number;
  /** One line per change, like `summarize`. */
  summary: (stashed?: unknown) => string[];
}

interface VersionStash {
  pending: PendingByElement;
  companion?: unknown;
  undo: HistoryFrame[];
  selected: Element | null;
  inline: InlineStyleSnapshot[];
  text: TextSnapshot[];
  variables: InlineStyleSnapshot[];
  putBack: () => void;
}

interface Version {
  id: number;
  /** Absent on the version that is on the page: its changes are the live pending ones. */
  stash?: VersionStash;
}

function countPending(pending: PendingByElement): number {
  let count = 0;
  for (const stateMap of pending.values()) {
    for (const changes of stateMap.values()) count += changes.length;
  }
  return count;
}

/** One line per change, newest first, to tell versions apart without showing them. */
function summarize(pending: PendingByElement): string[] {
  const lines: string[] = [];
  for (const stateMap of pending.values()) {
    for (const changes of stateMap.values()) {
      for (const { property, newValue } of changes) {
        const name = property === 'textContent' || property === 'value' ? 'text' : property;
        lines.unshift(`${name} ${newValue}`);
      }
    }
  }
  return lines;
}

export interface EditPreviewApi {
  clearPreviews: () => void;
  revertPreviews: () => void;
}

export function useEditPreview(
  selectedElement: Element | null,
  targetScope: TargetScope,
  elementState: ElementState,
  pinnedState: Exclude<ElementState, 'normal'> | null = null,
  companion?: { current: VersionCompanion | null }
) {
  const targetsRef = useRef<HTMLElement[]>([]);
  const touchedRef = useRef<Set<HTMLElement>>(new Set());
  const initialInlineRef = useRef<InlineStyleSnapshot[]>([]);
  const initialTextRef = useRef<TextSnapshot[]>([]);
  const undoStackRef = useRef<HistoryFrame[]>([]);
  const variableInlineRef = useRef<InlineStyleSnapshot[]>([]);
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
  const [pendingByElement, setPendingState] = useState<PendingByElement>(() => new Map());
  // Mirrors the state so two edits in one event, and the undo frame taken
  // between them, see each other's pending changes.
  const pendingRef = useRef(pendingByElement);
  const setPendingByElement = useCallback((next: PendingByElement) => {
    pendingRef.current = next;
    setPendingState(next);
  }, []);
  const [canUndo, setCanUndo] = useState(false);
  const [versions, setVersions] = useState<Version[]>([{ id: 1 }]);
  const [activeVersion, setActiveVersion] = useState(1);
  const [versionSwitch, setVersionSwitch] = useState(0);
  const [restores, setRestores] = useState(0);
  const seenVersionSwitchRef = useRef(0);
  const removedRef = useRef<{ version: Version; index: number } | null>(null);
  const [removedVersion, setRemovedVersion] = useState<number | null>(null);

  useEffect(() => {
    const refit = () => {
      for (const [element, states] of pendingRef.current) {
        fitSpanPreview(element as HTMLElement, states.get('normal') ?? []);
      }
    };
    window.addEventListener('resize', refit);
    return () => window.removeEventListener('resize', refit);
  }, []);

  const captureFrame = useCallback((): HistoryFrame => {
    const elements = Array.from(touchedRef.current);
    const kind = textKind;
    return {
      inline: captureInlineStyles(elements, [...STYLE_PROP_KEYS]),
      text: kind !== 'none' ? elements.map((el) => captureTextSnapshot(el, kind)) : [],
      pending: pendingRef.current,
    };
  }, [textKind]);

  // One press of the pointer is one undo step, however many changes the drag
  // makes: only its first change adds a frame. A native select is left out: its
  // menu can swallow the pointerup, which would leave the press open.
  const pressRef = useRef<'none' | 'pressed' | 'recorded'>('none');
  useEffect(() => {
    const press = (event: PointerEvent) => {
      if (!(event.target instanceof HTMLSelectElement)) pressRef.current = 'pressed';
    };
    const release = () => {
      pressRef.current = 'none';
    };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
    };
  }, []);

  const pushUndo = useCallback((revert?: () => void) => {
    if (pressRef.current === 'recorded') return;
    if (pressRef.current === 'pressed') pressRef.current = 'recorded';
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
            for (const el of targetsOf(change.property, selectedElement, targets)) {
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
      restoreInlineStyles(variableInlineRef.current.splice(0).reverse());
      targetsRef.current = [];
      touchedRef.current = new Set();
      if (pendingByElement.size === 0) {
        initialInlineRef.current = [];
        initialTextRef.current = [];
      }
      undoStackRef.current = withoutStyleFrames(undoStackRef.current);
      setValues({});
      setOriginalValues({});
      setTextKind('none');
      setTextValue('');
      setOriginalText('');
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
    const computed = getComputedStyle(selectedElement);
    const longhands = Object.fromEntries(
      Object.values(LONGHANDS)
        .flat()
        .map((property) => [property, computed.getPropertyValue(property)])
    );
    const pendingStates = pendingByElement.get(selectedElement);
    const previewed: Record<string, string> = {};
    for (const change of pendingStates?.get(elementState) ?? []) {
      if (change.property !== 'textContent' && change.property !== 'value') {
        previewed[change.property] = change.newValue;
      }
    }
    setValues({ ...styles, ...previewed });
    const extras = Object.fromEntries(
      MATCH_EXTRA_PROPERTIES.map((property) => [property, computed.getPropertyValue(property)])
    );
    setOriginalValues({
      'min-height': computed.minHeight,
      'max-width': computed.maxWidth,
      'flex-basis': computed.flexBasis,
      'flex-grow': computed.flexGrow,
      ...extras,
      ...longhands,
      ...styles,
    });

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

    const statePending = pendingByElement.get(selectedElement);
    const pendingTiming = [
      ...(elementState === 'normal' ? [] : (statePending?.get('normal') ?? [])),
      ...(statePending?.get(elementState) ?? []),
    ].filter((change) => isMotionProperty(change.property));
    for (const change of pendingTiming) {
      for (const el of targets) el.style.setProperty(change.property, change.newValue);
    }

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
      for (const el of targetsOf(change.property, selectedElement, targets)) {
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
    const versionSwitched = seenVersionSwitchRef.current !== versionSwitch;
    seenVersionSwitchRef.current = versionSwitch;
    if (stateChanged || elementChangedInNonNormal) {
      const nextValues: Record<string, string> = { ...baseline, ...stateRules };
      for (const change of pendingForState) {
        if (change.property === 'textContent' || change.property === 'value') continue;
        nextValues[change.property] = change.newValue;
      }
      setValues(nextValues);
    } else if (versionSwitched) {
      const nextValues = getRelevantComputedStyles(selectedElement);
      for (const change of pendingForState) {
        if (change.property === 'textContent' || change.property === 'value') continue;
        if (!change.newValue.includes('var(')) nextValues[change.property] = change.newValue;
      }
      setValues(nextValues);
      const textInfo = getEditableTextInfo(selectedElement);
      if (textInfo.kind !== 'none') setTextValue(textInfo.value);
    }
    if (pendingForState.length > 0) {
      setValues((prev) => ({ ...prev, ...unsetSize(selectedElement as HTMLElement) }));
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
  }, [elementState, selectedElement, targetScope, versionSwitch]);

  const upsertChange = useCallback(
    (property: string, oldValue: string, newValue: string) => {
      if (!selectedElement) return;
      const pinnedRule = pinnedState
        ? pinnedRuleSelector(selectedElement, pinnedState, property)
        : null;
      const next = new Map(pendingRef.current);
      const stateMap = new Map(next.get(selectedElement) ?? new Map<ElementState, StyleChange[]>());
      const existing = stateMap.get(elementState) ?? [];
      const ruleSelector =
        existing.find((c) => c.property === property)?.ruleSelector ?? pinnedRule;
      const filtered = existing.filter((c) => c.property !== property);
      if (newValue === oldValue) {
        if (filtered.length === 0) stateMap.delete(elementState);
        else stateMap.set(elementState, filtered);
      } else {
        stateMap.set(elementState, [
          ...filtered,
          { property, oldValue, newValue, ...(ruleSelector ? { ruleSelector } : {}) },
        ]);
      }
      if (stateMap.size === 0) next.delete(selectedElement);
      else next.set(selectedElement, stateMap);
      setPendingByElement(next);
    },
    [selectedElement, elementState, pinnedState, setPendingByElement]
  );

  const updateProperties = useCallback(
    (changes: Record<string, string>, recordUndo = true) => {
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

      if (recordUndo) pushUndo();
      for (const [prop, val] of Object.entries(batch)) {
        const oldValue = originalValues[prop] ?? '';
        for (const el of targetsOf(prop, selectedElement, targetsRef.current)) {
          el.style.setProperty(prop, val);
          touchedRef.current.add(el);
        }
        upsertChange(prop, oldValue, val);
        for (const longhand of LONGHANDS[prop] ?? []) upsertChange(longhand, '', '');
      }

      const shown = { ...batch };
      const computed = getComputedStyle(selectedElement);
      for (const [prop, val] of Object.entries(batch)) {
        const shorthand = shorthandOf(prop);
        if (shorthand) shown[shorthand] = computed.getPropertyValue(shorthand);
        else if (val.includes('var(')) shown[prop] = computed.getPropertyValue(prop) || val;
      }
      setValues((prev) => ({ ...prev, ...shown, ...unsetSize(selectedElement as HTMLElement) }));
    },
    [selectedElement, originalValues, values, pushUndo, upsertChange]
  );

  /** `updateProperties` for the selection, plus edits on other elements, in one undo step. */
  const updateElements = useCallback(
    (
      changes: Record<string, string>,
      others: Array<{ element: HTMLElement; changes: Record<string, string> }>
    ) => {
      if (!selectedElement) return;
      updateProperties(changes);

      const elements = others.map((other) => other.element);
      const keys = [...STYLE_PROP_KEYS];
      undoStackRef.current.at(-1)?.inline.push(...captureInlineStyles(elements, keys));
      const known = new Set(initialInlineRef.current.map((snapshot) => snapshot.element));
      initialInlineRef.current = [
        ...initialInlineRef.current,
        ...captureInlineStyles(
          elements.filter((element) => !known.has(element)),
          keys
        ),
      ];

      const edits = others.map(({ element, changes: next }) => {
        const computed = getComputedStyle(element);
        const list = Object.entries(next).map(([property, newValue]) => ({
          property,
          oldValue: computed.getPropertyValue(property),
          newValue,
        }));
        for (const { property, newValue } of list) element.style.setProperty(property, newValue);
        return { element, list };
      });

      const next = new Map(pendingRef.current);
      for (const { element, list } of edits) {
        const stateMap = new Map(next.get(element) ?? new Map<ElementState, StyleChange[]>());
        const existing = stateMap.get('normal') ?? [];
        const kept = existing.filter((c) => !list.some((edit) => edit.property === c.property));
        const merged = list.map((edit) => ({
          ...edit,
          oldValue: existing.find((c) => c.property === edit.property)?.oldValue ?? edit.oldValue,
        }));
        stateMap.set('normal', [...kept, ...merged]);
        next.set(element, stateMap);
      }
      setPendingByElement(next);
    },
    [selectedElement, updateProperties, setPendingByElement]
  );

  const updateProperty = useCallback(
    (property: string, newValue: string) => {
      updateProperties({ [property]: newValue });
    },
    [updateProperties]
  );

  const updateVariable = useCallback(
    (variable: ElementVariable, newValue: string) => {
      const { owner, name } = variable;
      const [before] = captureInlineStyles([owner], [name]);
      variableInlineRef.current.push(before);
      pushUndo(() => restoreInlineStyles([before]));
      owner.style.setProperty(name, newValue);
      const next = new Map(pendingRef.current);
      const stateMap = new Map(next.get(owner) ?? new Map<ElementState, StyleChange[]>());
      const existing = stateMap.get('normal') ?? [];
      const prior = existing.find((c) => c.property === name);
      const oldValue = prior?.oldValue ?? variable.value;
      const ruleSelector = prior ? prior.ruleSelector : (variable.ruleSelector ?? undefined);
      const rest = existing.filter((c) => c.property !== name);
      const changes =
        newValue === oldValue
          ? rest
          : [...rest, { property: name, oldValue, newValue, ...(ruleSelector ? { ruleSelector } : {}) }];
      if (changes.length === 0) stateMap.delete('normal');
      else stateMap.set('normal', changes);
      if (stateMap.size === 0) next.delete(owner);
      else next.set(owner, stateMap);
      setPendingByElement(next);
      if (selectedElement) setValues(getRelevantComputedStyles(selectedElement));
    },
    [selectedElement, pushUndo, setPendingByElement]
  );

  const refreshValues = useCallback(() => {
    if (!selectedElement) return;
    const styles = getRelevantComputedStyles(selectedElement);
    setValues(styles);
    setOriginalValues(styles);
  }, [selectedElement]);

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
    if (pressRef.current === 'recorded') pressRef.current = 'pressed';
    restoreInlineStyles(frame.inline);
    for (const snap of frame.text) restoreTextSnapshot(snap);
    frame.revert?.();
    if (frame.pending) setPendingByElement(frame.pending);
    setRestores((n) => n + 1);
    setCanUndo(undoStackRef.current.length > 0);

    if (selectedElement) {
      setValues(getRelevantComputedStyles(selectedElement));
      const textInfo = getEditableTextInfo(selectedElement);
      if (textInfo.kind !== 'none') setTextValue(textInfo.value);
    }
  }, [selectedElement]);

  /** Takes the previews off the page, except the changes in `keep`: those stay previewed and can still be reset. */
  const revertPreviews = useCallback(
    (keep: PendingByElement = new Map()) => {
      const keptProperties = new Map<HTMLElement, string[]>();
      for (const [element, states] of keep) {
        const properties = [...states.values()].flat().map((change) => change.property);
        for (const target of [element as HTMLElement, ...getPreviewTargets(element, targetScope)]) {
          keptProperties.set(target, properties);
        }
      }
      const keeps = (s: { element: HTMLElement }, property: string) =>
        keptProperties.get(s.element)?.includes(property) ?? false;
      const keptPreviews = [...keptProperties].flatMap(([element, properties]) =>
        captureInlineStyles([element], properties)
      );

      restoreInlineStyles([...variableInlineRef.current].reverse());
      restoreInlineStyles(initialInlineRef.current);
      for (const snap of initialTextRef.current) {
        if (!keeps(snap, snap.kind)) restoreTextSnapshot(snap);
      }
      restoreInlineStyles(keptPreviews);

      const stays = (s: { element: HTMLElement }) =>
        targetsRef.current.includes(s.element) || keptProperties.has(s.element);
      variableInlineRef.current = variableInlineRef.current.filter((s) =>
        Object.keys(s.properties).some((name) => keeps(s, name))
      );
      initialInlineRef.current = initialInlineRef.current.filter(stays);
      initialTextRef.current = initialTextRef.current.filter(stays);
    },
    [targetScope]
  );

  /** Takes every preview off the page without forgetting it; the returned function puts them back. */
  const peekOriginal = useCallback((): (() => void) => {
    const now = (snapshots: InlineStyleSnapshot[]) =>
      snapshots.flatMap((s) => captureInlineStyles([s.element], Object.keys(s.properties)));
    const variables = now(variableInlineRef.current);
    const inline = now(initialInlineRef.current);
    const text = initialTextRef.current.map((s) => captureTextSnapshot(s.element, s.kind));
    restoreInlineStyles([...variableInlineRef.current].reverse());
    restoreInlineStyles(initialInlineRef.current);
    for (const snap of initialTextRef.current) restoreTextSnapshot(snap);
    return () => {
      restoreInlineStyles(inline);
      restoreInlineStyles(variables);
      for (const snap of text) restoreTextSnapshot(snap);
    };
  }, []);

  /** Takes the version on the page off it, keeping what `showVersion` needs to bring it back. */
  const stashVersion = (): VersionStash => {
    if (selectedElement && elementState !== 'normal') {
      const targets = targetsRef.current;
      restoreInlineStyles(initialInlineRef.current.filter((s) => targets.includes(s.element)));
      for (const change of pendingRef.current.get(selectedElement)?.get('normal') ?? []) {
        if (change.property === 'textContent' || change.property === 'value') continue;
        for (const el of targetsOf(change.property, selectedElement, targets)) {
          el.style.setProperty(change.property, change.newValue);
        }
      }
    }
    const stash = {
      pending: pendingRef.current,
      companion: companion?.current?.stash(),
      undo: undoStackRef.current,
      selected: selectedElement,
      inline: initialInlineRef.current,
      text: initialTextRef.current,
      variables: variableInlineRef.current,
      putBack: peekOriginal(),
    };
    variableInlineRef.current = [];
    return stash;
  };

  const showVersion = (id: number, stash: VersionStash) => {
    const known = new Set(initialInlineRef.current.map((s) => s.element));
    initialInlineRef.current = [
      ...initialInlineRef.current,
      ...stash.inline.filter((s) => !known.has(s.element)),
    ];
    const knownText = new Set(initialTextRef.current.map((s) => s.element));
    initialTextRef.current = [
      ...initialTextRef.current,
      ...stash.text.filter((s) => !knownText.has(s.element)),
    ];
    variableInlineRef.current = stash.variables;
    stash.putBack();
    companion?.current?.show(stash.companion);
    undoStackRef.current =
      stash.selected === selectedElement ? stash.undo : withoutStyleFrames(stash.undo);
    setCanUndo(undoStackRef.current.length > 0);
    setPendingByElement(stash.pending);
    setActiveVersion(id);
    setVersionSwitch((n) => n + 1);
    setRestores((n) => n + 1);
  };

  /** Freezes the changes so far as the current version and carries on in a copy of it. */
  const addVersion = () => {
    const stash = stashVersion();
    stash.putBack();
    companion?.current?.show(stash.companion);
    variableInlineRef.current = [...stash.variables];
    undoStackRef.current = [];
    setCanUndo(false);
    const id = versions[versions.length - 1].id + 1;
    setVersions([...versions.map((v) => (v.id === activeVersion ? { id: v.id, stash } : v)), { id }]);
    setActiveVersion(id);
    removedRef.current = null;
    setRemovedVersion(null);
  };

  const selectVersion = (id: number) => {
    const next = versions.find((v) => v.id === id)?.stash;
    if (!next) return;
    const stash = stashVersion();
    showVersion(id, next);
    setVersions(
      versions.map((v) => (v.id === activeVersion ? { id: v.id, stash } : v.id === id ? { id } : v))
    );
  };

  const removeVersion = (id: number) => {
    if (versions.length < 2) return;
    const rest = versions.filter((v) => v.id !== id);
    const index = versions.findIndex((v) => v.id === id);
    setRemovedVersion(id);
    if (id !== activeVersion) {
      removedRef.current = { version: versions[index], index };
      setVersions(rest);
      return;
    }
    const next = versions[index - 1] ?? versions[index + 1];
    removedRef.current = { version: { id, stash: stashVersion() }, index };
    showVersion(next.id, next.stash!);
    setVersions(rest.map((v) => (v.id === next.id ? { id: v.id } : v)));
  };

  /** Puts the last deleted version back in its place, without showing it. */
  const restoreVersion = () => {
    const removed = removedRef.current;
    if (!removed) return;
    setVersions([...versions.slice(0, removed.index), removed.version, ...versions.slice(removed.index)]);
    removedRef.current = null;
    setRemovedVersion(null);
  };

  const dropVersions = useCallback(() => {
    setVersions([{ id: 1 }]);
    setActiveVersion(1);
    removedRef.current = null;
    setRemovedVersion(null);
  }, []);

  const reset = useCallback(() => {
    revertPreviews();
    undoStackRef.current = [];
    setCanUndo(false);
    setPendingByElement(new Map());
    setRestores((n) => n + 1);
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
    setRestores((n) => n + 1);
    dropVersions();
    if (selectedElement) {
      setValues(getRelevantComputedStyles(selectedElement));
      const textInfo = getEditableTextInfo(selectedElement);
      if (textInfo.kind !== 'none') setTextValue(textInfo.value);
    }
  }, [revertPreviews, selectedElement, dropVersions]);

  const currentPending = selectedElement
    ? (pendingByElement.get(selectedElement)?.get(elementState) ?? [])
    : [];

  const totalPendingCount = countPending(pendingByElement);

  const canReset =
    currentPending.length > 0 ||
    [...pendingByElement].some(([element, states]) => {
      const changes = [...states.values()].flat();
      return (
        (changes.length > 0 &&
          initialInlineRef.current.some((snapshot) => snapshot.element === element)) ||
        variableInlineRef.current.some(
          (snapshot) =>
            snapshot.element === element &&
            changes.some((change) => change.property in snapshot.properties)
        )
      );
    });

  const clearAllPending = useCallback(
    (keep: PendingByElement = new Map()) => {
      setPendingByElement(keep);
      dropVersions();
    },
    [dropVersions]
  );

  return {
    values,
    textKind,
    textValue,
    pendingChanges: currentPending,
    pendingByElement,
    totalPendingCount,
    /** Goes up when Undo, Reset or a version switch puts earlier values back on the page. */
    restores,
    clearAllPending,
    canUndo,
    canReset,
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
    versions: versions.map((v) => ({
      id: v.id,
      count:
        (v.stash ? countPending(v.stash.pending) : totalPendingCount) +
        (companion?.current?.count(v.stash?.companion) ?? 0),
      summary: [
        ...(companion?.current?.summary(v.stash?.companion) ?? []),
        ...summarize(v.stash ? v.stash.pending : pendingByElement),
      ],
    })),
    activeVersion,
    addVersion,
    selectVersion,
    removeVersion,
    removedVersion,
    restoreVersion,
  };
}
