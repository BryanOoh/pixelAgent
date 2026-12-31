import { describe, expect, it } from 'vitest';
import { patchInlineStyle, patchJsxProps } from './tools.js';

describe('patchInlineStyle', () => {
  describe('existing style={{}} block', () => {
    it('updates an existing property in place', () => {
      const out = patchInlineStyle(
        `      <p style={{ color: 'red', padding: '8px' }}>`,
        'color',
        'blue'
      );
      expect(out.warning).toBeUndefined();
      expect(out.line).toContain(`color: 'blue'`);
      expect(out.line).toContain(`padding: '8px'`);
    });

    it('appends a new property when the block exists without it', () => {
      const out = patchInlineStyle(`      <p style={{ padding: '8px' }}>`, 'color', 'red');
      expect(out.warning).toBeUndefined();
      expect(out.line).toContain(`padding: '8px'`);
      expect(out.line).toContain(`color: 'red'`);
    });

    it('converts kebab-case CSS to camelCase JSX', () => {
      const out = patchInlineStyle(`      <p style={{}}>`, 'font-size', '16px');
      expect(out.line).toContain(`fontSize: '16px'`);
    });

    it('adds to a block whose values are template literals', () => {
      const out = patchInlineStyle(
        '<code key={name} style={{ left: `${x}%`, top: `${y}%` }}>',
        'background-color',
        'red'
      );
      expect(out.warning).toBeUndefined();
      expect(out.line).toBe(
        "<code key={name} style={{left: `${x}%`, top: `${y}%`, backgroundColor: 'red'}}>"
      );
    });

    it.each([
      ['a variable', '<p style={someObject}>', 'color'],
      ['a call', '<p style={getStyle({ a: 1 })}>', 'color'],
      ['a block with a nested object', '<p style={{ ...(on ? { top: 0 } : {}) }}>', 'color'],
      ['a property set from an expression', '<p style={{ left: `${x}%` }}>', 'left'],
    ])('warns and leaves the line alone for %s', (_name, line, property) => {
      const out = patchInlineStyle(line, property, 'red');
      expect(out.warning).toBeDefined();
      expect(out.line).toBe(line);
    });
  });

  describe('missing style block — injection', () => {
    it('injects a style attribute into a plain JSX tag', () => {
      const out = patchInlineStyle(`      <h1>PixelAgent UI Verify</h1>`, 'color', 'red');
      expect(out.warning).toBeUndefined();
      expect(out.line).toBe(`      <h1 style={{ color: 'red' }}>PixelAgent UI Verify</h1>`);
    });

    it('preserves existing attributes when injecting', () => {
      const out = patchInlineStyle(
        `      <h1 className="title" id="hero">Title</h1>`,
        'color',
        'red'
      );
      expect(out.line).toContain(`className="title"`);
      expect(out.line).toContain(`id="hero"`);
      expect(out.line).toContain(`style={{ color: 'red' }}`);
    });

    it('preserves self-closing form', () => {
      const out = patchInlineStyle(`      <img src="x.png" />`, 'opacity', '0.5');
      expect(out.line).toBe(`      <img src="x.png" style={{ opacity: '0.5' }} />`);
    });

    it('warns when no JSX tag is on the line', () => {
      const out = patchInlineStyle(`      const value = 42;`, 'color', 'red');
      expect(out.warning).toBeDefined();
    });
  });
});

describe('patchJsxProps', () => {
  const scene = [
    'export const Lamp = () => (',
    '  <group',
    '    position={[x, 0, 0]}',
    '    rotation={[0, 0.4, 0]}',
    '  >',
    '    <mesh />',
    '  </group>',
    ');',
  ].join('\n');

  it('rewrites a literal prop in place and adds a missing one to the tag', () => {
    const out = patchJsxProps(scene, 2, [
      { property: 'rotation', oldValue: '[0, 0.4, 0]', newValue: '[0, 0.5236, 0]' },
      { property: 'scale', oldValue: '1', newValue: '0.87' },
    ]);
    expect(out.unwritten).toEqual([]);
    expect(out.linesChanged).toEqual([2, 4]);
    expect(out.source.split('\n').slice(1, 5)).toEqual([
      '  <group scale={0.87}',
      '    position={[x, 0, 0]}',
      '    rotation={[0, 0.5236, 0]}',
      '  >',
    ]);
  });

  it('leaves a prop that is set from an expression and refuses a value that is not numbers', () => {
    const out = patchJsxProps(scene, 2, [
      { property: 'position', oldValue: '', newValue: '[1, 0, 0]' },
    ]);
    expect(out.source).toBe(scene);
    expect(out.unwritten).toEqual([
      { property: 'position', reason: 'position on line 3 is set from [x, 0, 0] in code, not from numbers' },
    ]);
    expect(() =>
      patchJsxProps(scene, 2, [{ property: 'scale', oldValue: '1', newValue: 'alert(1)' }])
    ).toThrow('PATCH_CONFLICT');
  });

  it('writes only the axis that changed and keeps the others as the source has them', () => {
    const line = '<group rotation={[-0.08, -0.2, 0.785398]} />;';
    const change = {
      property: 'rotation',
      oldValue: '[-0.0803, -0.2007, 0.7854]',
      newValue: '[-0.0803, 0.5236, 0.7854]',
    };
    expect(patchJsxProps(line, 1, [change]).source).toBe(
      '<group rotation={[-0.08, 0.5236, 0.785398]} />;'
    );
  });

  it('writes a colour as a quoted hex on the named tag and refuses anything that is not a plain hex', () => {
    const line = '<mesh><meshStandardMaterial color="red" emissive={glow} roughness={0.4} /></mesh>;';
    const out = patchJsxProps(
      line,
      1,
      [
        { property: 'color', oldValue: '#ff0000', newValue: '#27364a' },
        { property: 'emissive', oldValue: '#000000', newValue: '#112233' },
        { property: 'transparent', oldValue: 'false', newValue: 'true' },
        { property: 'visible', oldValue: 'true', newValue: 'false' },
      ],
      'meshStandardMaterial'
    );
    expect(out.source).toBe(
      '<mesh><meshStandardMaterial visible={false} transparent={true} color="#27364a" emissive={glow} roughness={0.4} /></mesh>;'
    );
    expect(out.unwritten).toEqual([
      { property: 'emissive', reason: 'emissive on line 1 is set from glow in code, not from a plain colour' },
    ]);
    for (const newValue of ['alert(1)', '"#fff" onClick={alert}', '#27364a" x="', 'red', '#12345']) {
      expect(() => patchJsxProps(line, 1, [{ property: 'color', oldValue: '', newValue }])).toThrow(
        'PATCH_CONFLICT'
      );
    }
  });
});
