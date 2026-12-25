import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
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
import {
  IconApply,
  IconBorder,
  IconContent,
  IconFill,
  IconLayout,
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

  const [activeSection, setActiveSection] = useState<EditSectionId | null>(null);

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

  const flyoutSide = (position?.x ?? Infinity) < FLYOUT_WIDTH + 24 ? 'right' : 'left';

  return (
    <>
      <div className="pa-edit-outlines">
        <div className={reorder.pressedItem ? 'pa-outline-receded' : undefined}>
          <ElementOverlay
            element={targetScope === 'all-instances' && !handoff ? null : hoveredElement}
            selected={selectedElement}
            multiSelected={scopeMatchedElements}
            primarySelected={selectedElement}
            layoutVersion={reorder.layoutVersion}
            primaryAction={
              reorder.canReorder ? (
                <button
                  type="button"
                  className={`pa-reorder-handle ${reorder.isDragging ? 'pa-reorder-handle--dragging' : ''}`}
                  aria-label="Drag to reorder"
                  title="Drag to reorder"
                  {...reorder.handleProps}
                >
                  <span className="pa-edit-panel-grip" aria-hidden="true">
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
                <span className="pa-edit-panel-grip" aria-hidden="true">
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
            layoutVersion={reorder.layoutVersion}
          />
        </div>
      ) : null}

      <div
        ref={panelRef}
        className={`pa-edit-panel-float ${isDragging ? 'pa-edit-panel-float--dragging' : ''}`}
        style={
          {
            ...style,
            '--pa-edit-flyout-max': `calc(100vh - ${(position?.y ?? 16) + 16}px)`,
          } as CSSProperties
        }
      >
        <GlassPanel variant="sheet" side="right" className="pa-edit-panel-glass pa-edit-rail-glass">
          <div className="pa-edit-rail">
            <button
              type="button"
              className="pa-edit-panel-drag"
              aria-label="Drag edit panel"
              title="Drag to move"
              {...dragHandleProps}
            >
              <span className="pa-edit-panel-grip" aria-hidden="true">
                <span /><span /><span /><span /><span /><span />
              </span>
            </button>

            {SECTIONS.filter(({ id }) => id !== 'content' || textKind !== 'none').map(
              ({ id, label, Icon }) => (
                <GlassButton
                  key={id}
                  variant="ghost"
                  className={`pa-edit-rail-btn ${activeSection === id ? 'pa-glass-btn--active' : ''}`}
                  aria-label={label}
                  aria-pressed={activeSection === id}
                  title={changedSections.has(id) ? `${label} (changed)` : label}
                  disabled={!selectedElement}
                  onClick={() => setActiveSection(activeSection === id ? null : id)}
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
              title="Undo"
              onClick={undo}
              disabled={!canUndo}
            >
              <IconUndo />
            </GlassButton>
            <GlassButton
              variant="ghost"
              className="pa-edit-rail-btn"
              aria-label="Reset"
              title="Reset"
              onClick={() => {
                reset();
                reorder.reset();
              }}
              disabled={pendingChanges.length === 0 && reorder.pending.length === 0}
            >
              <IconReset />
            </GlassButton>
            <GlassButton
              variant="glass-primary"
              className="pa-edit-rail-btn"
              aria-label={
                handoff
                  ? `Copy handoff (${totalPendingCount} pending change${totalPendingCount !== 1 ? 's' : ''})`
                  : `Apply ${totalPendingCount} pending change${totalPendingCount !== 1 ? 's' : ''}`
              }
              onClick={handleApply}
              disabled={totalPendingCount === 0}
              title={
                handoff
                  ? 'Copy handoff'
                  : source?.sourceFile
                  ? 'Apply'
                  : 'No source file — Apply copies selector + changes to clipboard'
              }
            >
              <IconApply />
              {totalPendingCount > 0 ? (
                <span className="pa-edit-rail-count" aria-hidden="true">
                  {totalPendingCount}
                </span>
              ) : null}
            </GlassButton>
          </div>
        </GlassPanel>

        {!selectedElement || activeSection ? (
          <GlassPanel
            variant="sheet"
            side="right"
            className={`pa-edit-panel-glass pa-edit-flyout pa-edit-flyout--${flyoutSide}`}
          >
            <div className="pa-edit-panel-inner">
              {!selectedElement || !activeSection ? (
                <p className="pa-edit-hint">Click an element to edit its text and styles.</p>
              ) : (
                <>
                  <div className="pa-edit-meta">
                    <code
                      className="pa-edit-meta-label"
                      title={`This instance: ${getCssSelector(selectedElement)}\nAll instances: ${scopeSelector}`}
                    >
                      {getElementDisplayLabel(selectedElement)}
                    </code>
                    {(source?.sourceFile || stylingSystem) && (
                      <span className="pa-edit-source">
                        {source?.sourceFile && (
                          <>
                            {source.sourceFile}
                            {source.lineNumber ? `:${source.lineNumber}` : ''}
                          </>
                        )}
                        {source?.sourceFile && stylingSystem ? ' · ' : ''}
                        {stylingSystem ?? ''}
                      </span>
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

        {applyStatus ? (
          <span
            role="status"
            className={`pa-edit-rail-status pa-edit-rail-status--${flyoutSide} pa-change-count ${
              /fail/i.test(applyStatus) ? 'pa-change-count--error' : 'pa-change-count--success'
            }`}
          >
            {applyStatus}
          </span>
        ) : null}
      </div>
    </>
  );
}
