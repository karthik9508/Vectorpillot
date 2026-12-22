/**
 * Browser Fullscreen API helpers for the studio. Entering fullscreen puts the
 * whole VectorPilot app on the user's screen with no browser tabs or other
 * windows visible; browsers handle the Esc exit gesture themselves.
 */

type WebkitDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type WebkitElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

function fullscreenElement(): Element | null {
  if (typeof document === "undefined") return null;
  const doc = document as WebkitDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

/** True when this browser can put an element into fullscreen mode. */
export function isFullscreenSupported(): boolean {
  if (typeof document === "undefined") return false;
  const doc = document as WebkitDocument;
  const root = document.documentElement as WebkitElement;
  const enabled = doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? true;
  const canRequest =
    typeof root.requestFullscreen === "function" ||
    typeof root.webkitRequestFullscreen === "function";
  return Boolean(enabled && canRequest);
}

export function isAppFullscreen(): boolean {
  return fullscreenElement() !== null;
}

/** Requests fullscreen for the whole app document, hiding browser chrome. */
export async function enterAppFullscreen(): Promise<boolean> {
  if (typeof document === "undefined") return false;
  if (isAppFullscreen()) return true;
  const root = document.documentElement as WebkitElement;
  try {
    if (typeof root.requestFullscreen === "function") {
      await root.requestFullscreen({ navigationUI: "hide" });
    } else if (typeof root.webkitRequestFullscreen === "function") {
      await root.webkitRequestFullscreen();
    } else {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function exitAppFullscreen(): Promise<void> {
  if (typeof document === "undefined") return;
  const doc = document as WebkitDocument;
  try {
    if (typeof doc.exitFullscreen === "function") {
      await doc.exitFullscreen();
    } else if (typeof doc.webkitExitFullscreen === "function") {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // Ignore: the browser may already have left fullscreen.
  }
}

export async function toggleAppFullscreen(): Promise<boolean> {
  if (isAppFullscreen()) {
    await exitAppFullscreen();
    return false;
  }
  return enterAppFullscreen();
}

/** Subscribes to fullscreen enter/exit (button, keyboard and Esc exits). */
export function subscribeFullscreenChange(handler: () => void): () => void {
  document.addEventListener("fullscreenchange", handler);
  document.addEventListener("webkitfullscreenchange", handler);
  return () => {
    document.removeEventListener("fullscreenchange", handler);
    document.removeEventListener("webkitfullscreenchange", handler);
  };
}
