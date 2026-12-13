import { useEffect, useMemo, useState } from "react";
import { Phone, Search } from "lucide-react";
import { SkeletonCards } from "./motion/Loaders";
import { Badge, Button, Card, StatePanel } from "./kit/Kit";
import { withoutSensitiveLocations } from "../../../shared/sensitiveLocations";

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
  },
} as const;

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
  // Alphabetical by city, then name — never ranked by a provider score.
  const displayed = resources.filter((resource) => {
    const matchesCity = city === ALL || resource.city === city;
    const searchTarget = `${resource.name} ${resource.programName || ""} ${resource.category} ${resource.city} ${resource.address} ${resource.phone}`.toLowerCase();
    return matchesCity && searchTarget.includes(search.trim().toLowerCase());
  }).sort((a, b) => (a.city || "").localeCompare(b.city || "") || a.name.localeCompare(b.name));

  const Heading = embedded ? "h2" : "h1";

  return (
    <div className={`zs-page zs-theme-fade ${embedded ? "" : "zs-frame"}`.trim()}>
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
          <p className="zs-field__hint" role="status" aria-live="polite">{displayed.length} {copy.count}</p>
        </Card>

        {error ? <StatePanel kind="error" title={copy.loadError} action={<Button tone="secondary" onClick={() => void fetchDirectory()}>{copy.refresh}</Button>} /> : null}

        {loading ? <SkeletonCards count={6} label={copy.loading} /> : displayed.length ? (
          <div className="zs-directory-grid zs-stagger">
            {displayed.map((resource) => (
              <Card as="article" key={resource.id} className="zs-directory-card" aria-labelledby={`gb-${resource.id}`}>
                <div className="zs-card__row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                  <p className="zs-eyebrow">{resource.category}</p>
                  <Badge tone={resource.verified ? "success" : "warning"}>{resource.verified ? copy.checked : copy.notChecked}</Badge>
                </div>
                <h3 id={`gb-${resource.id}`} className="zs-card__title">{resource.name}</h3>
                {resource.programName && <p className="zs-card__sub">{resource.programName}</p>}
                <p className="zs-card__sub">{resource.address || copy.noAddress} · {resource.city}</p>
                <div className="zs-directory-bring">{resource.operatingSchedule || resource.hours || copy.noHours}</div>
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
