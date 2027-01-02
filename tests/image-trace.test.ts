/**
 * Deterministic tests for image tracing helpers and trace presets.
 * Run with: npx tsx tests/image-trace.test.ts
 */

import assert from "node:assert/strict";

import {
  TRACE_PRESETS,
  detectSolidBackground,
  marchingSquaresLoops,
  polygonToPathNodes,
  refineBoundaryLabels,
  signedArea,
  simplifyClosedLoop,
  traceWorkingSize,
} from "../src/lib/editor/trace";

function testPresetsAndWorkingSize() {
  assert.equal(TRACE_PRESETS.length, 5);
  assert.equal(new Set(TRACE_PRESETS.map((preset) => preset.id)).size, 5);
  for (const preset of TRACE_PRESETS) {
    assert.ok(preset.label.length > 0);
    assert.ok(preset.description.length > 0);
    assert.ok(preset.options.colors >= 2 && preset.options.colors <= 24);
    assert.ok(
      ["color", "silhouette"].includes(preset.options.mode),
    );
    assert.ok(
      ["sharp", "balanced", "smooth"].includes(preset.options.smoothing),
    );
    assert.ok(
      ["low", "medium", "high", "ultra"].includes(preset.options.detail),
    );
    assert.ok(
      preset.options.backgroundTolerance >= 0 &&
        preset.options.backgroundTolerance <= 100,
    );
  }

  const sizes = (["low", "medium", "high", "ultra"] as const).map(
    (detail) => traceWorkingSize(2400, 1200, detail).width,
  );
  assert.deepEqual(sizes, [...sizes].sort((a, b) => a - b));
  assert.equal(sizes[sizes.length - 1], 960);
  assert.deepEqual(traceWorkingSize(2400, 1200, "ultra"), {
    width: 960,
    height: 480,
  });
  // Small sources are never upscaled.
  assert.deepEqual(traceWorkingSize(120, 80, "high"), {
    width: 120,
    height: 80,
  });
}

function testSolidBackgroundTolerance() {
  const width = 64;
  const height = 64;
  const data = new Uint8ClampedArray(width * height * 4);
  const paint = (x: number, y: number, r: number, g: number, b: number) => {
    const offset = (y * width + x) * 4;
    data[offset] = r;
    data[offset + 1] = g;
    data[offset + 2] = b;
    data[offset + 3] = 255;
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) paint(x, y, 255, 255, 255);
  }
  // Slightly off-white frame connected to the white background.
  for (let y = 16; y <= 47; y += 1) {
    for (let x = 16; x <= 47; x += 1) paint(x, y, 235, 235, 235);
  }
  // Dark red subject.
  for (let y = 22; y <= 41; y += 1) {
    for (let x = 22; x <= 41; x += 1) paint(x, y, 140, 20, 20);
  }

  const standard = detectSolidBackground(data, width, height, 50);
  const broad = detectSolidBackground(data, width, height, 75);
  assert.equal(standard[0], 1);
  assert.equal(broad[0], 1);
  // Corners of the whole image are background in both modes.
  assert.equal(standard[(height - 1) * width + (width - 1)], 1);
  assert.equal(broad[(height - 1) * width + (width - 1)], 1);
  // The off-white frame only floods away with broad tolerance.
  assert.equal(standard[30 * width + 17], 0);
  assert.equal(broad[30 * width + 17], 1);
  // The dark subject center is never treated as background.
  assert.equal(standard[32 * width + 32], 0);
  assert.equal(broad[32 * width + 32], 0);
}

function testBoundaryRefinement() {
  const width = 9;
  const height = 5;
  const data = new Uint8ClampedArray(width * height * 4);
  const indices = new Int16Array(width * height);
  const palette: Array<[number, number, number]> = [
    [255, 0, 0],
    [128, 0, 128],
  ];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const isFringe = x === 4 && y === 2;
      const label = isFringe ? 1 : 0;
      indices[index] = label;
      const [r, g, b] = palette[label];
      const offset = index * 4;
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = 255;
    }
  }
  // An AA fringe pixel in a flat field is absorbed into its dominant neighbour.
  refineBoundaryLabels(indices, data, width, height, palette, 1, 20_000);
  assert.equal(indices[2 * width + 4], 0);

  // A genuine one-pixel line of a distinct colour must survive.
  const lineData = new Uint8ClampedArray(width * height * 4);
  const lineIndices = new Int16Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const label = x === 4 ? 1 : 0;
      lineIndices[index] = label;
      const [r, g, b] =
        label === 1 ? ([0, 0, 255] as const) : ([255, 0, 0] as const);
      const offset = index * 4;
      lineData[offset] = r;
      lineData[offset + 1] = g;
      lineData[offset + 2] = b;
      lineData[offset + 3] = 255;
    }
  }
  const linePalette: Array<[number, number, number]> = [
    [255, 0, 0],
    [0, 0, 255],
  ];
  refineBoundaryLabels(
    lineIndices,
    lineData,
    width,
    height,
    linePalette,
    1,
    20_000,
  );
  for (let y = 1; y < height - 1; y += 1) {
    assert.equal(lineIndices[y * width + 4], 1);
  }
}

function testMarchingContoursAndFitting() {
  const gw = 42;
  const gh = 42;
  const field = new Float32Array(gw * gh);
  const cx = 20.5;
  const cy = 20.5;
  const radius = 10;
  for (let y = 0; y < gh; y += 1) {
    for (let x = 0; x < gw; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      field[y * gw + x] = dx * dx + dy * dy <= radius * radius ? 1 : 0;
    }
  }
  const loops = marchingSquaresLoops(field, gw, gh, 0.5, 0, 0);
  assert.equal(loops.length, 1);
  const circle = loops[0];
  assert.ok(circle.length > 40);
  const area = Math.abs(signedArea(circle));
  assert.ok(area > 250 && area < 380, `unexpected circle area ${area}`);

  const simplified = simplifyClosedLoop(circle, 0.4);
  assert.ok(simplified.length >= 8);
  assert.ok(simplified.length < circle.length / 2);
  const nodes = polygonToPathNodes(simplified);
  assert.equal(nodes.length, simplified.length);
  assert.ok(
    nodes.some(
      (node) =>
        node.inX !== undefined &&
        node.inY !== undefined &&
        node.outX !== undefined &&
        node.outY !== undefined,
    ),
  );

  // Axis-aligned square corners stay sharp (no tangent handles).
  const square = [
    { x: 2, y: 2 },
    { x: 18, y: 2 },
    { x: 18, y: 18 },
    { x: 2, y: 18 },
  ];
  const squareSimplified = simplifyClosedLoop(square, 0.1);
  assert.equal(squareSimplified.length, 4);
  const squareNodes = polygonToPathNodes(squareSimplified);
  assert.ok(
    squareNodes.every(
      (node) =>
        node.inX === undefined &&
        node.outX === undefined &&
        node.inY === undefined &&
        node.outY === undefined,
    ),
  );

  // A hole in a square produces two loops of opposite orientation.
  const holeGw = 32;
  const holeGh = 32;
  const holeField = new Float32Array(holeGw * holeGh);
  for (let y = 0; y < holeGh; y += 1) {
    for (let x = 0; x < holeGw; x += 1) {
      const outer = x >= 4 && x <= 27 && y >= 4 && y <= 27;
      const inner = x >= 12 && x <= 19 && y >= 12 && y <= 19;
      holeField[y * holeGw + x] = outer && !inner ? 1 : 0;
    }
  }
  const holeLoops = marchingSquaresLoops(holeField, holeGw, holeGh, 0.5, 0, 0);
  assert.equal(holeLoops.length, 2);
  const areas = holeLoops
    .map((loop) => Math.abs(signedArea(loop)))
    .sort((a, b) => b - a);
  assert.ok(areas[0] > areas[1] * 3);
  assert.ok(areas[1] > 30 && areas[1] < 120);
}

function main() {
  testPresetsAndWorkingSize();
  testSolidBackgroundTolerance();
  testBoundaryRefinement();
  testMarchingContoursAndFitting();
  console.log("image-trace tests passed");
}

main();
