import { useMemo, useState } from "react";
import { CalendarPlus, ChevronLeft, ExternalLink, HeartPulse } from "lucide-react";
import { Badge, Button, Card, StatePanel } from "./kit/Kit";
import { downloadReminders } from "../lib/reminders";
import { COVERAGE_EDITIONS } from "../../../shared/coverage-updates";
import {
  COVERAGE_PLANS,
  currentEdition,
  filterCoverageItems,
  isCalendarable,
  localIsoDate,
  orderCoverageItems,
  sortEditions,
  type CoverageCategory,
  type CoverageEdition,
  type CoverageItem,
  type CoveragePlan,
} from "../../../shared/coverageUpdates";
import type { Reminder } from "../../../shared/reminders";

/*
 * Monthly "Coverage updates": HPSJ, Health Net, Medi-Cal (DHCS) and CalAIM reminders for
 * Stanislaus, San Joaquin and Merced. Content is static (shared/coverage-updates/*.json), so the
 * screen works offline and makes no network call. "Add to calendar" builds an .ics in the browser
 * with the Keep-it reminder helper (shared/reminders.ts).
 */

type Lang = "en" | "es";

export const COVERAGE_COPY = {
  en: {
    eyebrow: "Medi-Cal in Stanislaus, San Joaquin and Merced",
    title: "Coverage updates",
    subtitle: "Each month: what is changing with HPSJ, Health Net, Medi-Cal and CalAIM, and what to do.",
    back: "Go back",
    published: "Posted",
    filterLabel: "Show updates for",
    all: "All plans",
    showing: "Showing",
    of: "of",
    updates: "updates",
    starts: "Starts or due",
    noDate: "Reminder, no set date",
    counties: "Counties",
    whatToDo: "What to do",
    source: "Source",
    checked: "Checked",
    moreSources: "More official sources",
    addToCalendar: "Add to calendar",
    calendarAdded: "Calendar file downloaded. Open it to add the date to your calendar.",
    empty: "No updates for this plan this month.",
    showAll: "Show all plans",
    archiveTitle: "Past editions",
    archiveEmpty: "No past editions yet. This is the first one.",
    viewEdition: "Open",
    current: "This month",
    backToCurrent: "Back to this month",
    viewing: "You are looking at a past edition.",
    noEditions: "No coverage updates yet.",
    footer: "We only use official sources: the state (DHCS), the county, and the health plans. This is not legal advice. If a letter you get says something different, follow the letter and call the number on it.",
    spanishNote: "",
    newTab: "opens in a new tab",
  },
  es: {
    eyebrow: "Medi-Cal en Stanislaus, San Joaquin y Merced",
    title: "Novedades de cobertura",
    subtitle: "Cada mes: qué cambia con HPSJ, Health Net, Medi-Cal y CalAIM, y qué hacer.",
    back: "Volver",
    published: "Publicado",
    filterLabel: "Mostrar novedades de",
    all: "Todos los planes",
    showing: "Mostrando",
    of: "de",
    updates: "novedades",
    starts: "Empieza o vence",
    noDate: "Recordatorio, sin fecha fija",
    counties: "Condados",
    whatToDo: "Qué hacer",
    source: "Fuente",
    checked: "Revisado",
    moreSources: "Más fuentes oficiales",
    addToCalendar: "Agregar al calendario",
    calendarAdded: "Se descargó el archivo del calendario. Ábralo para agregar la fecha a su calendario.",
    empty: "No hay novedades de este plan este mes.",
    showAll: "Ver todos los planes",
    archiveTitle: "Ediciones anteriores",
    archiveEmpty: "Todavía no hay ediciones anteriores. Esta es la primera.",
    viewEdition: "Abrir",
    current: "Este mes",
    backToCurrent: "Volver a este mes",
    viewing: "Está viendo una edición anterior.",
    noEditions: "Todavía no hay novedades de cobertura.",
    footer: "Solo usamos fuentes oficiales: el estado (DHCS), el condado y los planes de salud. Esto no es consejo legal. Si una carta que recibe dice algo diferente, siga la carta y llame al número que aparece en ella.",
    spanishNote: "Este texto en español todavía necesita la revisión de una persona. Si algo no está claro, llame a su plan o a su condado.",
    newTab: "se abre en una pestaña nueva",
  },
};

export const COVERAGE_CATEGORY_LABELS: Record<CoverageCategory, { en: string; es: string }> = {
  "renewal reminder": { en: "Renewal reminder", es: "Recordatorio de renovación" },
  "benefit change": { en: "Benefit change", es: "Cambio de beneficios" },
  "policy update": { en: "Policy update", es: "Cambio de reglas" },
  deadline: { en: "Deadline", es: "Fecha límite" },
  "plan change": { en: "Plan change", es: "Cambio de plan" },
};

/** "2027-01-01" → "January 1, 2027" / "1 de enero de 2027" (calendar date, no time zone shift). */
export function formatCoverageDate(iso: string, language: Lang) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat(language === "es" ? "es-US" : "en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatEditionMonth(edition: string, language: Lang) {
  const [y, m] = edition.split("-").map(Number);
  return new Intl.DateTimeFormat(language === "es" ? "es-US" : "en-US", { year: "numeric", month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

/** The calendar entry for one dated item, in the Keep-it reminder shape (all-day, alarm 7 days before). */
export function coverageReminder(item: CoverageItem, language: Lang): Reminder {
  const copy = COVERAGE_COPY[language];
  return {
    id: `cov-${item.id}`.slice(0, 64),
    kind: "benefit",
    title: `Medi-Cal: ${item.title[language]}`.slice(0, 160),
    date: item.effective_date as string,
    leadDays: 7,
    program: "medi_cal",
    listingId: null,
    details: `${copy.whatToDo}: ${item.action[language]} ${copy.source}: ${item.source_url}`.slice(0, 500),
    createdAt: 0,
  };
}

function CoverageItemCard({ item, language, today, onCalendar }: { item: CoverageItem; language: Lang; today: string; onCalendar: (item: CoverageItem) => void }) {
  const copy = COVERAGE_COPY[language];
  const headingId = `coverage-item-${item.id}`;
  return (
    <Card as="article" className="zs-coverage-item" aria-labelledby={headingId} data-coverage-item={item.id} data-plan={item.plan}>
      <div className="zs-btn-row" style={{ gap: 6, flexWrap: "wrap" }}>
        <Badge tone="neutral">{item.plan}</Badge>
        <Badge tone={item.category === "deadline" ? "warning" : undefined}>{COVERAGE_CATEGORY_LABELS[item.category][language]}</Badge>
      </div>
      <h3 id={headingId} className="zs-card__title" style={{ marginTop: 8 }}>{item.title[language]}</h3>
      <p className="zs-field__hint" data-effective-date={item.effective_date ?? "none"}>
        <strong>{item.effective_date ? `${copy.starts}: ${formatCoverageDate(item.effective_date, language)}` : copy.noDate}</strong>
        {" · "}{copy.counties}: {item.counties.join(", ")}
      </p>
      <p>{item.summary[language]}</p>
      <div className="zs-coverage-item__todo">
        <h4 style={{ margin: "8px 0 4px", fontSize: 15, fontWeight: 800 }}>{copy.whatToDo}</h4>
        <p style={{ margin: 0 }}>{item.action[language]}</p>
      </div>
      <p className="zs-field__hint" style={{ marginTop: 10 }} data-coverage-source>
        {copy.source}:{" "}
        <a href={item.source_url} target="_blank" rel="noreferrer" aria-label={`${copy.source}: ${item.source_name} (${copy.newTab})`}>
          {item.source_name} <ExternalLink size={12} aria-hidden="true" />
        </a>
        {" · "}<span data-checked-at={item.checked_at}>{copy.checked} {formatCoverageDate(item.checked_at, language)}</span>
      </p>
      {item.more_sources?.length ? (
        <details className="zs-field__hint">
          <summary>{copy.moreSources}</summary>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
            {item.more_sources.map((source) => <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer" aria-label={`${source.name} (${copy.newTab})`}>{source.name}</a></li>)}
          </ul>
        </details>
      ) : null}
      {isCalendarable(item, today) ? (
        <div className="zs-btn-row" style={{ marginTop: 10 }}>
          <Button tone="secondary" size="sm" onClick={() => onCalendar(item)} aria-label={`${copy.addToCalendar}: ${item.title[language]}`} data-add-to-calendar={item.id}>
            <CalendarPlus size={14} aria-hidden="true" />{copy.addToCalendar}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

export default function CoverageUpdates({ language, onBack, editions = COVERAGE_EDITIONS, now = new Date() }: { language: Lang; onBack: () => void; editions?: CoverageEdition[]; now?: Date }) {
  const copy = COVERAGE_COPY[language];
  const today = localIsoDate(now);
  const current = useMemo(() => currentEdition(editions, today), [editions, today]);
  const [selected, setSelected] = useState<string | null>(null);
  const [plan, setPlan] = useState<CoveragePlan | "all">("all");
  const [status, setStatus] = useState("");
  const edition = editions.find((entry) => entry.edition === selected) ?? current;
  const others = sortEditions(editions).filter((entry) => entry.edition !== current?.edition);
  const items = edition ? orderCoverageItems(filterCoverageItems(edition.items, plan)) : [];

  const addToCalendar = (item: CoverageItem) => {
    downloadReminders([coverageReminder(item, language)]);
    setStatus(copy.calendarAdded);
  };

  return (
    <main className="zs-page zs-theme-fade zs-coverage-updates" aria-labelledby="coverage-updates-title" data-coverage-updates>
      <div className="zs-page__body zs-page__body--wide">
        <header className="zs-staff-header">
          <div className="zs-card__row" style={{ alignItems: "flex-start" }}>
            <button type="button" onClick={onBack} className="zs-icon-toggle" aria-label={copy.back}><ChevronLeft size={22} aria-hidden="true" /></button>
            <div>
              <p className="zs-eyebrow">{copy.eyebrow}</p>
              <h1 id="coverage-updates-title">{copy.title}</h1>
              <p>{copy.subtitle}</p>
            </div>
          </div>
        </header>
        {!edition ? (
          <StatePanel kind="empty" title={copy.noEditions} />
        ) : (
          <>
            <Card tone="accent" aria-labelledby="coverage-edition-title" data-edition={edition.edition}>
              <p className="zs-eyebrow">{edition.edition === current?.edition ? copy.current : formatEditionMonth(edition.edition, language)}</p>
              <h2 id="coverage-edition-title" className="zs-card__title"><HeartPulse size={18} aria-hidden="true" /> {edition.title[language]}</h2>
              <p>{edition.intro[language]}</p>
              <p className="zs-field__hint">{copy.published} {formatCoverageDate(edition.published_at, language)}</p>
              {language === "es" && /human check|needs/i.test(edition.spanish_review) ? <p className="zs-field__hint" data-spanish-review-note>{copy.spanishNote}</p> : null}
              {edition.edition !== current?.edition ? (
                <p className="zs-field__hint">{copy.viewing} <button type="button" className="zs-section-h__action" onClick={() => setSelected(null)}>{copy.backToCurrent}</button></p>
              ) : null}
            </Card>
            <div role="group" aria-label={copy.filterLabel} className="zs-chip-row" style={{ marginTop: 16 }}>
              {(["all", ...COVERAGE_PLANS] as const).map((option) => (
                <button key={option} type="button" className="zs-chip" aria-pressed={plan === option} data-plan-filter={option} onClick={() => setPlan(option)}>
                  {option === "all" ? copy.all : option}
                </button>
              ))}
            </div>
            <p role="status" aria-live="polite" className="zs-field__hint">{status || `${copy.showing} ${items.length} ${copy.of} ${edition.items.length} ${copy.updates}`}</p>
            {items.length ? (
              <div className="zs-directory-grid zs-stagger" data-coverage-list>
                {items.map((item) => <CoverageItemCard key={item.id} item={item} language={language} today={today} onCalendar={addToCalendar} />)}
              </div>
            ) : (
              <StatePanel kind="empty" title={copy.empty} action={<Button tone="secondary" onClick={() => setPlan("all")}>{copy.showAll}</Button>} />
            )}
            <Card aria-labelledby="coverage-archive-title" data-coverage-archive>
              <h2 id="coverage-archive-title" className="zs-card__title">{copy.archiveTitle}</h2>
              {others.length ? (
                <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
                  {others.map((entry) => (
                    <li key={entry.edition} className="zs-card__row" style={{ justifyContent: "space-between", gap: 8 }}>
                      <span>{entry.title[language]}</span>
                      <Button tone="ghost" size="sm" onClick={() => { setSelected(entry.edition); setPlan("all"); setStatus(""); }} aria-label={`${copy.viewEdition}: ${entry.title[language]}`} data-open-edition={entry.edition}>{copy.viewEdition}</Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{copy.archiveEmpty}</p>
              )}
            </Card>
          </>
        )}
        <p className="zs-field__hint">{copy.footer}</p>
      </div>
    </main>
  );
}
