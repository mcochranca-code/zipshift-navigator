import { useEffect, useMemo, useState } from "react";
import { BellRing, ChevronLeft, ExternalLink, Heart, MapPin, Phone, Search } from "lucide-react";
import { Badge, Button, Card, StatePanel } from "./kit/Kit";
import { readSession, writeSession } from "../lib/sessionStore";
import { addReminder } from "../lib/reminders";
import RemindersPanel from "./RemindersPanel";
import { REMINDER_LEAD_DAYS, isReminderDate, type ReminderLeadDays } from "../../../shared/reminders";
import { SkeletonCards } from "./motion/Loaders";
import {
  DIRECTORY_CATEGORIES,
  DIRECTORY_CITIES,
  LISTING_PROBLEM_REASONS,
  LISTING_REPORT_NOTE_MAX,
  NOT_STATED,
  QUICK_FILTER_KEYS,
  filterListings,
  openState,
  whatToBring,
  type DirectoryCategory,
  type DirectoryListing,
  type ListingProblemReason,
  type QuickFilterKey,
} from "../../../shared/directory";
import { DIRECTORY_CATEGORY_LABELS, DIRECTORY_COPY, DOCUMENT_TYPE_LABELS, LEAD_DAY_LABELS, OPEN_STATE_LABELS, PROBLEM_REASON_LABELS, QUICK_FILTER_LABELS, type DirectoryLanguage } from "../../../shared/directoryText";

/*
 * Public resource directory, built from the shared kit (Card, Button, chips,
 * StatePanel): search, filters, listing detail and what-to-bring. Data comes from /api/directory/listings (public sources,
 * not staff-verified); safety listings never reach this screen.
 */

type Copy = (typeof DIRECTORY_COPY)[DirectoryLanguage];

function shown(value: string | null | undefined, copy: Copy) {
  const text = (value || "").trim();
  return !text || text.toLowerCase() === NOT_STATED ? copy.notStated : text;
}

function yesNo(value: string, copy: Copy) {
  return value === "yes" ? copy.yes : value === "no" ? copy.no : copy.notStated;
}

export function WhatToBringPanel({ listing, language }: { listing: DirectoryListing; language: DirectoryLanguage }) {
  const copy = DIRECTORY_COPY[language];
  const bring = whatToBring(listing);
  const label = (doc: { type: keyof typeof DOCUMENT_TYPE_LABELS; label: string }) => (doc.type === "other" || language === "en" ? doc.label : DOCUMENT_TYPE_LABELS[doc.type][language]);
  return (
    <section aria-label={`${copy.whatToBring}: ${listing.name}`} data-what-to-bring={bring.state} className="zs-directory-bring">
      <h3>{copy.whatToBring}</h3>
      {bring.state === "withheld for safety" && <p>{copy.documentsWithheld}</p>}
      {bring.state === "not stated" && <p>{copy.documentsNotStated}</p>}
      {bring.state === "none listed" && <p>{copy.documentsNoneListed}</p>}
      {bring.state === "listed" && (
        <>
          {bring.required.length > 0 && <p><strong>{copy.required}:</strong> {bring.required.map(label).join("; ")}</p>}
          {bring.encouraged.length > 0 && <p><strong>{copy.encouraged}:</strong> {bring.encouraged.map(label).join("; ")}</p>}
          <p>{copy.disclosedBeforeVisit}: {yesNo(bring.disclosedBeforeVisit, copy)}</p>
        </>
      )}
      {(bring.state === "listed" || bring.state === "none listed") && bring.alternatives && <p><strong>{copy.alternatives}:</strong> {bring.alternatives}</p>}
    </section>
  );
}

function ReportProblem({ listing, language }: { listing: DirectoryListing; language: DirectoryLanguage }) {
  const copy = DIRECTORY_COPY[language];
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ListingProblemReason>("phone");
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<"idle" | "sent" | "failed">("idle");
  const send = async () => {
    try {
      const body = note.trim() ? { reason, note: note.trim().slice(0, LISTING_REPORT_NOTE_MAX) } : { reason };
      const response = await fetch(`/api/directory/listings/${encodeURIComponent(listing.id)}/report`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      setStatus(response.ok ? "sent" : "failed");
      if (response.ok) setOpen(false);
    } catch {
      setStatus("failed");
    }
  };
  if (status === "sent") return <p role="status" className="zs-notice zs-notice--success">{copy.reportThanks}</p>;
  return (
    <div className="zs-directory-report">
      {!open ? (
        <Button tone="ghost" size="sm" onClick={() => setOpen(true)}>{copy.reportProblem}</Button>
      ) : (
        <div role="group" aria-label={copy.reportProblem} style={{ display: "grid", gap: 8 }}>
          <label>
            <span className="zs-sr-only">{copy.reportReason}</span>
            <select value={reason} onChange={(event) => setReason(event.target.value as ListingProblemReason)} aria-label={copy.reportReason} className="zs-input">
              {LISTING_PROBLEM_REASONS.map((item) => <option key={item} value={item}>{PROBLEM_REASON_LABELS[item][language]}</option>)}
            </select>
          </label>
          <label className="zs-field">
            <span>{copy.reportNoteLabel}</span>
            <textarea value={note} onChange={(event) => setNote(event.target.value.slice(0, LISTING_REPORT_NOTE_MAX))} maxLength={LISTING_REPORT_NOTE_MAX} rows={2} className="zs-input" aria-describedby={`report-note-hint-${listing.id}`} data-report-note />
            <span id={`report-note-hint-${listing.id}`} className="zs-field__hint">{copy.reportNoteHint}</span>
          </label>
          <div className="zs-btn-row" style={{ alignItems: "center" }}>
            <Button size="sm" onClick={() => void send()}>{copy.reportSend}</Button>
            <Button tone="ghost" size="sm" onClick={() => setOpen(false)}>{copy.reportCancel}</Button>
          </div>
        </div>
      )}
      {status === "failed" && <p role="alert" className="zs-notice zs-notice--error">{copy.reportFailed}</p>}
    </div>
  );
}

/** "Keep it": a session-only follow-up reminder for this listing, downloadable as a calendar file. Nothing is sent to the server. */
function ListingReminder({ listing, language }: { listing: DirectoryListing; language: DirectoryLanguage }) {
  const copy = DIRECTORY_COPY[language];
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [leadDays, setLeadDays] = useState<ReminderLeadDays>(1);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const add = () => {
    if (!isReminderDate(date)) { setMessage({ kind: "error", text: copy.remindersBadDate }); return; }
    const details = [listing.phone !== NOT_STATED ? `${copy.phone}: ${listing.phone}` : "", listing.address !== NOT_STATED ? `${copy.address}: ${listing.address}` : "", listing.hours !== NOT_STATED ? `${copy.hours}: ${listing.hours}` : ""].filter(Boolean).join("\n");
    const added = addReminder({ kind: "listing", title: `${copy.remindListingTitle}: ${listing.name}`, date, leadDays, listingId: listing.id, program: null, details });
    setMessage(added ? { kind: "ok", text: copy.remindAdded } : { kind: "error", text: copy.remindersFull });
    if (added) setOpen(false);
  };
  return (
    <div className="zs-directory-reminder">
      {!open ? (
        <Button tone="ghost" size="sm" onClick={() => { setOpen(true); setMessage(null); }}><BellRing size={14} aria-hidden="true" />{copy.remindSet}</Button>
      ) : (
        <div role="group" aria-label={`${copy.remindSet}: ${listing.name}`} className="zs-btn-row" style={{ alignItems: "flex-end" }}>
          <label className="zs-field"><span>{copy.remindDate}</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="zs-input" data-reminder-date /></label>
          <label className="zs-field"><span>{copy.remindLead}</span>
            <select value={leadDays} onChange={(event) => setLeadDays(Number(event.target.value) as ReminderLeadDays)} className="zs-input">
              {REMINDER_LEAD_DAYS.map((days) => <option key={days} value={days}>{LEAD_DAY_LABELS[days][language]}</option>)}
            </select>
          </label>
          <Button size="sm" onClick={add}>{copy.remindAdd}</Button>
          <Button tone="ghost" size="sm" onClick={() => setOpen(false)}>{copy.reportCancel}</Button>
        </div>
      )}
      {message && <p role={message.kind === "ok" ? "status" : "alert"} className={`zs-notice ${message.kind === "ok" ? "zs-notice--success" : "zs-notice--error"}`}>{message.text}</p>}
    </div>
  );
}

export function ListingCard({ listing, language, favorite, onToggleFavorite, now }: { listing: DirectoryListing; language: DirectoryLanguage; favorite: boolean; onToggleFavorite: (id: string) => void; now: Date }) {
  const copy = DIRECTORY_COPY[language];
  const state = openState(listing.hours, now);
  const hasAddress = listing.address && listing.address !== NOT_STATED && !/^no fixed site/i.test(listing.address);
  const map = hasAddress ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(listing.address)}` : null;
  const phoneDigits = listing.phone.replace(/[^0-9+]/g, "");
  return (
    <Card as="article" className="zs-directory-card" data-listing-id={listing.id} aria-labelledby={`listing-${listing.id}`}>
      <div className="zs-card__row" style={{ alignItems: "flex-start", justifyContent: "space-between" }}>
        <div style={{ minWidth: 0 }}>
          <p className="zs-eyebrow">{DIRECTORY_CATEGORY_LABELS[listing.category][language]}</p>
          <h2 id={`listing-${listing.id}`} className="zs-card__title">{listing.name}</h2>
          {listing.subcategories.length ? <p className="zs-card__sub">{listing.subcategories.join(", ")}</p> : null}
        </div>
        <button type="button" onClick={() => onToggleFavorite(listing.id)} aria-pressed={favorite} aria-label={`${favorite ? copy.removeFavorite : copy.saveFavorite}: ${listing.name}`} className="zs-icon-toggle">
          <Heart size={18} fill={favorite ? "currentColor" : "none"} aria-hidden="true" />
        </button>
      </div>
      <div className="zs-btn-row" style={{ gap: 6 }}><Badge tone={state === "open" ? "success" : state === "closed" ? "neutral" : undefined}><span data-open-state={state}>{OPEN_STATE_LABELS[state][language]}</span></Badge>{listing.walkIn === "yes" || listing.walkIn === "walk-in or appointment" ? <Badge>{copy.walkInYes}</Badge> : null}{listing.spanishIntake === "yes" ? <Badge>{copy.spanishIntake}</Badge> : null}</div>
      {listing.description && <p className="zs-card__sub">{listing.description}</p>}
      <dl className="zs-directory-facts">
        <div><dt className="inline font-bold">{copy.phone}: </dt><dd className="inline">{phoneDigits.length >= 3 ? <a href={`tel:${phoneDigits}`} className="inline-flex items-center gap-1"><Phone size={13} aria-hidden="true" />{listing.phone}</a> : shown(listing.phone, copy)}</dd></div>
        <div><dt className="inline font-bold">{copy.address}: </dt><dd className="inline">{/^no fixed site/i.test(listing.address) ? copy.noFixedSite : shown(listing.address, copy)}</dd></div>
        <div><dt className="inline font-bold">{copy.hours}: </dt><dd className="inline">{shown(listing.hours, copy)}{listing.hours !== NOT_STATED ? ` (${copy.hoursPerSource})` : ""} </dd></div>
        <div><dt className="inline font-bold">{copy.eligibility}: </dt><dd className="inline">{shown(listing.eligibility, copy)}</dd></div>
        <div><dt className="inline font-bold">{copy.walkIn}: </dt><dd className="inline">{listing.walkIn === "yes" ? copy.walkInYes : listing.walkIn === "appointment" ? copy.walkInAppointment : listing.walkIn === "walk-in or appointment" ? copy.walkInBoth : copy.notStated}</dd></div>
        <div><dt className="inline font-bold">{copy.cost}: </dt><dd className="inline">{shown(listing.cost, copy)}</dd></div>
        <div><dt className="inline font-bold">{copy.spanishIntake}: </dt><dd className="inline">{yesNo(listing.spanishIntake, copy)}</dd></div>
        <div><dt className="inline font-bold">{copy.interpreter}: </dt><dd className="inline">{yesNo(listing.interpreterOnRequest, copy)}</dd></div>
        <div><dt className="inline font-bold">{copy.transit}: </dt><dd className="inline">{shown(listing.transitRoute, copy)}</dd></div>
      </dl>
      <WhatToBringPanel listing={listing} language={language} />
      <div className="zs-btn-row">
        {phoneDigits.length >= 3 ? <a href={`tel:${phoneDigits}`} className="zs-btn zs-btn--primary zs-btn--sm"><Phone size={16} aria-hidden="true" />{copy.phone}</a> : null}
        {map && <a href={map} target="_blank" rel="noreferrer" className="zs-btn zs-btn--secondary zs-btn--sm"><MapPin size={13} aria-hidden="true" />{copy.map}<span className="zs-sr-only"> {copy.opensNewTab}</span></a>}
        <a href={listing.sourceUrl} target="_blank" rel="noreferrer" className="zs-btn zs-btn--ghost zs-btn--sm"><ExternalLink size={13} aria-hidden="true" />{copy.source}<span className="zs-sr-only"> {copy.opensNewTab}</span></a>
      </div>
      <p className="zs-directory-provenance" data-provenance="public-source">
        {copy.provenance} · {copy.checked} {listing.accessDate} · <strong>{copy.mayBeOutOfDate}</strong>
        {listing.baselineListingId ? ` · ${copy.baseline} (${listing.baselineListingId})` : ""}
      </p>
      <ListingReminder listing={listing} language={language} />
      <ReportProblem listing={listing} language={language} />
    </Card>
  );
}

export default function CountyResourceDirectory({ onBack, language = "en" }: { onBack: () => void; language?: DirectoryLanguage }) {
  const copy = DIRECTORY_COPY[language];
  const [listings, setListings] = useState<DirectoryListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<DirectoryCategory | "">("");
  const [city, setCity] = useState("");
  const [quick, setQuick] = useState<Record<QuickFilterKey, boolean>>({ openNow: false, walkIn: false, noIdNeeded: false, spanish: false, free: false, nearBus: false });
  const [favorites, setFavorites] = useState<string[]>(() => { const parsed = readSession<unknown>("zipshift-county-favorites", []); return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []; });
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    fetch("/api/directory/listings")
      .then((response) => { if (!response.ok) throw new Error(String(response.status)); return response.json(); })
      .then((body: { listings?: DirectoryListing[] }) => setListings(body.listings || []))
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const filtered = useMemo(() => filterListings(listings, { ...quick, city, category, query }, now), [listings, quick, city, category, query, now]);
  const toggleFavorite = (id: string) => setFavorites((current) => { const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id]; writeSession("zipshift-county-favorites", next); return next; });
  const clearFilters = () => { setQuery(""); setCategory(""); setCity(""); setQuick({ openNow: false, walkIn: false, noIdNeeded: false, spanish: false, free: false, nearBus: false }); };
  const exportFilteredCsv = () => {
    const headers = ["ID", "Name", "Category", "Phone", "Address", "City", "Hours", "Eligibility", "Spanish intake", "Walk-in", "Cost", "Source", "Accessed", "Verification"];
    const rows = filtered.map((item) => [item.id, item.name, item.category, item.phone, item.address, item.city, item.hours, item.eligibility, item.spanishIntake, item.walkIn, item.cost, item.sourceUrl, item.accessDate, item.verificationStatus]);
    const csv = [headers, ...rows].map((row) => row.map((cell) => `"${String(cell || "").replaceAll('"', '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `stanislaus-resources-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="zs-page zs-theme-fade zs-county-directory" aria-labelledby="county-directory-title">
      <div className="zs-page__body zs-page__body--wide">
        <header className="zs-staff-header">
          <div className="zs-card__row" style={{ alignItems: "flex-start" }}>
            <button type="button" onClick={onBack} className="zs-icon-toggle" aria-label={copy.back}><ChevronLeft size={22} aria-hidden="true" /></button>
            <div>
              <p className="zs-eyebrow">{listings.length} {copy.sourceCount}</p>
              <h1 id="county-directory-title">{copy.title}</h1>
              <p>{copy.subtitle}</p>
            </div>
          </div>
        </header>
        <Card className="zs-directory-controls" aria-label={copy.searchLabel}>
          <div className="zs-directory-search">
            <label className="zs-field zs-directory-search__q">
              <span className="zs-sr-only">{copy.searchLabel}</span>
              <span className="zs-directory-search__wrap"><Search size={18} aria-hidden="true" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={copy.search} aria-label={copy.searchLabel} type="search" /></span>
            </label>
            <label className="zs-field"><span className="zs-sr-only">{copy.categoryLabel}</span>
              <select value={category} onChange={(event) => setCategory(event.target.value as DirectoryCategory | "")} aria-label={copy.categoryLabel}>
                <option value="">{copy.allCategories}</option>
                {DIRECTORY_CATEGORIES.filter((item) => item !== "dv").map((item) => <option key={item} value={item}>{DIRECTORY_CATEGORY_LABELS[item][language]}</option>)}
              </select>
            </label>
            <label className="zs-field"><span className="zs-sr-only">{copy.cityLabel}</span>
              <select value={city} onChange={(event) => setCity(event.target.value)} aria-label={copy.cityLabel}>
                <option value="">{copy.allCities}</option>
                {DIRECTORY_CITIES.map((item) => <option key={item} value={item}>{item === "Countywide" ? copy.countywide : item}</option>)}
              </select>
            </label>
          </div>
          <div role="group" aria-label={copy.quickFilters} className="zs-chip-row">
            {QUICK_FILTER_KEYS.map((key) => (
              <button key={key} type="button" aria-pressed={quick[key]} data-quick-filter={key} onClick={() => setQuick((current) => ({ ...current, [key]: !current[key] }))} className="zs-chip">
                {QUICK_FILTER_LABELS[key][language]}
              </button>
            ))}
          </div>
          <div className="zs-directory-meta">
            <p role="status" aria-live="polite">{copy.showing} {filtered.length} {copy.of} {listings.length} {copy.listings} · {favorites.length} {copy.saved}</p>
            <div className="zs-btn-row" style={{ flex: "0 0 auto" }}>
              <Button tone="secondary" size="sm" onClick={exportFilteredCsv}>{copy.exportCsv}</Button>
              <Button tone="secondary" size="sm" onClick={() => window.print()}>{copy.print}</Button>
            </div>
          </div>
          <p className="zs-field__hint">{copy.safetyNote}</p>
        </Card>
        <RemindersPanel language={language} />
        {loading ? (
          <SkeletonCards className="mt-6" count={6} label={copy.loading} />
        ) : loadError ? (
          <StatePanel kind="error" title={copy.loadError} />
        ) : filtered.length ? (
          <div className="zs-directory-grid zs-stagger">
            {filtered.map((listing) => <ListingCard key={listing.id} listing={listing} language={language} favorite={favorites.includes(listing.id)} onToggleFavorite={toggleFavorite} now={now} />)}
          </div>
        ) : (
          <StatePanel kind="empty" title={copy.noResults} action={<Button tone="secondary" onClick={clearFilters}>{copy.clearFilters}</Button>} />
        )}
        <p className="zs-field__hint">{copy.footer}</p>
      </div>
    </main>
  );
}
