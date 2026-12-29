import { useLayoutEffect, useState } from 'react';
import type {
  ElementState,
  ElementVariable,
  RootVariant,
  StyleChange,
  TargetScope,
  TextEditKind,
} from '@pixelagent/shared';
import { getCssSelector, readRootVariables, widthMedia } from '@pixelagent/shared';
import type { EditSectionId } from './editSectionDefaults.js';
import { ColorField } from './ColorField';
import { EditSection } from './EditSection';
import { FontFamilySelect } from './FontFamilySelect';
import { MotionSection } from './MotionSection';
import { VariablesSection } from './VariablesSection';
import { PropertyField } from './PropertyField';
import { SpacingField } from './SpacingField';
import { TextStylesPopover } from './TextStylesPopover';
import { ColorTokenPopover } from './ColorTokenPopover';
import { readTypographyPresets, type TypographyPreset } from './typographyPresets';
import { parseColorPresets, readColorPresets, type ColorPreset } from './colorPresets';
import { MultiSegmentedControl, SegmentedControl } from './SegmentedControl';
import {
  IconAlignCenter,
  IconAlignJustify,
  IconAlignLeft,
  IconAlignRight,
  IconLetterSpacing,
  IconLineHeight,
  IconStrikethrough,
} from './TypographyIcons';
import {
  hasTextDecoration,
  isBoldWeight,
  isItalicStyle,
  normalizeTextAlign,
  toggleBoldWeight,
  toggleItalicStyle,
  toggleTextDecoration,
  type TextAlignValue,
} from './styleUtils';

const BORDER_STYLE_OPTIONS = [
  'none',
  'solid',
  'dashed',
  'dotted',
  'double',
  'groove',
  'ridge',
  'inset',
  'outset',
] as const;

const DISPLAY_OPTIONS = [
  'block',
  'inline',
  'inline-block',
  'flex',
  'inline-flex',
  'grid',
  'inline-grid',
  'none',
  'contents',
] as const;

const FLEX_GRID_DISPLAYS = new Set(['flex', 'inline-flex', 'grid', 'inline-grid']);

export interface EditPropertiesPanelProps {
  selectedElement: Element;
  activeSection: EditSectionId;
  values: Record<string, string>;
  pendingChanges: StyleChange[];
  onPropertyChange: (property: string, value: string) => void;
  onApplyPreset: (changes: Record<string, string>) => void;
  textKind: TextEditKind;
  textValue: string;
  onTextChange: (value: string) => void;
  targetScope: TargetScope;
  onTargetScopeChange: (scope: TargetScope) => void;
  onlyMedia: string | undefined;
  onOnlyMediaChange: (media: string | undefined) => void;
  elementState: ElementState;
  onElementStateChange: (state: ElementState) => void;
  onSelectElement: (el: Element) => void;
  instanceCount: number;
  scopeHint?: string | null;
  stateHint?: string | null;
  /** Why Width and Height cannot be edited here; they are read-only while set. */
  sizeHint?: string | null;
  onVariableChange: (variable: ElementVariable, value: string) => void;
  pendingByElement: Map<Element, Map<ElementState, StyleChange[]>>;
  /** Goes up when Undo, Reset or a version switch puts earlier values back on the page. */
  restores: number;
  /** Label of the pinned state, e.g. "hover on a.link"; null when nothing is pinned. */
  pinLabel: string | null;
  onTogglePin: () => void;
  pin: { release: () => void; hold: () => void } | null;
  variants: RootVariant[];
  onVariantChange: (attr: string, value: string) => void;
  writeVariant: string;
  onWriteVariantChange: (attr: string) => void;
  widthHint?: string | null;
}

export function EditPropertiesPanel({
  selectedElement,
  activeSection,
  values,
  pendingChanges,
  onPropertyChange,
  onApplyPreset,
  textKind,
  textValue,
  onTextChange,
  targetScope,
  onTargetScopeChange,
  onlyMedia,
  onOnlyMediaChange,
  elementState,
  onElementStateChange,
  onSelectElement,
  instanceCount,
  scopeHint,
  stateHint,
  sizeHint,
  onVariableChange,
  pendingByElement,
  restores,
  pinLabel,
  onTogglePin,
  pin,
  variants,
  onVariantChange,
  writeVariant,
  onWriteVariantChange,
  widthHint,
}: EditPropertiesPanelProps) {
  // Type scale tokens are static per page — read the document's CSS custom
  // properties once when the panel mounts.
  const [typographyPresets] = useState<TypographyPreset[]>(() => readTypographyPresets());
  const [colorPresets, setColorPresets] = useState<ColorPreset[]>(() => readColorPresets());
  const [tokenVariables, setTokenVariables] = useState(
    () => new Map(readRootVariables(colorPresets.map((p) => p.varName)).map((v) => [v.name, v]))
  );
  useLayoutEffect(() => {
    if (restores === 0) return;
    const page = getComputedStyle(document.documentElement);
    setColorPresets((prev) =>
      prev.map((p) => ({ ...p, value: page.getPropertyValue(p.varName).trim() }))
    );
  }, [restores]);
  // A token made here has no value once Undo has taken it off the page.
  const shownPresets = colorPresets.filter((p) => p.value);
  const editToken = (preset: ColorPreset, value: string) => {
    const variable = tokenVariables.get(preset.varName);
    if (!variable) return;
    onVariableChange(variable, value);
    setColorPresets((prev) => prev.map((p) => (p.id === preset.id ? { ...p, value } : p)));
  };
  // Note: a new token goes into the rule that defines the first writable colour token; a project that splits tokens over several rules or files may want a choice.
  const tokenHome = tokenVariables.values().next().value;
  const createToken = tokenHome
    ? (name: string, value: string) => {
        const variable = { ...tokenHome, name, value: '' };
        onVariableChange(variable, value);
        setTokenVariables((prev) => new Map(prev).set(name, variable));
        setColorPresets((prev) => [...prev, ...parseColorPresets({ [name]: value })]);
      }
    : undefined;

  const applyTypographyPreset = (preset: TypographyPreset) => {
    const changes: Record<string, string> = { 'font-size': preset.fontSize };
    if (preset.lineHeight) changes['line-height'] = preset.lineHeight;
    if (preset.fontWeight) changes['font-weight'] = preset.fontWeight;
    onApplyPreset(changes);
  };

  const fontWeight = values['font-weight'] ?? '';
  const fontStyle = values['font-style'] ?? 'normal';
  // `normal` is the computed value for no tracking; as 0px the field can be scrubbed from it.
  const letterSpacing = (values['letter-spacing'] ?? '').replace(/^normal$/, '0px');
  const textDecoration = values['text-decoration'] ?? 'none';
  const textAlign = normalizeTextAlign(values['text-align'] ?? 'left');

  const displayValue = values.display?.trim() ?? '';
  const showDisplay = Boolean(displayValue);
  const showGap = FLEX_GRID_DISPLAYS.has(displayValue);
  const displayOptions: string[] = [...DISPLAY_OPTIONS];
  if (
    displayValue &&
    !DISPLAY_OPTIONS.includes(displayValue as (typeof DISPLAY_OPTIONS)[number])
  ) {
    displayOptions.push(displayValue);
  }
  const rawGap = values.gap?.trim() ?? '';
  const gapValue = rawGap === 'normal' || rawGap === '' ? '0px' : rawGap;
  const borderStyle = values['border-style'] ?? 'none';
  const borderStyleOptions: string[] = [...BORDER_STYLE_OPTIONS];
  if (
    borderStyle &&
    !BORDER_STYLE_OPTIONS.includes(borderStyle as (typeof BORDER_STYLE_OPTIONS)[number])
  ) {
    borderStyleOptions.push(borderStyle);
  }

  const sectionsResetKey = getCssSelector(selectedElement);
  const mediaChoice = onlyMedia ?? widthMedia();

  return (
    <div className="pa-edit-sections" key={sectionsResetKey}>
      <EditSection title="Targeting" active={activeSection === 'targeting'}>
        <div className="pa-field-grid">
          <label className="pa-field-stack">
            <span className="pa-edit-field-label">Scope</span>
            <select
              className="pa-select"
              value={targetScope}
              onChange={(e) => onTargetScopeChange(e.target.value as TargetScope)}
            >
              <option value="this-instance">This instance</option>
              <option value="all-instances" disabled={instanceCount <= 1}>
                All ({instanceCount})
              </option>
            </select>
          </label>
          <label className="pa-field-stack">
            <span className="pa-edit-field-label">State</span>
            <select
              className="pa-select"
              value={elementState}
              onChange={(e) => onElementStateChange(e.target.value as ElementState)}
            >
              <option value="normal">Normal</option>
              <option value="hover">Hover</option>
              <option value="focus">Focus</option>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
          </label>
          <label className="pa-field-stack pa-field-wide">
            <span className="pa-edit-field-label">Width</span>
            <select
              className="pa-select"
              value={onlyMedia ?? ''}
              onChange={(e) => onOnlyMediaChange(e.target.value || undefined)}
            >
              <option value="">Every width</option>
              <option value={mediaChoice}>
                {mediaChoice
                  .replace(/^\((?:min-width:|width >=)\s*/, '≥ ')
                  .replace(/^\(max-width:\s*/, '≤ ')
                  .replace(/\)$/, '')}{' '}
                only
              </option>
            </select>
          </label>
        </div>
        <details className="pa-targeting-advanced">
          <summary>
            Advanced
            {pinLabel ? <span> · pinned</span> : null}
            {writeVariant ? <span> · writes to a variant</span> : null}
          </summary>
          <div className="pa-targeting-advanced-body pa-field-grid">
            <div className="pa-field-stack pa-field-wide">
              <span className="pa-edit-field-label">Pin</span>
              <button type="button" className="pa-motion-replay" onClick={onTogglePin}>
                {pinLabel ? 'Unpin' : `Hold ${elementState === 'normal' ? 'hover' : elementState}`}
              </button>
            </div>
            {pinLabel ? (
              <p className="pa-edit-inline-hint pa-field-wide">
                Holding {pinLabel}. Select what it reveals; Replay in Motion runs it again.
              </p>
            ) : null}
            {variants.map((variant) => (
              <label key={variant.attr} className="pa-field-stack">
                <span className="pa-edit-field-label pa-targeting-variant-label" title={variant.attr}>
                  {variant.attr.replace(/^data-/, '')}
                </span>
                <select
                  className="pa-select"
                  value={variant.current ?? ''}
                  onChange={(e) => onVariantChange(variant.attr, e.target.value)}
                >
                  <option value="">(not set)</option>
                  {variant.current && !variant.values.includes(variant.current) ? (
                    <option value={variant.current}>{variant.current}</option>
                  ) : null}
                  {variant.values.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            {variants.some((v) => v.current) ? (
              <label className="pa-field-stack pa-field-wide">
                <span className="pa-edit-field-label">Write to</span>
                <select
                  className="pa-select"
                  value={writeVariant}
                  onChange={(e) => onWriteVariantChange(e.target.value)}
                >
                  <option value="">Base rule</option>
                  {variants
                    .filter((v) => v.current)
                    .map((v) => (
                      <option key={v.attr} value={v.attr}>
                        {v.attr.replace(/^data-/, '')}={v.current}
                      </option>
                    ))}
                </select>
              </label>
            ) : null}
            {writeVariant ? (
              <p className="pa-edit-inline-hint pa-field-wide">
                Edits to stylesheet classes are written under this variant only.
              </p>
            ) : null}
          </div>
        </details>
        {scopeHint ? <p className="pa-edit-inline-hint">{scopeHint}</p> : null}
        {widthHint ? <p className="pa-edit-inline-hint">{widthHint}</p> : null}
        {stateHint ? <p className="pa-edit-inline-hint">{stateHint}</p> : null}
      </EditSection>

      {textKind !== 'none' && (
        <EditSection title="Content" active={activeSection === 'content'}>
          <textarea
            className="pa-textarea pa-edit-text-input"
            aria-label="Text"
            value={textValue}
            onChange={(e) => onTextChange(e.target.value)}
            rows={2}
            placeholder="Edit visible text…"
          />
        </EditSection>
      )}
      {textKind === 'none' ? (
        <EditSection title="Content" active={activeSection === 'content'}>
          <p className="pa-edit-inline-hint">This element has no text to edit.</p>
        </EditSection>
      ) : null}

      <EditSection
        title="Typography"
        active={activeSection === 'typography'}
        headerAction={
          <TextStylesPopover
            presets={typographyPresets}
            fontSize={values['font-size'] ?? ''}
            lineHeight={values['line-height'] ?? ''}
            onApply={applyTypographyPreset}
          />
        }
      >
        <div className="pa-field-grid">
          <FontFamilySelect
            value={values['font-family'] ?? ''}
            onChange={(v) => onPropertyChange('font-family', v)}
          />
          <PropertyField
            property="font-weight"
            label="Weight"
            value={fontWeight}
            onChange={(v) => onPropertyChange('font-weight', v)}
          />
          <PropertyField
            property="font-size"
            label="Size"
            value={values['font-size'] ?? ''}
            onChange={(v) => onPropertyChange('font-size', v)}
          />
          <PropertyField
            property="line-height"
            label="Line height"
            icon={<IconLineHeight />}
            value={values['line-height'] ?? ''}
            onChange={(v) => onPropertyChange('line-height', v)}
          />
          <PropertyField
            property="letter-spacing"
            label="Letter spacing"
            icon={<IconLetterSpacing />}
            value={letterSpacing}
            onChange={(v) => onPropertyChange('letter-spacing', v)}
          />
          <div className="pa-field-stack">
            <span className="pa-edit-field-label">Alignment</span>
            <SegmentedControl<TextAlignValue>
              ariaLabel="Text align"
              value={textAlign}
              onChange={(v) => onPropertyChange('text-align', v)}
              options={[
                {
                  value: 'left',
                  title: 'Align left',
                  content: <IconAlignLeft className="pa-segmented-icon" />,
                },
                {
                  value: 'center',
                  title: 'Align center',
                  content: <IconAlignCenter className="pa-segmented-icon" />,
                },
                {
                  value: 'right',
                  title: 'Align right',
                  content: <IconAlignRight className="pa-segmented-icon" />,
                },
                {
                  value: 'justify',
                  title: 'Justify',
                  content: <IconAlignJustify className="pa-segmented-icon" />,
                },
              ]}
            />
          </div>
          <div className="pa-field-stack">
            <span className="pa-edit-field-label">Style</span>
            <MultiSegmentedControl
              ariaLabel="Text style"
              options={[
                {
                  id: 'bold',
                  title: 'Bold',
                  pressed: isBoldWeight(fontWeight),
                  content: <span className="pa-segmented-type pa-segmented-type--bold">B</span>,
                },
                {
                  id: 'italic',
                  title: 'Italic',
                  pressed: isItalicStyle(fontStyle),
                  content: <span className="pa-segmented-type pa-segmented-type--italic">I</span>,
                },
                {
                  id: 'underline',
                  title: 'Underline',
                  pressed: hasTextDecoration(textDecoration, 'underline'),
                  content: (
                    <span className="pa-segmented-type pa-segmented-type--underline">U</span>
                  ),
                },
                {
                  id: 'strikethrough',
                  title: 'Strikethrough',
                  pressed: hasTextDecoration(textDecoration, 'line-through'),
                  content: <IconStrikethrough className="pa-segmented-icon" />,
                },
              ]}
              onToggle={(id) => {
                if (id === 'bold') onPropertyChange('font-weight', toggleBoldWeight(fontWeight));
                else if (id === 'italic') onPropertyChange('font-style', toggleItalicStyle(fontStyle));
                else if (id === 'underline') {
                  onPropertyChange(
                    'text-decoration',
                    toggleTextDecoration(textDecoration, 'underline')
                  );
                } else if (id === 'strikethrough') {
                  onPropertyChange(
                    'text-decoration',
                    toggleTextDecoration(textDecoration, 'line-through')
                  );
                }
              }}
            />
          </div>
          <div className="pa-field-wide">
            <ColorField
              label="Color"
              value={values.color ?? ''}
              onChange={(v) => onPropertyChange('color', v)}
              labelAction={
                <ColorTokenPopover
                  title="Text color"
                  presets={shownPresets}
                  value={values.color ?? ''}
                  onApply={(v) => onPropertyChange('color', v)}
                  editable={tokenVariables}
                  onEdit={editToken}
                  onCreate={createToken}
                />
              }
            />
          </div>
        </div>
      </EditSection>

      <EditSection title="Layout" active={activeSection === 'layout'}>
        <div className="pa-field-grid">
          <PropertyField
            property="width"
            label="Width"
            disabled={!!sizeHint}
            value={values.width ?? ''}
            onChange={(v) => onPropertyChange('width', v)}
          />
          <PropertyField
            property="height"
            label="Height"
            disabled={!!sizeHint}
            value={values.height ?? ''}
            onChange={(v) => onPropertyChange('height', v)}
          />
          {sizeHint ? <p className="pa-edit-inline-hint pa-field-wide">{sizeHint}</p> : null}
          <SpacingField
            property="padding"
            label="Padding"
            value={values.padding ?? ''}
            onChange={(v) => onPropertyChange('padding', v)}
          />
          <SpacingField
            property="margin"
            label="Margin"
            value={values.margin ?? ''}
            onChange={(v) => onPropertyChange('margin', v)}
          />
          {showDisplay && (
            <label className="pa-field-stack">
              <span className="pa-edit-field-label">Display</span>
              <select
                className="pa-select"
                value={displayValue}
                onChange={(e) => onPropertyChange('display', e.target.value)}
              >
                {displayOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>
          )}
          {showGap && (
          <PropertyField
              property="gap"
              label="Gap"
              value={gapValue}
              onChange={(v) => onPropertyChange('gap', v)}
            />
          )}
        </div>
      </EditSection>

      <EditSection title="Fill" active={activeSection === 'fill'}>
        <div className="pa-field-grid">
          <ColorField
            label="Color"
            value={values['background-color'] ?? ''}
            onChange={(v) => onPropertyChange('background-color', v)}
            labelAction={
              <ColorTokenPopover
                title="Fill color"
                presets={shownPresets}
                value={values['background-color'] ?? ''}
                onApply={(v) => onPropertyChange('background-color', v)}
                editable={tokenVariables}
                onEdit={editToken}
                onCreate={createToken}
              />
            }
          />
          <PropertyField
            property="opacity"
            label="Opacity"
            value={values.opacity ?? ''}
            onChange={(v) => onPropertyChange('opacity', v)}
          />
        </div>
      </EditSection>

      <EditSection title="Border" active={activeSection === 'border'}>
        <div className="pa-field-grid">
          <label className="pa-field-stack">
            <span className="pa-edit-field-label">Style</span>
            <select
              className="pa-select"
              value={borderStyle}
              onChange={(e) => onPropertyChange('border-style', e.target.value)}
            >
              {borderStyleOptions.map((style) => (
                <option key={style} value={style}>
                  {style}
                </option>
              ))}
            </select>
          </label>
          <PropertyField
            property="border-width"
            label="Width"
            value={values['border-width'] ?? ''}
            onChange={(v) => onPropertyChange('border-width', v)}
          />
          <ColorField
            label="Color"
            value={values['border-color'] ?? ''}
            onChange={(v) => onPropertyChange('border-color', v)}
            labelAction={
              <ColorTokenPopover
                title="Border color"
                presets={shownPresets}
                value={values['border-color'] ?? ''}
                onApply={(v) => onPropertyChange('border-color', v)}
                editable={tokenVariables}
                onEdit={editToken}
                onCreate={createToken}
              />
            }
          />
          <PropertyField
            property="border-radius"
            label="Radius"
            value={values['border-radius'] ?? ''}
            onChange={(v) => onPropertyChange('border-radius', v)}
          />
        </div>
      </EditSection>

      {activeSection === 'motion' ? (
        <MotionSection
          selectedElement={selectedElement}
          values={values}
          pendingChanges={pendingChanges}
          onChange={onApplyPreset}
          targetScope={targetScope}
          elementState={elementState}
          onElementStateChange={onElementStateChange}
          onSelectElement={onSelectElement}
          pin={pin}
        />
      ) : null}

      {activeSection === 'variables' ? (
        <VariablesSection
          selectedElement={selectedElement}
          pendingByElement={pendingByElement}
          restores={restores}
          onChange={onVariableChange}
        />
      ) : null}
    </div>
  );
}
