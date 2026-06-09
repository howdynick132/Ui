"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GetModelsModal } from "@/components/GetModelsModal";
import { AiStatusRingSpinner } from "@/components/AiStatusScan";
import { AlertModal } from "@/components/UiModal";
import { useShellUser } from "@/contexts/shell-user-context";
export type ModelRow = { name: string; parameterSize?: string; capabilities?: string[] };

function ChevronDown({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChevronRight({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <path d="M9 18l6-6-6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SearchIcon({ className }: { className?: string }) {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15zM16.5 16.5L21 21"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Upload / “out of tray” — open bracket base + arrow up (unload-from-memory affordance). */
function EjectIcon({ className }: { className?: string }) {
  return (
    <svg
      className={`block shrink-0 ${className ?? ""}`.trim()}
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M4.5 19L7 16h10l2.5 3" />
      <path d="M12 15V7.5M9 11l3-3.5 3 3.5" />
    </svg>
  );
}

/** Crisp pixel-aligned memory indicator; yellow flashes while loading or ejecting. */
function ModelMemoryDot({
  mode,
}: {
  mode: "loaded" | "busy";
}) {
  if (mode === "busy") {
    return (
      <span
        className="model-picker-memory-dot inline-flex shrink-0 items-center justify-center"
        title="Loading or unloading…"
        aria-hidden
      >
        <AiStatusRingSpinner className="h-4 w-4 text-[var(--warning)]" />
      </span>
    );
  }
  return (
    <span className="model-picker-memory-dot inline-flex shrink-0 items-center justify-center" title="Loaded in memory" aria-hidden>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
        <circle
          cx="6"
          cy="6"
          r="4"
          fill="#22c55e"
          stroke="#14532d"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </span>
  );
}

function modelRowSubtitle(m: ModelRow): string | null {
  if (m.parameterSize?.trim()) return m.parameterSize.trim();
  const caps = m.capabilities?.map((c) => c.trim()).filter(Boolean);
  if (caps?.length) return caps.slice(0, 3).join(" · ");
  return "Installed locally";
}

export function ModelPicker({
  value,
  onChange,
  models,
  loadedNames,
  disabled,
  error,
  userDefaultModel,
  onEjectRequest,
  ejectingModelName,
  loadingModelName,
  onDefaultSaved,
  onCatalogRefresh,
}: {
  value: string;
  onChange: (name: string) => void;
  models: ModelRow[];
  loadedNames: string[];
  disabled?: boolean;
  error?: string | null;
  userDefaultModel?: string | null;
  onEjectRequest: (modelName: string) => void;
  ejectingModelName?: string | null;
  loadingModelName?: string | null;
  onDefaultSaved?: (modelName: string) => void;
  onCatalogRefresh?: () => void;
}) {
  const shellUser = useShellUser();
  const [getModelsOpen, setGetModelsOpen] = useState(false);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [alertMessage, setAlertMessage] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const dropdownPanelRef = useRef<HTMLDivElement>(null);
  const [dropdownLayout, setDropdownLayout] = useState<{
    top: number;
    left: number;
    width: number;
    panelMaxHeight: number;
  } | null>(null);

  const loadedSet = useMemo(() => new Set(loadedNames), [loadedNames]);
  const installedModelNames = useMemo(() => models.map((m) => m.name), [models]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return models;
    return models.filter((m) => m.name.toLowerCase().includes(q));
  }, [models, search]);

  const displayName = value.trim() || "Select a model";

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const el = rootRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(360, vw - 32);
      let left = r.left;
      left = Math.max(12, Math.min(left, vw - width - 12));
      const gap = 8;
      const below = Math.max(0, vh - r.bottom - 12);
      const above = Math.max(0, r.top - 12);
      const preferredMax = Math.round(vh * 0.82);
      const openAbove = below < 240 && above > below;
      const panelMaxHeight = Math.max(180, Math.min(preferredMax, openAbove ? above : below));
      const top = openAbove
        ? Math.max(12, r.top - panelMaxHeight - gap)
        : Math.min(r.bottom + gap, vh - panelMaxHeight - 12);
      setDropdownLayout({ top, left, width, panelMaxHeight });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      if (rootRef.current?.contains(t)) return;
      if (dropdownPanelRef.current?.contains(t)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  /** Keep list + loaded-memory dots in sync while the picker or download UI is open (new pulls, Ollama unloads). */
  useEffect(() => {
    if (!open && !getModelsOpen) return;
    if (!onCatalogRefresh) return;
    onCatalogRefresh();
    const id = window.setInterval(() => {
      onCatalogRefresh();
    }, 4500);
    return () => window.clearInterval(id);
  }, [open, getModelsOpen, onCatalogRefresh]);

  const openDownloadPanel = useCallback(() => {
    setOpen(false);
    setGetModelsOpen(true);
  }, []);

  const setAsDefault = useCallback(async () => {
    const m = value.trim();
    if (!m) return;
    try {
      const r = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ defaultModel: m }),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        setAlertMessage(j.error ?? "Could not save default");
        return;
      }
      onDefaultSaved?.(value.trim());
    } catch {
      setAlertMessage("Network error");
    }
  }, [value, onDefaultSaved]);

  function selectModel(name: string) {
    onChange(name);
    setOpen(false);
    setSearch("");
  }

  const dropdownPanel =
    open && dropdownLayout ? (
      <div
        ref={dropdownPanelRef}
        role="listbox"
        className="model-picker-panel fixed z-[1100]"
        style={{
          top: dropdownLayout.top,
          left: dropdownLayout.left,
          width: dropdownLayout.width,
          maxHeight: dropdownLayout.panelMaxHeight,
        }}
      >
        {models.length > 0 ? (
          <div className="model-picker-search-wrap">
            <div className="model-picker-search">
              <SearchIcon className="shrink-0 opacity-70" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search models"
                className="min-w-0 flex-1 bg-transparent text-sm text-[var(--foreground)] outline-none placeholder:text-[var(--muted)]"
              />
            </div>
          </div>
        ) : null}
        <div className="model-picker-list">
          {models.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-[var(--muted)]">
              No models installed yet
            </p>
          ) : filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-[var(--muted)]">No models found</p>
          ) : (
            filtered.map((m) => {
              const selected = m.name === value;
              const loaded = loadedSet.has(m.name);
              const busy =
                (!!ejectingModelName && ejectingModelName === m.name) ||
                (!!loadingModelName && loadingModelName === m.name);
              const subtitle = modelRowSubtitle(m);
              return (
                <div
                  key={m.name}
                  role="option"
                  aria-selected={selected}
                  className={`model-picker-row ${selected ? "model-picker-row-selected" : ""}`}
                >
                  <button
                    type="button"
                    onClick={() => selectModel(m.name)}
                    className="model-picker-row-select"
                  >
                    <span className="model-picker-row-title">{m.name}</span>
                    <span className="model-picker-row-desc">{subtitle}</span>
                  </button>
                  <div className="model-picker-row-actions">
                    {busy ? <ModelMemoryDot mode="busy" /> : loaded ? <ModelMemoryDot mode="loaded" /> : null}
                    {loaded ? (
                      <button
                        type="button"
                        title="Unload model from memory"
                        disabled={!!ejectingModelName}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onEjectRequest(m.name);
                        }}
                        className="model-picker-eject-btn"
                      >
                        <EjectIcon />
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
        {shellUser ? (
          <div className="model-picker-footer">
            {value.trim() ? (
              <button
                type="button"
                disabled={disabled || !value.trim()}
                onClick={(e) => {
                  e.preventDefault();
                  void setAsDefault();
                }}
                className="model-picker-default-link disabled:opacity-40"
              >
                Set as default
                {userDefaultModel && value.trim() === userDefaultModel ? (
                  <span className="ml-1">(current)</span>
                ) : null}
              </button>
            ) : null}
            <button type="button" onClick={openDownloadPanel} className="model-picker-footer-btn">
              <span>Download models</span>
              <ChevronRight className="shrink-0 opacity-60" />
            </button>
          </div>
        ) : null}
      </div>
    ) : null;

  return (
    <>
      <div ref={rootRef} className="relative flex min-w-0 flex-1 flex-col">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((o) => !o)}
          className="model-picker-trigger outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50"
          aria-expanded={open}
          aria-haspopup="listbox"
        >
          <span className="model-picker-trigger-name">{displayName}</span>
          <ChevronDown
            className={`model-picker-trigger-chevron transition ${open ? "rotate-180" : ""}`}
          />
        </button>

        {error ? <p className="mt-1 text-xs text-[var(--muted)]">{error}</p> : null}
      </div>

      {typeof document !== "undefined" && dropdownPanel
        ? createPortal(dropdownPanel, document.body)
        : null}

      <GetModelsModal
        open={getModelsOpen}
        onClose={() => setGetModelsOpen(false)}
        onCatalogRefresh={onCatalogRefresh}
        installedModelNames={installedModelNames}
        onModelDeleted={(name) => {
          if (value.trim() === name.trim()) onChange("");
        }}
      />

      <AlertModal
        open={!!alertMessage}
        message={alertMessage ?? ""}
        onClose={() => setAlertMessage(null)}
      />
    </>
  );
}
