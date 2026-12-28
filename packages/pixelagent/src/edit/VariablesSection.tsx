import { useState } from 'react';
import { readElementVariables, type ElementVariable } from '@pixelagent/shared';
import { EditSection } from './EditSection';
import { parseLength } from './propertyControls';
import { useScrub } from './useScrub';

const FINE_UNITS = new Set(['', 'em', 'rem', 's']);

interface VariablesSectionProps {
  selectedElement: Element;
  onChange: (variable: ElementVariable, value: string) => void;
}

export function VariablesSection({ selectedElement, onChange }: VariablesSectionProps) {
  const [variables, setVariables] = useState(() => readElementVariables(selectedElement));

  const change = (variable: ElementVariable, value: string) => {
    onChange(variable, value);
    setVariables((prev) => prev.map((v) => (v.name === variable.name ? { ...v, value } : v)));
  };

  return (
    <EditSection title="Variables" active>
      {variables.length === 0 ? (
        <p className="pa-edit-inline-hint">This element reads no CSS variables.</p>
      ) : null}
      {variables.map((variable) => (
        <VariableField key={variable.name} variable={variable} onChange={change} />
      ))}
    </EditSection>
  );
}

function VariableField({
  variable,
  onChange,
}: {
  variable: ElementVariable;
  onChange: (variable: ElementVariable, value: string) => void;
}) {
  const length = parseLength(variable.value);
  const step = length && FINE_UNITS.has(length.unit) ? 0.05 : 1;
  const scrub = useScrub({
    getValue: () => length?.num ?? null,
    step,
    onChange: (next) => onChange(variable, `${Math.round(next * 100) / 100}${length?.unit ?? ''}`),
  });
  const where =
    variable.ruleSelector ??
    `inline style on <${variable.owner.tagName.toLowerCase()}>, likely set from script`;

  return (
    <div className="pa-motion-row">
      <p
        className={`pa-edit-inline-hint${length ? ' pa-scrub-label' : ''}${scrub.scrubbing ? ' pa-scrub-label--active' : ''}`}
        data-hint={length ? `Drag to adjust · defined in ${where}` : `Defined in ${where}`}
        {...(length ? scrub.handleProps : {})}
      >
        {variable.name}
      </p>
      <input
        className="pa-input"
        type="text"
        value={variable.value}
        onChange={(e) => onChange(variable, e.target.value)}
        aria-label={variable.name}
        spellCheck={false}
      />
      {variable.ruleSelector ? null : (
        <p className="pa-edit-inline-hint">Set inline, likely from script. Apply cannot write it.</p>
      )}
    </div>
  );
}
