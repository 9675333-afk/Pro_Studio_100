export interface WebGLSupportState {
  supported: boolean;
  isSoftwareGl: boolean;
}

let cachedState: WebGLSupportState | null = null;

/**
 * Single shared WebGL2/WebGL capability probe used by both the main 3D scene
 * and procedural material preview rendering.
 */
export function getWebGLSupportState(): WebGLSupportState {
  if (cachedState) return cachedState;

  try {
    if (typeof document === 'undefined') {
      cachedState = { supported: false, isSoftwareGl: true };
      return cachedState;
    }

    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      cachedState = { supported: false, isSoftwareGl: true };
      return cachedState;
    }

    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();

    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    cachedState = { supported: true, isSoftwareGl };
    return cachedState;
  } catch {
    cachedState = { supported: false, isSoftwareGl: true };
    return cachedState;
  }
}

export function markWebGLUnavailable(): void {
  cachedState = { supported: false, isSoftwareGl: true };
}
