import { expect, test } from 'vitest';
import { selectionLinePath } from './SelectionLine';

test('the selection line is four corner marks at rest and one closed, swelling outline once joined', () => {
  const flat = [0, 1, 2, 3].map(() => ({ height: 0, at: 0 }));

  const rest = selectionLinePath(200, 100, 0, flat);
  expect(rest.match(/M/g)).toHaveLength(4);
  expect(rest).not.toContain('Z');

  const joined = selectionLinePath(200, 100, 1, [{ height: 14, at: 100 }, ...flat.slice(1)]);
  expect(joined.match(/M/g)).toHaveLength(1);
  expect(joined.endsWith('Z')).toBe(true);
  expect(joined).toContain('97.5,-16.5');
});
