export type TargetScope = 'this-instance' | 'all-instances';

export type ElementState = 'normal' | 'hover' | 'focus' | 'active' | 'disabled';

/** `jsx-props` writes each change as a JSX prop of the tag: a react-three-fiber object's `rotation` or `scale`. */
export type StylingSystem = 'tailwind' | 'css-modules' | 'global-css' | 'inline' | 'jsx-props';

export type SourceConfidence = 'high' | 'medium' | 'low';

export type SourceMethod = 'babel-plugin' | 'heuristic';

export interface StyleChange {
  property: string;
  oldValue: string;
  newValue: string;
  /** Stylesheet rule to write to instead of the element's own rule: where a variable is defined, or a rule under a root variant. */
  ruleSelector?: string;
}

export interface ApplyPayload {
  schemaVersion?: number;
  elementSelector: string;
  sourceFile: string | null;
  lineNumber: number | null;
  /** `file:line` of the code that makes a 3D object no patcher can write, for the agent. */
  madeAt?: string;
  targetScope: TargetScope;
  state: ElementState;
  /** Condition of the `@media` rule the changes belong to, as the browser prints it: `(min-width: 900px)`. Absent for the rule outside any `@media`. */
  media?: string;
  /** Condition of the `@container` rule the changes belong to, as the browser prints it: `(min-width: 1000px)`. */
  container?: string;
  stylingSystem: StylingSystem;
  changes: StyleChange[];
}

export interface HandoffEdit extends ApplyPayload {
  tagName: string;
}

export interface HandoffReorderItem {
  /** Zero-based position among the parent's children before the reorder. */
  index: number;
  /** Zero-based position after the reorder. */
  newIndex: number;
  label: string;
  sourceFile: string | null;
  lineNumber: number | null;
}

export interface HandoffReorder {
  parentSelector: string;
  tagName: string;
  sourceFile: string | null;
  lineNumber: number | null;
  /** True when every item reports the same source line: one `.map()` call, so the order lives in data. */
  sharedSource: boolean;
  /** One per child, in the original order. */
  items: HandoffReorderItem[];
}

export type AnnotateCaptureMode = 'element' | 'area' | 'multi';

export interface AnnotationEntry {
  id: string;
  selector: string;
  note: string;
  position?: { x: number; y: number };
  /** User-highlighted text within the element (US-07). */
  selectedText?: string;
  /** Auto-captured element text when available. */
  elementText?: string;
  bbox?: { x: number; y: number; width: number; height: number };
  /** Drag-selected empty-space region (area annotate). */
  areaBbox?: { x: number; y: number; width: number; height: number };
  domPath?: string;
  computedStyles?: Record<string, string>;
  sourceFile?: string | null;
  lineNumber?: number | null;
  componentName?: string | null;
  /** Multi-element annotate: additional selectors beyond primary. */
  selectors?: string[];
  /** A three.js object drawn on the canvas that `selector` names; `bbox` is then the object's box on screen. */
  object?: {
    name: string;
    type: string;
    /** Names of the named objects around it, outermost first. */
    path: string[];
    /** Name of the mesh inside it that was pointed at, when it has one. */
    part?: string;
    position: [number, number, number];
    /** Degrees around x, y, z. */
    rotation: [number, number, number];
    scale: [number, number, number];
    /** Where it was pointed at, inside the canvas; the note's pin sits there. */
    offset: { x: number; y: number };
  };
  createdAt: number;
}

export interface AnnotationSessionState {
  annotations: AnnotationEntry[];
}

export interface Handoff {
  kind: 'pixelagent-handoff';
  schemaVersion: 1;
  url: string;
  viewport: { width: number; height: number };
  commit?: string;
  createdAt: number;
  edits: HandoffEdit[];
  /** `apply_handoff` moves the JSX when the items are sibling elements in one file, and otherwise leaves the reorder to the developer's agent. */
  reorders?: HandoffReorder[];
  annotations: AnnotationEntry[];
}

export interface ResolveElementResult {
  sourceFile: string | null;
  lineNumber: number | null;
  componentName: string | null;
  confidence: SourceConfidence;
  method: SourceMethod;
}

export interface UnwrittenChange {
  property: string;
  reason: string;
}

export interface UnwrittenEdit extends Omit<ApplyPayload, 'changes'> {
  changes: Array<StyleChange & { reason: string }>;
}

export interface ApplyVisualDiffResult {
  success: boolean;
  patchedFile: string;
  linesChanged: number[];
  warnings?: string[];
  /** Changes of the payload that were not written, each with the patcher's reason. Absent when every change was written. */
  unwritten?: UnwrittenChange[];
  /** Extra files written outside the primary source (e.g. inline-state sidecars). */
  sidecarFiles?: string[];
}

export interface DesignTokens {
  tailwindConfig?: Record<string, unknown>;
  cssVariables?: Record<string, string>;
  scale?: Record<string, string[]>;
}

export interface McpError {
  code: string;
  message: string;
  retryable: boolean;
}
