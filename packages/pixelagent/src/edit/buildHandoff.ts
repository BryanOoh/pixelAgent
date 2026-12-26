import type {
  AnnotationEntry,
  ElementState,
  Handoff,
  HandoffEdit,
  StyleChange,
  TargetScope,
} from '@pixelagent/shared';
import {
  changesByScope,
  detectStylingSystem,
  getScopeSelector,
  getSourceTagName,
  readReactSource,
} from '@pixelagent/shared';
import { describeReorder, type PendingReorder } from './reorder';

export function buildHandoff(
  pendingByElement: Map<Element, Map<ElementState, StyleChange[]>>,
  annotations: AnnotationEntry[],
  targetScope: TargetScope,
  pendingReorders: PendingReorder[] = []
): Handoff | null {
  const edits: HandoffEdit[] = [];
  for (const [element, stateMap] of pendingByElement) {
    for (const [state, changes] of stateMap) {
      const source = readReactSource(element);
      for (const group of changesByScope(changes, targetScope)) {
        edits.push({
          schemaVersion: 1,
          elementSelector: getScopeSelector(element, group.scope),
          tagName: getSourceTagName(element),
          sourceFile: source.sourceFile,
          lineNumber: source.lineNumber,
          targetScope: group.scope,
          state,
          stylingSystem: detectStylingSystem(element),
          changes: group.changes,
        });
      }
    }
  }

  const reorders = pendingReorders.map(describeReorder);

  if (edits.length === 0 && reorders.length === 0 && annotations.length === 0) return null;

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
    ...(reorders.length > 0 ? { reorders } : {}),
    annotations,
  };
}
