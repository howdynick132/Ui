/**
 * Copy plain text. Uses the Clipboard API in secure contexts; falls back to
 * execCommand for HTTP, embedded WebViews, or browsers without clipboard.
 */
export async function copyTextToClipboard(text: string): Promise<void> {
  if (typeof window === "undefined") {
    throw new Error("Clipboard is not available");
  }

  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      /* try fallback */
    }
  }

  const ok = copyViaHiddenTextarea(text);
  if (!ok) {
    throw new Error("Copy is not supported in this environment");
  }
}

function copyViaHiddenTextarea(text: string): boolean {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.left = "-9999px";
  ta.style.top = "0";
  ta.setAttribute("aria-hidden", "true");
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  ta.setSelectionRange(0, text.length);
  let success = false;
  try {
    success = document.execCommand("copy");
  } finally {
    document.body.removeChild(ta);
  }
  return success;
}
