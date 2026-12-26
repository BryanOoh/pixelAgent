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
import type { ElementState, StyleChange, TargetScope } from '@pixelagent/shared';
import {
  countElementInstances,
  detectStylingSystem,
  getCssSelector,
  getEditableTextInfo,
  getElementDisplayLabel,
  getPreviewTargets,
  getRelevantComputedStyles,
  getScopeSelector,
  readReactSource,
} from '@pixelagent/shared';
import { ElementOverlay } from '../annotate/ElementOverlay';
import { GlassButton, GlassPanel } from '../glass';
import { useDraggable } from '../hooks/useDraggable';
import { ElementLabel } from '../ui/ElementLabel';
import { MoveIcon } from '../ui/icons';
import {
  IconApply,
  IconBorder,
  IconContent,
  IconFile,
  IconFill,
  IconLayout,
  IconPointer,
  IconReset,
  IconTargeting,
  IconTypography,
  IconUndo,
} from './EditActionIcons';
import {
  getDefaultOpenSections,
  sectionForProperty,
  type EditSectionId,
} from './editSectionDefaults.js';
import { EditPropertiesPanel } from './EditPropertiesPanel';
import type { PendingReorder } from './reorder';
import type { EditPreviewApi } from './useEditPreview';
import { useEditPreview } from './useEditPreview';
import { handleTop, ItemOutline, labelTop } from './ItemOutline';
import { SpacingOverlay } from './SpacingOverlay';
import { useReorder } from './useReorder';

const SECTIONS: { id: EditSectionId; label: string; Icon: typeof IconUndo }[] = [
  { id: 'targeting', label: 'Targeting', Icon: IconTargeting },
  { id: 'content', label: 'Content', Icon: IconContent },
  { id: 'typography', label: 'Typography', Icon: IconTypography },
  { id: 'layout', label: 'Layout', Icon: IconLayout },
  { id: 'fill', label: 'Fill', Icon: IconFill },
  { id: 'border', label: 'Border', Icon: IconBorder },
];

const FLYOUT_WIDTH = 272;

interface EditPanelProps {
  selectedElement: Element | null;
  hoveredElement: Element | null;
  onSelectElement: (el: Element | null) => void;
  onHoverElement: (el: Element | null) => void;
  targetScope: TargetScope;
  onTargetScopeChange: (scope: TargetScope) => void;
  elementState: ElementState;
  onElementStateChange: (state: ElementState) => void;
  onApply: (
    pendingByElement: Map<Element, Map<ElementState, StyleChange[]>>,
    reorders: PendingReorder[]
  ) => Promise<{ applied: boolean; skipRevert?: boolean }>;
  applyStatus: string | null;
  isToolbarTarget: (target: EventTarget | null) => boolean;
  onPreviewApi?: (api: EditPreviewApi | null) => void;
  handoff?: boolean;
  onDeactivate: () => void;
}

export function EditPanel({
  selectedElement,
  hoveredElement,
  onSelectElement,
  onHoverElement,
  targetScope,
  onTargetScopeChange,
  elementState,
  onElementStateChange,
  onApply,
  applyStatus,
  isToolbarTarget,
  onPreviewApi,
  handoff,
  onDeactivate,
}: EditPanelProps) {
  const {
    values,
    textKind,
    textValue,
    pendingChanges,
    pendingByElement,
    totalPendingCount: stylePendingCount,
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
  } = useEditPreview(selectedElement, targetScope, elementState);

  const reorder = useReorder(selectedElement, !!handoff, pushUndo, onSelectElement);
  const totalPendingCount = stylePendingCount + reorder.pending.length;

  const { elementRef: panelRef, position, isDragging, style, dragHandleProps } = useDraggable({
    computeDefaultPosition: (rect) => ({
      x: window.innerWidth - rect.width - 16,
      y: 16,
    }),
  });

  const [activeSection, setActiveSection] = useState<EditSectionId | 'changes' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);
  // A flyout opened from the keyboard appears without its enter transition.
  const [openedByKey, setOpenedByKey] = useState(false);

  // Escape steps back one level: blur a field, close the flyout, clear the
  // selection, then leave Edit mode. The last two wait for nothing to be
  // pending, because clearing the selection drops unapplied changes; Escape
  // then says so instead. An open picker popover closes itself.
  // Digits 1-6 toggle the rail sections in order while an element is selected.
  const canExitWithEscape = !selectedElement && totalPendingCount === 0;
  const hasContent = textKind !== 'none';
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const field = e.target;
      const typing =
        field instanceof HTMLElement &&
        (field.matches('input, textarea, select') || field.isContentEditable);

      const section = SECTIONS[Number(e.key) - 1];
      if (section && selectedElement && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (section.id === 'content' && !hasContent) return;
        e.preventDefault();
        setOpenedByKey(true);
        setActiveSection((current) => (current === section.id ? null : section.id));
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
    hasContent,
    onDeactivate,
    onSelectElement,
    selectedElement,
    totalPendingCount,
  ]);

  // Open the most relevant section for the newly selected element so its
  // values are visible without a click. Read the DOM directly: `textKind` and
  // `values` from useEditPreview arrive a render late.
  useEffect(() => {
    if (!selectedElement) {
      setActiveSection(null);
      return;
    }
    const [first] = getDefaultOpenSections(
      selectedElement,
      getEditableTextInfo(selectedElement).kind,
      getRelevantComputedStyles(selectedElement)
    );
    setActiveSection(first);
  }, [selectedElement]);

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
      if (isToolbarTarget(e.target)) return;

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
    [isToolbarTarget, onHoverElement]
  );

  const handleClick = useCallback(
    (e: MouseEvent) => {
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
    [isToolbarTarget, onSelectElement]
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
    const result = await onApply(pendingByElement, reorder.pending);
    if (!result.applied) return;
    clearAllPending();
    // Runtime mode commits the inline preview as the final resting style,
    // so reverting would erase the applied edit. The file-patch path needs
    // the revert so the patched source/sidecar takes over rendering.
    if (!result.skipRevert) revertPreviews();
  };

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
  const changeGroups = [...pendingByElement].flatMap(([el, byState]) =>
    [...byState]
      .filter(([, changes]) => changes.length > 0)
      .map(([state, changes]) => ({ el, state, changes }))
  );
  const pendingLabel = `${totalPendingCount} pending change${totalPendingCount !== 1 ? 's' : ''}`;
  const status = applyStatus ?? notice;

  const flyoutSide = (position?.x ?? Infinity) < FLYOUT_WIDTH + 24 ? 'right' : 'left';

  // Drop the flyout below (or above) the selected element when it would sit on
  // top of it. ponytail: measured on select, section change and drag, not on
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
    const target = selectedElement.getBoundingClientRect();
    const covers =
      target.left < box.right &&
      target.right > box.left &&
      target.top < railY + box.height &&
      target.bottom > railY;
    const below = target.bottom + 12;
    const above = target.top - 40 - box.height;
    if (!covers) setFlyoutTop(0);
    else if (below + box.height <= window.innerHeight - 8) setFlyoutTop(below - railY);
    else if (above >= 8) setFlyoutTop(above - railY);
    else setFlyoutTop(0);
  }, [selectedElement, activeSection, railX, railY, flyoutSide, panelRef]);

  // Rail tooltips: a short wait on the first one, none while moving between
  // buttons, none for keyboard focus.
  const [tip, setTip] = useState<{ text: string; top: number } | null>(null);
  const tipTimer = useRef(0);
  const tipHiddenAt = useRef(0);
  const showTip = (target: EventTarget, wait: boolean) => {
    const button = target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null;
    const panel = panelRef.current;
    if (!button || !panel) return;
    const next = {
      text: button.dataset.tip ?? '',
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

  return (
    <>
      <div className="pa-edit-outlines">
        {selectedElement && !reorder.isDragging ? (
          <SpacingOverlay element={selectedElement} onChange={updateProperties} />
        ) : null}
        <div className={reorder.pressedItem ? 'pa-outline-receded' : undefined}>
          <ElementOverlay
            element={targetScope === 'all-instances' && !handoff ? null : hoveredElement}
            selected={selectedElement}
            multiSelected={scopeMatchedElements}
            primarySelected={selectedElement}
            outlineOnly
            primaryAction={
              reorder.canReorder ? (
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
              ) : null
            }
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

      {reorder.ghost ? (
        <div
          className={`pa-reorder-ghost ${reorder.ghost.isSettling ? 'pa-reorder-ghost--settling' : ''}`}
          style={reorder.ghost.style}
          ref={(el) => el?.replaceChildren(reorder.ghost!.canvas)}
        />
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
        className={`pa-edit-panel-float ${isDragging ? 'pa-edit-panel-float--dragging' : ''}`}
        style={
          {
            ...style,
            '--pa-edit-flyout-max': `calc(100vh - ${(position?.y ?? 16) + flyoutTop + 16}px)`,
            '--pa-edit-flyout-top': `${flyoutTop}px`,
          } as CSSProperties
        }
      >
        <GlassPanel variant="sheet" side="right" className="pa-edit-panel-glass pa-edit-rail-glass">
          <div
            className="pa-edit-rail"
            onPointerOver={(e: ReactPointerEvent) => showTip(e.target, true)}
            onPointerLeave={hideTip}
            onPointerDown={hideTip}
            onFocus={(e: FocusEvent) => {
              if (e.target.matches(':focus-visible')) showTip(e.target, false);
            }}
            onBlur={hideTip}
          >
            <button
              type="button"
              className="pa-edit-panel-drag"
              aria-label="Drag edit panel"
              data-tip="Drag to move"
              {...dragHandleProps}
            >
              <MoveIcon />
            </button>

            {SECTIONS.filter(({ id }) => id !== 'content' || textKind !== 'none').map(
              ({ id, label, Icon }) => (
                <GlassButton
                  key={id}
                  variant="ghost"
                  className={`pa-edit-rail-btn ${activeSection === id ? 'pa-glass-btn--active' : ''}`}
                  aria-label={label}
                  aria-pressed={activeSection === id}
                  data-tip={`${label}${changedSections.has(id) ? ' (changed)' : ''} · ${SECTIONS.findIndex((s) => s.id === id) + 1}`}
                  disabled={!selectedElement}
                  onClick={() => {
                    setOpenedByKey(false);
                    setActiveSection(activeSection === id ? null : id);
                  }}
                >
                  <Icon />
                  {changedSections.has(id) ? (
                    <span className="pa-edit-rail-dot" aria-hidden="true" />
                  ) : null}
                </GlassButton>
              )
            )}

            <span className="pa-edit-rail-divider" aria-hidden="true" />

            <GlassButton
              variant="ghost"
              className="pa-edit-rail-btn"
              aria-label="Undo"
              data-tip="Undo"
              onClick={undo}
              disabled={!canUndo}
            >
              <IconUndo />
            </GlassButton>
            <GlassButton
              variant="ghost"
              className="pa-edit-rail-btn"
              aria-label="Reset"
              data-tip="Reset"
              onClick={() => {
                reset();
                reorder.reset();
              }}
              disabled={pendingChanges.length === 0 && reorder.pending.length === 0}
            >
              <IconReset />
            </GlassButton>
            <span className="pa-edit-rail-apply">
              <GlassButton
                variant="glass-primary"
                className="pa-edit-rail-btn"
                aria-label={
                  handoff ? `Copy handoff (${pendingLabel})` : `Apply ${pendingLabel}`
                }
                onClick={handleApply}
                disabled={totalPendingCount === 0}
                data-tip={
                  handoff
                    ? 'Copy handoff'
                    : source?.sourceFile
                    ? 'Apply'
                    : 'No source file — Apply copies selector + changes to clipboard'
                }
              >
                <IconApply />
              </GlassButton>
              {totalPendingCount > 0 ? (
                <button
                  type="button"
                  className="pa-edit-rail-count"
                  aria-label={`Review ${pendingLabel}`}
                  aria-pressed={activeSection === 'changes'}
                  data-tip="Review changes"
                  onClick={() => {
                    setOpenedByKey(false);
                    setActiveSection(activeSection === 'changes' ? null : 'changes');
                  }}
                >
                  {totalPendingCount}
                </button>
              ) : null}
            </span>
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
                                <li key={c.property} className="pa-changes-row">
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
                  <GlassButton variant="glass-primary" className="pa-changes-apply" onClick={handleApply}>
                    {handoff ? 'Copy handoff' : `Apply ${totalPendingCount} change${totalPendingCount !== 1 ? 's' : ''}`}
                  </GlassButton>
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
                      onPropertyChange={updateProperty}
                      onApplyPreset={updateProperties}
                      textKind={textKind}
                      textValue={textValue}
                      onTextChange={updateText}
                      targetScope={targetScope}
                      onTargetScopeChange={onTargetScopeChange}
                      elementState={elementState}
                      onElementStateChange={onElementStateChange}
                      instanceCount={instanceCount}
                      scopeHint={scopeHint}
                      stateHint={stateHint}
                    />
                  </div>
                </>
              )}
            </div>
          </GlassPanel>
        ) : null}

        {tip ? (
          <span
            className={`pa-edit-rail-tip pa-edit-rail-tip--${flyoutSide}`}
            style={{ top: tip.top }}
            aria-hidden="true"
          >
            {tip.text}
          </span>
        ) : null}

        {status ? (
          <span
            role="status"
            className={`pa-edit-rail-status pa-edit-rail-status--${flyoutSide} pa-change-count ${
              !applyStatus
                ? ''
                : /fail/i.test(applyStatus)
                  ? 'pa-change-count--error'
                  : 'pa-change-count--success'
            }`}
          >
            {status}
          </span>
        ) : null}
      </div>
    </>
  );
}
