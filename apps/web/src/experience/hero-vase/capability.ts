/** What the browser can draw, read before a WebGL scene is allowed to load. */
export interface DeviceFacts {
  webgl: boolean;
}

/** Reads the facts from the live browser. */
export function readDeviceFacts(): DeviceFacts {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    // Release the probe context at once so it does not count against the browser's context limit.
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return { webgl: Boolean(gl) };
  } catch {
    return { webgl: false };
  }
}
