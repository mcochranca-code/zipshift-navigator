import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Clock3, MapPin, Phone, Search } from "lucide-react";
import { SkeletonCards } from "./motion/Loaders";
import { Button, Card, StatePanel } from "./kit/Kit";
import { withoutSensitiveLocations } from "../../../shared/sensitiveLocations";
import { DIRECTORY_CATEGORY_LABELS } from "../../../shared/directoryText";
import type { DirectoryCategory } from "../../../shared/directory";

interface DirectoryRecord {
  id: string;
  source: "navigator" | "attached-directory";
  name: string;
  programName: string | null;
  category: string;
  city: string;
  address: string;
  phone: string;
  hours: string | null;
  verified: boolean;
  // The retired provider score is gone from the API; listings are never scored or ranked (brief (e)2).
  directoryReferences: string[];
  operatingSchedule?: string | null;
  scheduleSource?: string | null;
}

interface ClientDirectoryProps {
  onBack: () => void;
  language?: "en" | "es";
  /** Inside the GreenBook section, whose header already carries the title and Back. */
  embedded?: boolean;
}

import { BRAND } from "../lib/brand";

const ZIPSHIFT_LOGO = BRAND.zipshiftLogo;
const ZIPSHIFT_LOGO_ON_DARK = BRAND.zipshiftLogoOnDark;
const ALL = "__all__";

/** GreenBook directory copy (brief (c)8: every client string in English and Spanish). */
export const DIRECTORY_COPY = {
  en: {
    title: "Full Service Directory",
    intro: "Navigator listings and GreenBook records in one list, without duplicates.",
    noGuarantee: "A listing does not guarantee service. Call before you go.",
    back: "Back",
    searchLabel: "Search the directory",
    searchPlaceholder: "Name, service, or city",
    cityLabel: "City",
    allCities: "All cities",
    refresh: "Refresh",
    loading: "Loading the directory…",
    loadError: "We couldn't load the directory. Try again.",
    checked: "Checked by staff",
    notChecked: "Not checked — call to confirm",
    noAddress: "Address not publicly stated",
    noHours: "Call the provider to confirm hours and whether they are taking people now.",
    scheduleSource: "Schedule source:",
    greenbookReference: "GreenBook reference:",
    call: "Call provider",
    noPhone: "Phone not publicly stated",
    empty: "No directory records match your filters.",
    count: "places",
    browseByNeed: "Browse by need",
    allNeeds: "All",
    beforeYouGo: "Before You Go",
    beforeIntro: "Plan ahead to save time.",
    checklist: ["Call or check hours", "Bring documents you may need", "Ask who the service is for", "Plan your route", "Know what to expect"],
    callFirst: "Call first to confirm hours, documents, and walk-in availability.",
    addressLabel: "Address",
    hoursLabel: "Hours",
    statusLabel: "Status",
  },
  es: {
    title: "Directorio completo de servicios",
    intro: "Los lugares del navegador y los registros de GreenBook en una sola lista, sin repetidos.",
    noGuarantee: "Estar en la lista no garantiza el servicio. Llame antes de ir.",
    back: "Atrás",
    searchLabel: "Buscar en el directorio",
    searchPlaceholder: "Nombre, servicio o ciudad",
    cityLabel: "Ciudad",
    allCities: "Todas las ciudades",
    refresh: "Actualizar",
    loading: "Cargando el directorio…",
    loadError: "No pudimos cargar el directorio. Inténtelo de nuevo.",
    checked: "Revisado por personal",
    notChecked: "No revisado — llame para confirmar",
    noAddress: "No dan la dirección públicamente",
    noHours: "Llame al lugar para confirmar el horario y si están recibiendo personas ahora.",
    scheduleSource: "Fuente del horario:",
    greenbookReference: "Referencia de GreenBook:",
    call: "Llamar al lugar",
    noPhone: "No dan el teléfono públicamente",
    empty: "Ningún registro coincide con sus filtros.",
    count: "lugares",
    browseByNeed: "Buscar por necesidad",
    allNeeds: "Todos",
    beforeYouGo: "Antes de ir",
    beforeIntro: "Planee antes para ahorrar tiempo.",
    checklist: ["Llame o revise el horario", "Traiga los documentos que pueda necesitar", "Pregunte para quién es el servicio", "Planee su ruta", "Sepa qué esperar"],
    callFirst: "Llame primero para confirmar el horario, los documentos y si atienden sin cita.",
    addressLabel: "Dirección",
    hoursLabel: "Horario",
    statusLabel: "Estado",
  },
} as const;

/** English or Spanish label for a directory need code (for example "recovery"); older free-text categories show as stored. */
export function needLabel(category: string, language: "en" | "es") {
  const labels = DIRECTORY_CATEGORY_LABELS[category as DirectoryCategory];
  return labels ? labels[language] : category;
}

async function loadDirectory() {
  const response = await fetch("/api/resources/canonical", { credentials: "include" });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(data?.error || "directory_unavailable");
  // Sensitive-location services (DV and similar) never appear in the public directory.
  return withoutSensitiveLocations(data.resources as DirectoryRecord[]);
}

export default function ClientDirectory({ onBack, language = "en", embedded = false }: ClientDirectoryProps) {
  const copy = DIRECTORY_COPY[language];
  const [resources, setResources] = useState<DirectoryRecord[]>([]);
  const [search, setSearch] = useState("");
  const [city, setCity] = useState(ALL);
  const [need, setNeed] = useState(ALL);
  // Before You Go ticks are a personal reminder on this device only; nothing is saved or sent.
  const [ticked, setTicked] = useState<boolean[]>(() => copy.checklist.map(() => false));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const fetchDirectory = async () => {
    setLoading(true);
    setError(false);
    try {
      setResources(await loadDirectory());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void fetchDirectory(); }, []);

  const cities = useMemo(() => Array.from(new Set(resources.map((resource) => resource.city))).sort(), [resources]);
  const needs = useMemo(() => Array.from(new Set(resources.map((resource) => resource.category).filter(Boolean))).sort((a, b) => needLabel(a, language).localeCompare(needLabel(b, language))), [resources, language]);
  // Alphabetical by city, then name — never ranked by a provider score.
  const displayed = resources.filter((resource) => {
    const matchesCity = (city === ALL || resource.city === city) && (need === ALL || resource.category === need);
    const searchTarget = `${resource.name} ${resource.programName || ""} ${resource.category} ${resource.city} ${resource.address} ${resource.phone}`.toLowerCase();
    return matchesCity && searchTarget.includes(search.trim().toLowerCase());
  }).sort((a, b) => (a.city || "").localeCompare(b.city || "") || a.name.localeCompare(b.name));

  const Heading = embedded ? "h2" : "h1";

  return (
    <div className={`zs-page zs-gb-page zs-theme-fade ${embedded ? "" : "zs-frame"}`.trim()}>
      <div className="zs-page__body zs-page__body--wide">
        <header className="zs-staff-header">
          <div>
            {!embedded && <>
              <img className="zs-brand-light-only" src={ZIPSHIFT_LOGO} alt="ZipShift" style={{ height: 40, width: "auto" }} />
              <img className="zs-brand-dark-only" src={ZIPSHIFT_LOGO_ON_DARK} alt="ZipShift" style={{ height: 40, width: "auto" }} />
            </>}
            <Heading className="zs-page-title">{copy.title}</Heading>
            <p>{copy.intro}</p>
            <p className="zs-notice zs-notice--warning" role="note" style={{ marginTop: 8 }}>{copy.noGuarantee}</p>
          </div>
          {!embedded && <Button tone="secondary" onClick={onBack}>{copy.back}</Button>}
        </header>

        <Card className="zs-directory-controls" aria-label={copy.searchLabel}>
          <div className="zs-directory-search" style={{ gridTemplateColumns: undefined }}>
            <label className="zs-field zs-directory-search__q"><span className="zs-sr-only">{copy.searchLabel}</span>
              <span className="zs-directory-search__wrap"><Search size={18} aria-hidden="true" /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label={copy.searchLabel} placeholder={copy.searchPlaceholder} /></span>
            </label>
            <label className="zs-field"><span className="zs-sr-only">{copy.cityLabel}</span>
              <select value={city} onChange={(event) => setCity(event.target.value)} aria-label={copy.cityLabel}><option value={ALL}>{copy.allCities}</option>{cities.map((item) => <option key={item} value={item}>{item}</option>)}</select>
            </label>
            <Button tone="secondary" onClick={() => void fetchDirectory()}>{copy.refresh}</Button>
          </div>
          {needs.length > 0 && (
            <div role="group" aria-labelledby="gb-needs-label">
              <h3 id="gb-needs-label" className="zs-gb-section-label">{copy.browseByNeed}</h3>
              <div className="zs-chip-row zs-gb-needs">
                {[ALL, ...needs].map((item) => (
                  <button key={item} type="button" className="zs-chip" aria-pressed={need === item} onClick={() => setNeed(item)}>{item === ALL ? copy.allNeeds : needLabel(item, language)}</button>
                ))}
              </div>
            </div>
          )}
          <p className="zs-field__hint" role="status" aria-live="polite">{displayed.length} {copy.count}</p>
        </Card>

        <Card as="section" className="zs-gb-before" aria-labelledby="gb-before-title">
          <h3 id="gb-before-title" className="zs-gb-before__title">{copy.beforeYouGo}</h3>
          <p className="zs-gb-before__intro">{copy.beforeIntro}</p>
          <ul className="zs-gb-before__list">
            {copy.checklist.map((item, index) => (
              <li key={item}>
                <label className="zs-gb-before__item">
                  <input type="checkbox" checked={ticked[index] ?? false} onChange={(event) => setTicked((current) => current.map((value, i) => (i === index ? event.target.checked : value)))} />
                  <span>{item}</span>
                </label>
              </li>
            ))}
          </ul>
          <p className="zs-gb-before__note">{copy.callFirst}</p>
        </Card>

        {error ? <StatePanel kind="error" title={copy.loadError} action={<Button tone="secondary" onClick={() => void fetchDirectory()}>{copy.refresh}</Button>} /> : null}

        {loading ? <SkeletonCards count={6} label={copy.loading} /> : displayed.length ? (
          <div className="zs-directory-grid zs-stagger">
            {displayed.map((resource) => (
              <Card as="article" key={resource.id} className="zs-directory-card zs-gb-card" aria-labelledby={`gb-${resource.id}`}>
                {resource.category && <div className="zs-gb-card__tags"><span className="zs-gb-tag">{needLabel(resource.category, language)}</span></div>}
                <h3 id={`gb-${resource.id}`} className="zs-card__title zs-gb-card__title">{resource.name}</h3>
                {resource.programName && <p className="zs-card__sub">{resource.programName}</p>}
                <ul className="zs-gb-facts">
                  <li><MapPin size={18} aria-hidden="true" /><span><span className="zs-sr-only">{copy.addressLabel}: </span>{resource.address || copy.noAddress} · {resource.city}</span></li>
                  <li><Clock3 size={18} aria-hidden="true" /><span><strong>{copy.hoursLabel}</strong><span className="zs-gb-facts__value">{resource.operatingSchedule || resource.hours || copy.noHours}</span></span></li>
                  <li className={`zs-gb-status zs-gb-status--${resource.verified ? "checked" : "unchecked"}`}>
                    <span className="zs-gb-status__icon" aria-hidden="true">{resource.verified ? <Check size={14} strokeWidth={3} /> : <AlertTriangle size={14} strokeWidth={2.5} />}</span>
                    <span><strong>{copy.statusLabel}</strong><span className="zs-gb-facts__value">{resource.verified ? copy.checked : copy.notChecked}</span></span>
                  </li>
                </ul>
                {resource.scheduleSource && <p className="zs-field__hint">{copy.scheduleSource} {resource.scheduleSource}</p>}
                {resource.directoryReferences.length > 0 && <p className="zs-field__hint">{copy.greenbookReference} {resource.directoryReferences.join(", ")}</p>}
                <div className="zs-btn-row">
                  {resource.phone ? <a href={`tel:${resource.phone.replace(/[^0-9+]/g, "")}`} className="zs-btn zs-btn--primary zs-btn--block"><Phone size={16} aria-hidden="true" /> {copy.call}</a> : <span className="zs-btn zs-btn--ghost zs-btn--block" aria-disabled="true">{copy.noPhone}</span>}
                </div>
              </Card>
            ))}
          </div>
        ) : !error ? <StatePanel kind="empty" title={copy.empty} /> : null}
      </div>
    </div>
  );
}
