import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assessHybridRtGpuCapability,
  buildRendererFallbackOrder,
  formatGpuRendererName,
  isSoftwareGpuName,
  resolvePowerPreference,
} from './gpu.ts';

test('resolvePowerPreference defaults to low-power and enables high-performance when requested', () => {
  assert.equal(resolvePowerPreference(false), 'low-power');
  assert.equal(resolvePowerPreference(true), 'high-performance');
});

test('buildRendererFallbackOrder provides safe automatic fallback for dedicated GPU mode', () => {
  assert.deepEqual(buildRendererFallbackOrder(true), ['high-performance', 'low-power', 'default']);
  assert.deepEqual(buildRendererFallbackOrder(false), ['low-power', 'default']);
});

test('formatGpuRendererName simplifies ANGLE wrapper strings cleanly', () => {
  assert.equal(
    formatGpuRendererName('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)'),
    'NVIDIA GeForce RTX 3060'
  );
  assert.equal(
    formatGpuRendererName('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)'),
    'Intel(R) Iris(R) Xe Graphics'
  );
  assert.equal(
    formatGpuRendererName('ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)'),
    'Apple M2 Pro'
  );
  assert.equal(
    formatGpuRendererName('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'),
    'SwiftShader (Software WebGL)'
  );
  assert.equal(formatGpuRendererName(''), 'Standard WebGL Renderer');
});

test('isSoftwareGpuName detects software WebGL renderers accurately', () => {
  assert.equal(isSoftwareGpuName('SwiftShader'), true);
  assert.equal(isSoftwareGpuName('llvmpipe (LLVM 15.0.7)'), true);
  assert.equal(isSoftwareGpuName('NVIDIA GeForce RTX 4070'), false);
  assert.equal(isSoftwareGpuName('Intel(R) UHD Graphics 620'), false);
});

test('assessHybridRtGpuCapability enables only NVIDIA RTX 3050+ and excludes AMD, Intel, and older GPUs', () => {
  const rtx3050 = assessHybridRtGpuCapability('NVIDIA GeForce RTX 3050 Laptop GPU', false);
  assert.equal(rtx3050.capable, true);
  assert.equal(rtx3050.reason, 'capable');
  assert.equal(rtx3050.rtxModel, 3050);

  const rtx5060Ti = assessHybridRtGpuCapability('NVIDIA GeForce RTX 5060 Ti', false);
  assert.equal(rtx5060Ti.capable, true);
  assert.equal(rtx5060Ti.reason, 'capable');
  assert.equal(rtx5060Ti.rtxModel, 5060);

  const rtx2060 = assessHybridRtGpuCapability('NVIDIA GeForce RTX 2060', false);
  assert.equal(rtx2060.capable, false);
  assert.equal(rtx2060.reason, 'below-rtx-3050');

  const gtx1660 = assessHybridRtGpuCapability('NVIDIA GeForce GTX 1660 Ti', false);
  assert.equal(gtx1660.capable, false);
  assert.equal(gtx1660.reason, 'below-rtx-3050');

  const amdRx = assessHybridRtGpuCapability('AMD Radeon RX 7900 XTX', false);
  assert.equal(amdRx.capable, false);
  assert.equal(amdRx.reason, 'amd-unsupported');

  const intel = assessHybridRtGpuCapability('Intel(R) Iris(R) Xe Graphics', false);
  assert.equal(intel.capable, false);
  assert.equal(intel.reason, 'non-rtx');

  const sw = assessHybridRtGpuCapability('SwiftShader (Software WebGL)', true);
  assert.equal(sw.capable, false);
  assert.equal(sw.reason, 'software');
});
