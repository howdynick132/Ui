"use client";

import { bytesToGb, STORAGE_SEGMENTS, storageBarPercentsOfTotal } from "@/lib/storage-bar";

type StorageData = {
  size: number;
  used: number;
  use: number;
  breakdown: {
    systemBytes: number;
    modelsBytes: number;
    userDataBytes: number;
  } | null;
};

export function StorageBar({ storage }: { storage: StorageData | null }) {
  if (!storage) {
    return <p className="text-sm text-[var(--muted)]">Storage information unavailable.</p>;
  }

  const br = storage.breakdown;
  const barPercents = storageBarPercentsOfTotal(storage.size, storage.used, br);
  const diskPct = Math.min(100, Math.max(0, storage.use));
  const storageFreeBytes = Math.max(0, storage.size - storage.used);

  const legendRows =
    barPercents.mode === "full" && br
      ? [
          { label: "System", bytes: br.systemBytes, swatch: STORAGE_SEGMENTS.system },
          { label: "Models", bytes: br.modelsBytes, swatch: STORAGE_SEGMENTS.models },
          { label: "Chats & user data", bytes: br.userDataBytes, swatch: STORAGE_SEGMENTS.userData },
          { label: "Free", bytes: storageFreeBytes, swatch: STORAGE_SEGMENTS.free },
        ]
      : [
          { label: "Used", bytes: storage.used, swatch: STORAGE_SEGMENTS.usedSimple },
          { label: "Free", bytes: storageFreeBytes, swatch: STORAGE_SEGMENTS.free },
        ];

  return (
    <div className="storage-bar w-full min-w-0">
      <div className="storage-bar-summary">
        <span className="storage-bar-pct tabular-nums">{diskPct.toFixed(1)}%</span>
        <span className="storage-bar-used tabular-nums">
          {bytesToGb(storage.used)} of {bytesToGb(storage.size)} used
        </span>
      </div>

      {barPercents.mode !== "empty" ? (
        <>
          <div
            className="storage-bar-track"
            role="img"
            aria-label="Disk usage"
          >
            {barPercents.mode === "simple" && barPercents.sys > 0 ? (
              <div
                className={`storage-bar-segment ${STORAGE_SEGMENTS.usedSimple}`}
                style={{ width: `${barPercents.sys}%` }}
              />
            ) : null}
            {barPercents.mode === "full" ? (
              <>
                <div
                  className={`storage-bar-segment ${STORAGE_SEGMENTS.system}`}
                  style={{ width: `${barPercents.sys}%` }}
                />
                <div
                  className={`storage-bar-segment ${STORAGE_SEGMENTS.models}`}
                  style={{ width: `${barPercents.mod}%` }}
                />
                <div
                  className={`storage-bar-segment ${STORAGE_SEGMENTS.userData}`}
                  style={{ width: `${barPercents.usr}%` }}
                />
              </>
            ) : null}
            {barPercents.free > 0 ? (
              <div
                className={`storage-bar-segment ${STORAGE_SEGMENTS.free}`}
                style={{ width: `${barPercents.free}%` }}
              />
            ) : null}
          </div>

          <div className="storage-bar-legend" aria-hidden>
            {legendRows.map((row) => (
              <span key={row.label} className="storage-bar-legend-item">
                <span className={`storage-bar-dot ${row.swatch}`} />
                <span className="storage-bar-legend-label">{row.label}</span>
                <span className="storage-bar-legend-value tabular-nums">{bytesToGb(row.bytes)}</span>
              </span>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
