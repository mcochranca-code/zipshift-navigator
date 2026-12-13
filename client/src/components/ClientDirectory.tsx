import { useEffect, useMemo, useState } from "react";
import { SkeletonCards } from "./motion/Loaders";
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

const ZIPSHIFT_LOGO = "/manus-storage/zipshift_logo_cleaned_354ed835.png";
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
    <div className={`min-h-screen bg-[var(--zs-theme-surface-muted,#f7f9fc)] text-[#142846] ${embedded ? "px-4 py-4" : "px-4 py-6 md:px-8 lg:px-12"}`}>
      <div className="mx-auto max-w-6xl">
        <header className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--zs-color-border)] pb-4">
          <div>
            {!embedded && <img onError={(event) => { event.currentTarget.style.display = "none"; }} src={ZIPSHIFT_LOGO} alt="ZipShift" className="h-8 w-auto" />}
            <Heading className={`${embedded ? "text-xl" : "mt-3 text-3xl"} font-black tracking-tight text-[var(--zs-theme-title,#142846)]`}>{copy.title}</Heading>
            <p className="mt-1 text-sm text-[var(--zs-theme-muted)]">{copy.intro}</p>
            <p className="mt-1 text-sm font-semibold text-[var(--zs-color-warning-text)]">{copy.noGuarantee}</p>
          </div>
          {!embedded && <button type="button" onClick={onBack} className="min-h-11 rounded-lg border border-[var(--zs-color-border-strong)] bg-[var(--zs-theme-surface)] px-4 py-2 text-sm font-bold text-[var(--zs-theme-text)] hover:bg-[var(--zs-theme-surface-muted)]">{copy.back}</button>}
        </header>

        <section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-4 shadow-sm">
          <div className="flex flex-col gap-3 md:flex-row">
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label={copy.searchLabel} className="min-h-12 flex-1 rounded-lg border border-[var(--zs-color-border-strong)] px-4 py-3 text-base outline-none focus:border-brand" placeholder={copy.searchPlaceholder} />
            <select value={city} onChange={(event) => setCity(event.target.value)} aria-label={copy.cityLabel} className="min-h-12 rounded-lg border border-[var(--zs-color-border-strong)] bg-[var(--zs-theme-surface)] px-3 py-3 text-base font-semibold outline-none focus:border-brand"><option value={ALL}>{copy.allCities}</option>{cities.map((item) => <option key={item} value={item}>{item}</option>)}</select>
            <button type="button" onClick={() => void fetchDirectory()} className="min-h-12 rounded-lg bg-brand px-5 py-3 text-sm font-bold text-on-brand hover:bg-brand-strong">{copy.refresh}</button>
          </div>
        </section>

        {error && <div role="alert" className="mt-5 rounded-lg border border-[color-mix(in_srgb,var(--zs-color-danger)_35%,transparent)] bg-[var(--zs-color-danger-soft)] p-3 text-sm text-[var(--zs-color-danger-text)]">{copy.loadError}</div>}

        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {loading ? <SkeletonCards className="col-span-full" count={6} label={copy.loading} /> : displayed.map((resource) => (
            <article key={resource.id} className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[12px] font-bold uppercase tracking-wide text-[var(--zs-theme-muted)]">{resource.category}</p>
                <span className={`rounded px-2 py-1 text-[12px] font-bold ${resource.verified ? "bg-[var(--zs-color-success-soft)] text-[var(--zs-color-success-text)]" : "bg-[var(--zs-color-warning-soft)] text-[var(--zs-color-warning-text)]"}`}>{resource.verified ? copy.checked : copy.notChecked}</span>
              </div>
              <h3 className="mt-3 text-lg font-black leading-6 text-[var(--zs-theme-title,#142846)]">{resource.name}</h3>
              {resource.programName && <p className="mt-1 text-sm text-[var(--zs-theme-muted)]">{resource.programName}</p>}
              <p className="mt-2 text-sm text-[var(--zs-theme-muted)]">{resource.address || copy.noAddress}</p>
              <p className="mt-1 text-sm text-[var(--zs-theme-muted)]">{resource.city}</p>
              <div className="mt-4 rounded-lg bg-[var(--zs-theme-surface-muted)] p-3 text-sm leading-5 text-[var(--zs-theme-text)]">{resource.operatingSchedule || resource.hours || copy.noHours}</div>
              {resource.scheduleSource && <p className="mt-2 text-xs font-semibold text-brand-strong">{copy.scheduleSource} {resource.scheduleSource}</p>}
              {resource.directoryReferences.length > 0 && <p className="mt-2 text-xs font-semibold text-brand-strong">{copy.greenbookReference} {resource.directoryReferences.join(", ")}</p>}
              <div className="mt-5 flex gap-3">
                {resource.phone ? <a href={`tel:${resource.phone.replace(/[^0-9+]/g, "")}`} className="flex min-h-11 flex-1 items-center justify-center rounded-lg bg-brand px-3 py-2.5 text-center text-sm font-bold text-on-brand hover:bg-brand-strong">{copy.call}</a> : <span className="flex min-h-11 flex-1 items-center justify-center rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 text-sm font-semibold text-[var(--zs-theme-muted)]">{copy.noPhone}</span>}
              </div>
            </article>
          ))}
          {!loading && !error && !displayed.length && <div className="col-span-full rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-10 text-center text-sm text-[var(--zs-theme-muted)]">{copy.empty}</div>}
        </div>
      </div>
    </div>
  );
}
