/** The element label minus its leading tag, which is shown as a chip. */
export function labelWithoutTag(tag: string, label: string): string {
  if (label === tag) return '';
  if (label.startsWith(`${tag}.`)) return label.slice(tag.length);
  if (label.startsWith(`${tag} · `)) return label.slice(tag.length + 3);
  return label;
}

/**
 * Leading tag of a label from getElementDisplayLabel, or null when the label
 * is an id, a component name or free text. A bare lowercase word only counts
 * when the browser knows it as an HTML tag, so a button titled "close" is not
 * taken for a tag.
 */
export function tagOfLabel(label: string): string | null {
  const prefixed = label.match(/^([a-z][a-z0-9-]*)(?:\.| · )/);
  if (prefixed) return prefixed[1];
  if (!/^[a-z][a-z0-9-]*$/.test(label)) return null;
  return document.createElement(label) instanceof HTMLUnknownElement ? null : label;
}

interface ElementLabelProps {
  label: string;
  /** Known tag of the element; parsed from the label when omitted. */
  tag?: string;
}

export function ElementLabel({ label, tag = tagOfLabel(label) ?? undefined }: ElementLabelProps) {
  const name = tag ? labelWithoutTag(tag, label) : label;
  return (
    <span className="pa-el-label">
      {tag ? <code className="pa-el-tag">{tag}</code> : null}
      {name ? <code className="pa-el-name">{name}</code> : null}
    </span>
  );
}
