import type {
  AnnotationEntry,
  ElementState,
  Handoff,
  HandoffEdit,
  StyleChange,
  TargetScope,
} from '@pixelagent/shared';
import {
  detectStylingSystem,
  getScopeSelector,
  getSourceTagName,
  readReactSource,
} from '@pixelagent/shared';

export function buildHandoff(
  pendingByElement: Map<Element, Map<ElementState, StyleChange[]>>,
  annotations: AnnotationEntry[],
  targetScope: TargetScope
): Handoff | null {
  const edits: HandoffEdit[] = [];
  for (const [element, stateMap] of pendingByElement) {
    for (const [state, changes] of stateMap) {
      if (changes.length === 0) continue;
      const source = readReactSource(element);
      edits.push({
        schemaVersion: 1,
        elementSelector: getScopeSelector(element, targetScope),
        tagName: getSourceTagName(element),
        sourceFile: source.sourceFile,
        lineNumber: source.lineNumber,
        targetScope,
        state,
        stylingSystem: detectStylingSystem(element),
        changes,
      });
    }
  }

  if (edits.length === 0 && annotations.length === 0) return null;

  const commit = document
    .querySelector('meta[name="pixelagent-commit"]')
    ?.getAttribute('content');

  return {
    kind: 'pixelagent-handoff',
    schemaVersion: 1,
    url: location.origin + location.pathname,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    ...(commit ? { commit } : {}),
    createdAt: Date.now(),
    edits,
    annotations,
  };
}
