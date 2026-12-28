import { describe, expect, it } from 'vitest';
import { formatHandoff } from './handoff.js';
import { parseHandoff } from './parse-handoff.js';
import type { Handoff } from './types.js';

const handoff: Handoff = {
  kind: 'pixelagent-handoff',
  schemaVersion: 1,
  url: 'https://preview.example.com/pricing',
  viewport: { width: 1280, height: 800 },
  createdAt: 1,
  edits: [
    {
      elementSelector: '.cta',
      tagName: 'button',
      sourceFile: 'src/App.tsx',
      lineNumber: 12,
      targetScope: 'all-instances',
      state: 'normal',
      stylingSystem: 'tailwind',
      changes: [{ property: 'padding', oldValue: '8px', newValue: '16px' }],
    },
  ],
  annotations: [],
};

describe('parseHandoff', () => {
  it('reads back what formatHandoff wrote', () => {
    expect(parseHandoff(formatHandoff(handoff))).toEqual(handoff);
  });

  it('finds the bundle when a note carries its own json fence', () => {
    const note = 'use this:\n```json\n{"kind":"nope"}\n```\nthanks';
    const withNote: Handoff = {
      ...handoff,
      annotations: [{ id: 'a', selector: '.cta', note, createdAt: 1 }],
    };
    expect(parseHandoff(formatHandoff(withNote))).toEqual(withNote);
  });

  it('refuses a json block of another kind', () => {
    expect(parseHandoff('```json\n{"kind":"other","edits":[]}\n```')).toBeNull();
  });

  it('refuses malformed json, text without a block, and edits of the wrong shape', () => {
    expect(parseHandoff('```json\n{"kind":"pixelagent-handoff",\n```')).toBeNull();
    expect(parseHandoff('kind: pixelagent-handoff')).toBeNull();
    expect(
      parseHandoff('```json\n{"kind":"pixelagent-handoff","edits":[{"changes":"x"}]}\n```')
    ).toBeNull();
  });
});
