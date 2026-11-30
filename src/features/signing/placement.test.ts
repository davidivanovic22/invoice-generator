import { moveSignature, resizeSignature } from './placement';

const original = { id: 'signature', page: 3, x: 0.2, y: 0.3, width: 0.25, height: 0.1 };

test('moving a signature preserves its page and dimensions and leaves the original unchanged', () => {
  expect(moveSignature(original, 0.5, 0.6)).toEqual({ ...original, x: 0.5, y: 0.6 });
  expect(original.x).toBe(0.2);
  expect(original.y).toBe(0.3);
});

test.each([
  [-1, -1, 0, 0],
  [2, 2, 0.75, 0.9],
  [0.99, 0.5, 0.75, 0.5],
  [0.5, 0.99, 0.5, 0.9]
])('the entire signature stays on the page when moved to (%s, %s)', (x, y, expectedX, expectedY) => {
  expect(moveSignature(original, x, y)).toEqual({ ...original, x: expectedX, y: expectedY });
});

test('resizing retains image proportions and its anchored top-left position', () => {
  const resized = resizeSignature(original, 0.5);
  expect(resized.x).toBe(original.x);
  expect(resized.y).toBe(original.y);
  expect(resized.width).toBe(0.5);
  expect(resized.height).toBeCloseTo(0.2);
  expect(resized.width / resized.height).toBeCloseTo(original.width / original.height);
});

test('resizing stops at the closest page edge, including tall signatures', () => {
  for (const placement of [original, { ...original, width: 0.1, height: 0.6 }, { ...original, x: 0.97, width: 0.02, height: 0.01 }]) {
    const resized = resizeSignature(placement, 10);
    expect(resized.x + resized.width).toBeLessThanOrEqual(1.000001);
    expect(resized.y + resized.height).toBeLessThanOrEqual(1.000001);
    expect(resized.width / resized.height).toBeCloseTo(placement.width / placement.height);
  }
});

test('negative resize gestures keep a visible signature instead of flipping it', () => {
  const resized = resizeSignature(original, -1);
  expect(resized.width).toBeGreaterThan(0);
  expect(resized.height).toBeGreaterThan(0);
  expect(resized.width / resized.height).toBeCloseTo(original.width / original.height);
});
