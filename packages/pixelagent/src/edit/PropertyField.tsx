import { useState, type KeyboardEvent } from 'react';
import {
  formatLength,
  formatSliderValue,
  parseLength,
  parseOpacity,
  PROP_CONTROLS,
  sliderValueForProperty,
  stepForUnit,
  withDefaultUnit,
} from './propertyControls';
import { clamp, useScrub } from './useScrub';

interface PropertyFieldProps {
  property: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Inside a named section — smaller label, no extra uppercase row chrome. */
  compact?: boolean;
  /** Shows the value without letting it be typed or scrubbed. */
  disabled?: boolean;
}

export function PropertyField({
  property,
  label,
  value,
  onChange,
  compact = false,
  disabled = false,
}: PropertyFieldProps) {
  const config = PROP_CONTROLS[property] ?? { kind: 'text' as const };
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);

  const rowClass = compact ? 'pa-prop-row pa-prop-row--compact' : 'pa-prop-row';
  const labelClass = compact ? 'pa-edit-field-label' : 'pa-prop-label';

  const min = config.min ?? -Infinity;
  const max = config.max ?? Infinity;
  // Length values scrub in their own unit (px/%/em…); step adapts so unitless
  // line-height nudges by 0.1 while px nudges by 1.
  const isLength = config.kind === 'length';
  const step = isLength
    ? stepForUnit(parseLength(value)?.unit ?? '')
    : config.step ?? 1;

  const commit = (next: number) => {
    setDraft(null);
    onChange(
      isLength
        ? formatLength(value, next)
        : formatSliderValue(property, next, config)
    );
  };

  const scrub = useScrub({
    getValue: () => sliderValueForProperty(property, value, config),
    min,
    max,
    step,
    onChange: commit,
    pxPerStep: config.kind === 'opacity' ? 2 : 3,
  });

  if (config.kind === 'text') {
    return (
      <label className={rowClass}>
        <span className={labelClass}>{label}</span>
        <input
          className="pa-input"
          type="text"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
    );
  }

  const scrubbable = !disabled && sliderValueForProperty(property, value, config) !== null;

  const handleArrows = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const base = sliderValueForProperty(property, value, config);
    if (base === null) return;
    e.preventDefault();
    const dir = e.key === 'ArrowUp' ? 1 : -1;
    commit(clamp(base + dir * step, min, max));
  };

  // Opacity reads as a percentage at rest; while typing the raw value stays so
  // "0.5" is not rewritten under the cursor.
  const opacity = config.kind === 'opacity' && !focused ? parseOpacity(value) : null;
  const size = !focused && (property === 'width' || property === 'height');
  const rested = size ? value.replace(/^(\d+\.\d+)px$/, (_, n) => `${Math.round(n)}px`) : value;
  const shown = opacity === null ? rested : `${Math.round(opacity * 100)}%`;

  return (
    <div className={rowClass}>
      <span
        className={`${labelClass}${scrubbable ? ' pa-scrub-label' : ''}${scrub.scrubbing ? ' pa-scrub-label--active' : ''}`}
        data-hint={scrubbable ? 'Drag to adjust' : undefined}
        {...(scrubbable ? scrub.handleProps : {})}
      >
        {label}
      </span>
      <input
        className="pa-input pa-prop-scrub-value"
        type="text"
        value={draft ?? shown}
        onChange={(e) => {
          setDraft(e.target.value);
          onChange(withDefaultUnit(property, e.target.value, config));
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setDraft(null);
        }}
        onKeyDown={handleArrows}
        aria-label={`${label} value`}
        spellCheck={false}
        disabled={disabled}
      />
    </div>
  );
}
