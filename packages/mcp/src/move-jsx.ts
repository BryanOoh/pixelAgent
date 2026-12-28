import { parse } from '@babel/parser';
import { traverseFast, type JSXElement, type Node } from '@babel/types';
import type { HandoffReorder, McpError } from '@pixelagent/shared';

export type MoveResult = { source: string; linesChanged: number[] } | { error: McpError };

function refuse(code: string, message: string): { error: McpError } {
  return { error: { code, message, retryable: false } };
}

function isJsxComment(node: Node): boolean {
  return node.type === 'JSXExpressionContainer' && node.expression.type === 'JSXEmptyExpression';
}

function opens(element: JSXElement, tagName: string): boolean {
  const { name } = element.openingElement;
  return name.type !== 'JSXIdentifier' || name.name === tagName || /^[A-Z]/.test(name.name);
}

/**
 * Puts the JSX children of the element a reorder names into the reorder's new
 * order, moving whole lines: each child with the comments directly above it.
 * Blank lines and other comments between children stay where they are.
 * `lineOffset` is how many lines were added above since the handoff was made.
 */
export function moveJsxChildren(
  source: string,
  reorder: HandoffReorder,
  lineOffset = 0
): MoveResult {
  const { items, sourceFile, tagName } = reorder;
  if (reorder.lineNumber == null || items.some((item) => item.lineNumber == null)) {
    return refuse('SOURCE_NOT_FOUND', `no source line for ${reorder.parentSelector} or one of its items`);
  }
  const parentLine = reorder.lineNumber + lineOffset;
  const itemLines = items.map((item) => item.lineNumber! + lineOffset);
  const order = [...items].sort((a, b) => a.newIndex - b.newIndex).map((item) => item.index);
  const newIndexes = items.map((item) => item.newIndex).sort((a, b) => a - b);
  if (
    items.length < 2 ||
    items.some((item, index) => item.index !== index || newIndexes[index] !== index)
  ) {
    return refuse('INVALID_REORDER', `items of ${reorder.parentSelector} do not describe one new order`);
  }
  if (items.some((item) => item.sourceFile !== sourceFile)) {
    return refuse(
      'REORDER_UNSUPPORTED',
      `items of ${reorder.parentSelector} are not all written in ${sourceFile}; move them by hand`
    );
  }
  if (reorder.sharedSource || new Set(itemLines).size !== items.length) {
    return refuse(
      'REORDER_UNSUPPORTED',
      `items of ${reorder.parentSelector} share a source line, so they come from a .map() or one line of JSX; change the data or move them by hand`
    );
  }

  let ast: Node;
  try {
    ast = parse(source, { sourceType: 'module', plugins: ['jsx', 'typescript'] });
  } catch {
    return refuse('PATCH_CONFLICT', `${sourceFile} does not parse`);
  }
  const parents: JSXElement[] = [];
  traverseFast(ast, (node) => {
    if (node.type === 'JSXElement' && node.loc!.start.line === parentLine && opens(node, tagName)) {
      parents.push(node);
    }
  });
  if (parents.length !== 1) {
    return refuse(
      'PATCH_CONFLICT',
      `line ${parentLine} of ${sourceFile} does not open exactly one <${tagName}>; the file changed since the handoff was made`
    );
  }

  const children = parents[0].children.filter(
    (child) => !(child.type === 'JSXText' && child.value.trim() === '')
  );
  if (children.some((child) => child.type !== 'JSXElement' && !isJsxComment(child))) {
    return refuse(
      'REORDER_UNSUPPORTED',
      `<${tagName}> at ${sourceFile}:${parentLine} has children that are text, a fragment or an expression such as .map() or a condition; move them by hand`
    );
  }
  const elements = children.filter((child) => child.type === 'JSXElement');
  if (
    elements.length !== itemLines.length ||
    elements.some((element, index) => element.loc!.start.line !== itemLines[index])
  ) {
    return refuse(
      'PATCH_CONFLICT',
      `the children of <${tagName}> at ${sourceFile}:${parentLine} do not start on lines ${itemLines.join(', ')}; the file changed since the handoff was made, or the items are not written here`
    );
  }

  const lines = source.split('\n');
  const chunks: Array<{ first: number; last: number }> = [];
  let commentsAbove: Node[] = [];
  for (const child of children) {
    const lastComment = commentsAbove[commentsAbove.length - 1];
    if (isJsxComment(child)) {
      if (lastComment && child.loc!.start.line !== lastComment.loc!.end.line + 1) commentsAbove = [];
      commentsAbove.push(child);
      continue;
    }
    const start = (
      lastComment?.loc!.end.line === child.loc!.start.line - 1 ? commentsAbove[0] : child
    ).loc!.start;
    const end = child.loc!.end;
    commentsAbove = [];
    if (
      lines[start.line - 1].slice(0, start.column).trim() !== '' ||
      lines[end.line - 1].slice(end.column).trim() !== ''
    ) {
      return refuse(
        'REORDER_UNSUPPORTED',
        `the element at ${sourceFile}:${child.loc!.start.line} shares a line with other code, so where it starts and ends as a block is ambiguous; move it by hand`
      );
    }
    chunks.push({ first: start.line, last: end.line });
  }

  const moved = lines.slice(0, chunks[0].first - 1);
  chunks.forEach((slot, position) => {
    const chunk = chunks[order[position]];
    const next = chunks[position + 1];
    moved.push(
      ...lines.slice(chunk.first - 1, chunk.last),
      ...lines.slice(slot.last, next ? next.first - 1 : lines.length)
    );
  });
  return {
    source: moved.join('\n'),
    linesChanged: moved.flatMap((line, index) => (line === lines[index] ? [] : [index + 1])),
  };
}
