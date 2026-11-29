import { useEffect, useId, useState } from "react";
import {
  EMERGENCY_KIT_ITEMS,
  loadEmergencyKitIds,
  saveEmergencyKitIds,
  type StorageLike,
} from "../../domain/education";

function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function KitItemIcon({ itemId }: { readonly itemId: string }) {
  return (
    <svg viewBox="0 0 36 36" width="32" height="32" aria-hidden="true">
      <rect x="2" y="2" width="32" height="32" rx="9" fill="#fff8f5" stroke="#ff706f" strokeWidth="1.5" />
      {itemId === "water" && (
        <path d="M18 9 C18 9 12 16 12 21 A6 6 0 0 0 24 21 C24 16 18 9 18 9 Z" fill="#bae6fd" stroke="#0284c7" strokeWidth="1.8" />
      )}
      {itemId === "food" && (
        <g>
          <rect x="10" y="12" width="16" height="14" rx="2" fill="#ffe8de" stroke="#b9114a" strokeWidth="1.8" />
          <line x1="10" y1="17" x2="26" y2="17" stroke="#b9114a" strokeWidth="1.5" />
        </g>
      )}
      {itemId === "first-aid" && (
        <g>
          <rect x="9" y="11" width="18" height="14" rx="3" fill="#ffffff" stroke="#b9114a" strokeWidth="1.8" />
          <path d="M18 14 V22 M14 18 H22" stroke="#b9114a" strokeWidth="2.4" strokeLinecap="round" />
        </g>
      )}
      {itemId === "hygiene" && (
        <g>
          <rect x="12" y="13" width="12" height="12" rx="4" fill="#e6f6f4" stroke="#0f766e" strokeWidth="1.8" />
          <line x1="18" y1="9" x2="18" y2="13" stroke="#0f766e" strokeWidth="2" />
        </g>
      )}
      {itemId === "flashlight" && (
        <g>
          <rect x="11" y="15" width="11" height="6" rx="2" fill="#101b2d" />
          <polygon points="22,14 27,12 27,24 22,22" fill="#f59e0b" />
        </g>
      )}
      {itemId === "radio-whistle" && (
        <g>
          <rect x="10" y="14" width="16" height="11" rx="2.5" fill="#ffe8de" stroke="#101b2d" strokeWidth="1.8" />
          <line x1="14" y1="14" x2="20" y2="9" stroke="#101b2d" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="21" cy="19.5" r="2.2" fill="#b9114a" />
        </g>
      )}
      {itemId === "warmth" && (
        <path d="M10 14 H26 V23 H10 Z M13 18 H23" fill="#ffe4d6" stroke="#d95f02" strokeWidth="1.8" strokeLinejoin="round" />
      )}
      {itemId === "docs-cash" && (
        <g>
          <rect x="10" y="11" width="16" height="14" rx="2" fill="#ffffff" stroke="#2563eb" strokeWidth="1.8" />
          <circle cx="15" cy="17" r="2" fill="#2563eb" />
          <line x1="19" y1="16" x2="23" y2="16" stroke="#2563eb" strokeWidth="1.6" />
          <line x1="14" y1="21" x2="23" y2="21" stroke="#2563eb" strokeWidth="1.6" />
        </g>
      )}
    </svg>
  );
}

export default function EmergencyKitChecklist() {
  const headingId = useId();
  const [checkedIds, setCheckedIds] = useState<readonly string[]>(() =>
    loadEmergencyKitIds(getBrowserStorage()),
  );

  useEffect(() => {
    saveEmergencyKitIds(getBrowserStorage(), checkedIds);
  }, [checkedIds]);

  const totalCount = EMERGENCY_KIT_ITEMS.length;
  const preparedCount = checkedIds.length;
  const pct = Math.round((preparedCount / totalCount) * 100);

  const toggleItem = (id: string) => {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleReset = () => {
    setCheckedIds([]);
    saveEmergencyKitIds(getBrowserStorage(), []);
  };

  return (
    <section id="prep-mochila" className="panel edu-story-card" aria-labelledby={headingId}>
      <div className="edu-card-header">
        <div>
          <span className="edu-question-tag">Checklist interactivo · Primeras 24 horas (INDECI)</span>
          <h3 id={headingId} className="edu-card-title">
            Prepara tu Mochila de Emergencia paso a paso
          </h3>
          <p className="edu-card-lead">
            Marca los elementos que ya verificaste en casa. El contenido y el peso dependen de las necesidades de tu familia y de las indicaciones locales. Tu avance se guarda
            únicamente en tu navegador.
          </p>
        </div>

        <div className="kit-progress-controls">
          <div className="kit-progress-readout mono" data-testid="kit-progress-counter">
            <strong>{preparedCount}</strong> / {totalCount} elementos preparados
          </div>
          <button
            type="button"
            className="chip-btn"
            onClick={handleReset}
            disabled={preparedCount === 0}
          >
            Reiniciar lista
          </button>
        </div>
      </div>

      <div
        className="kit-progress-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={totalCount}
        aria-valuenow={preparedCount}
        aria-label="Progreso de mochila de emergencia"
      >
        <div className="kit-progress-bar" style={{ width: `${pct}%` }} />
      </div>

      <div className="kit-items-grid">
        {EMERGENCY_KIT_ITEMS.map((item) => {
          const isChecked = checkedIds.includes(item.id);
          return (
            <label
              key={item.id}
              className={`kit-item-card ${isChecked ? "is-checked" : ""}`}
            >
              <input
                type="checkbox"
                className="kit-checkbox"
                checked={isChecked}
                onChange={() => toggleItem(item.id)}
              />
              <KitItemIcon itemId={item.id} />
              <div className="kit-item-text">
                <span className="kit-item-cat mono">{item.category}</span>
                <strong className="kit-item-name">{item.name}</strong>
                <span className="kit-item-detail">{item.detail}</span>
              </div>
              <span className="kit-state-pill mono" aria-hidden="true">
                {isChecked ? "Listo ✓" : "Pendiente"}
              </span>
            </label>
          );
        })}
      </div>

      <p className="edu-caveat-inline">
        <strong>Adapta la mochila a tu familia:</strong> agrega artículos específicos para bebés (pañales, fórmula),
        adultos mayores, medicación crónica, gafas de repuesto o mascotas. Completar esta lista mejora tu preparación
        inicial, pero no garantiza protección total ni sustituye las indicaciones de las autoridades locales.
      </p>
    </section>
  );
}
