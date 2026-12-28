export interface GpuInfo {
  rendererName: string;
  powerPreference: WebGLPowerPreference;
  isFallback: boolean;
  isSoftware: boolean;
}

const SOFTWARE_RENDERER_RE = /SwiftShader|llvmpipe|softpipe|Software|Basic Render|Subzero/i;

export function resolvePowerPreference(useDedicatedGpu: boolean): WebGLPowerPreference {
  return useDedicatedGpu ? 'high-performance' : 'low-power';
}

export function buildRendererFallbackOrder(useDedicatedGpu: boolean): WebGLPowerPreference[] {
  return useDedicatedGpu
    ? ['high-performance', 'low-power', 'default']
    : ['low-power', 'default'];
}

export function isSoftwareGpuName(raw: string): boolean {
  return SOFTWARE_RENDERER_RE.test(raw);
}

/**
 * Cleans verbose ANGLE/driver wrapper strings into a concise human-readable GPU name
 * while preserving the underlying hardware adapter identifier.
 */
export function formatGpuRendererName(raw: string | null | undefined): string {
  const cleaned = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'Standard WebGL Renderer';

  if (SOFTWARE_RENDERER_RE.test(cleaned)) {
    if (/SwiftShader/i.test(cleaned)) return 'SwiftShader (Software WebGL)';
    if (/llvmpipe/i.test(cleaned)) return 'llvmpipe (Software WebGL)';
    if (/softpipe/i.test(cleaned)) return 'softpipe (Software WebGL)';
    if (/Basic Render/i.test(cleaned)) return 'Microsoft Basic Render Driver';
    return cleaned.slice(0, 64);
  }

  // Extract adapter name from Chromium ANGLE wrapper strings:
  // e.g. "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)"
  //   or "ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)"
  //   or "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)"
  const angleMatch = cleaned.match(/^ANGLE\s*\((.+)\)$/i);
  if (angleMatch) {
    const inner = angleMatch[1];
    const parts = inner.split(',').map((p) => p.trim()).filter(Boolean);
    let candidate = parts.length >= 2 ? parts[1] : parts[0];

    const metalMatch = candidate.match(/^ANGLE Metal Renderer:\s*(.+)$/i);
    if (metalMatch) {
      candidate = metalMatch[1].trim();
    }

    candidate = candidate
      .replace(/\s*\(0x[0-9a-fA-F]+\)/g, '')
      .replace(/\s+(?:Direct3D\d+|D3D\d+|OpenGL|Vulkan|vs_\d+_\d+|ps_\d+_\d+).*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (candidate) return candidate.slice(0, 64);
  }

  return cleaned
    .replace(/\s*\(0x[0-9a-fA-F]+\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
}

export function detectGpuInfoFromContext(
  gl: WebGLRenderingContext | WebGL2RenderingContext | null | undefined,
  powerPreference: WebGLPowerPreference,
  isFallback: boolean
): GpuInfo {
  if (!gl) {
    return {
      rendererName: 'Unavailable',
      powerPreference,
      isFallback,
      isSoftware: true,
    };
  }

  let raw = '';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    raw = String(gl.getParameter(param) || '');
  } catch {
    raw = '';
  }

  return {
    rendererName: formatGpuRendererName(raw),
    powerPreference,
    isFallback,
    isSoftware: isSoftwareGpuName(raw),
  };
}

export type HybridRtCapabilityReason =
  | 'capable'
  | 'amd-unsupported'
  | 'below-rtx-3050'
  | 'software'
  | 'non-rtx';

export interface HybridRtGpuCapability {
  capable: boolean;
  reason: HybridRtCapabilityReason;
  rtxModel: number | null;
  statusLabel: string;
}

const AMD_GPU_RE = /\b(?:AMD|Radeon|ATI)\b/i;
const NVIDIA_RTX_RE = /\bRTX\s*(?:A|PRO\s*)?(\d{4})\b/i;
const NVIDIA_GTX_OR_LEGACY_RE = /\b(?:NVIDIA|GeForce)\b.*\b(?:GTX|GT|MX|Quadro|RTX\s*(?:20\d\d|A[12]000|3000))\b/i;

export function assessHybridRtGpuCapability(
  rendererName: string | null | undefined,
  isSoftware = false
): HybridRtGpuCapability {
  const name = String(rendererName ?? '').trim();

  if (isSoftware || isSoftwareGpuName(name)) {
    return {
      capable: false,
      reason: 'software',
      rtxModel: null,
      statusLabel: 'Recommended for NVIDIA RTX 3050 and above (force toggle at own risk)',
    };
  }

  if (AMD_GPU_RE.test(name)) {
    return {
      capable: false,
      reason: 'amd-unsupported',
      rtxModel: null,
      statusLabel:
        'Not supported on AMD GPUs · Recommended for NVIDIA RTX 3050+ (force toggle at own risk)',
    };
  }

  const rtxMatch = name.match(NVIDIA_RTX_RE);
  if (rtxMatch) {
    const modelNum = Number(rtxMatch[1]);
    if (Number.isFinite(modelNum) && modelNum >= 3050) {
      return {
        capable: true,
        reason: 'capable',
        rtxModel: modelNum,
        statusLabel: `RTX 3050+ Verified (${name})`,
      };
    }
    return {
      capable: false,
      reason: 'below-rtx-3050',
      rtxModel: Number.isFinite(modelNum) ? modelNum : null,
      statusLabel:
        'Below RTX 3050 spec · Recommended for NVIDIA RTX 3050 and above (force toggle at own risk)',
    };
  }

  if (NVIDIA_GTX_OR_LEGACY_RE.test(name)) {
    return {
      capable: false,
      reason: 'below-rtx-3050',
      rtxModel: null,
      statusLabel:
        'Below RTX 3050 spec · Recommended for NVIDIA RTX 3050 and above (force toggle at own risk)',
    };
  }

  return {
    capable: false,
    reason: 'non-rtx',
    rtxModel: null,
    statusLabel:
      'Recommended for NVIDIA RTX 3050 and above (enable Dedicated GPU or force at own risk)',
  };
}
