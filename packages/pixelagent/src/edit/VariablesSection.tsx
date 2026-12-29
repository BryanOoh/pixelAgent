import { useLayoutEffect, useState } from 'react';
import {
  readElementVariables,
  type ElementState,
  type ElementVariable,
  type StyleChange,
} from '@pixelagent/shared';
import { EditSection } from './EditSection';
import { parseLength } from './propertyControls';
import { useScrub } from './useScrub';

const FINE_UNITS = new Set(['', 'em', 'rem', 's']);

type PendingByElement = Map<Element, Map<ElementState, StyleChange[]>>;

/** A pending edit sits inline on the owner, which hides the rule it goes to; the edit still knows it. */
function readVariables(element: Element, pending: PendingByElement): ElementVariable[] {
  return readElementVariables(element).map((variable) => {
    const edit = pending
      .get(variable.owner)
      ?.get('normal')
      ?.find((change) => change.property === variable.name);
    return edit ? { ...variable, ruleSelector: edit.ruleSelector ?? null } : variable;
  });
}

interface VariablesSectionProps {
  selectedElement: Element;
  pendingByElement: PendingByElement;
  /** Goes up when earlier values are put back on the page; the fields are read again then. */
  restores: number;
  onChange: (variable: ElementVariable, value: string) => void;
}

export function VariablesSection({
  selectedElement,
  pendingByElement,
  restores,
  onChange,
}: VariablesSectionProps) {
  const [variables, setVariables] = useState<ElementVariable[]>([]);
  useLayoutEffect(() => {
    setVariables(readVariables(selectedElement, pendingByElement));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedElement, restores]);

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
