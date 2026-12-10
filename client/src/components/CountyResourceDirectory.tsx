import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Heart, MapPin, Phone, Search } from "lucide-react";
import { readSession, writeSession } from "../lib/sessionStore";
import { SkeletonCards } from "./motion/Loaders";
import {
  DIRECTORY_CATEGORIES,
  DIRECTORY_CITIES,
  LISTING_PROBLEM_REASONS,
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
import { DIRECTORY_CATEGORY_LABELS, DIRECTORY_COPY, DOCUMENT_TYPE_LABELS, OPEN_STATE_LABELS, PROBLEM_REASON_LABELS, QUICK_FILTER_LABELS, type DirectoryLanguage } from "../../../shared/directoryText";

/*
 * Public resource directory. Functional only: the shared UI component set restyles
 * these cards and controls. Data comes from /api/directory/listings (public sources,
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
    <section aria-label={`${copy.whatToBring}: ${listing.name}`} data-what-to-bring={bring.state} className="zs-directory-bring mt-3 rounded-lg border border-slate-200 p-3 text-xs">
      <h3 className="font-bold">{copy.whatToBring}</h3>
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
  const [status, setStatus] = useState<"idle" | "sent" | "failed">("idle");
  const send = async () => {
    try {
      const response = await fetch(`/api/directory/listings/${encodeURIComponent(listing.id)}/report`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }) });
      setStatus(response.ok ? "sent" : "failed");
      if (response.ok) setOpen(false);
    } catch {
      setStatus("failed");
    }
  };
  if (status === "sent") return <p role="status" className="mt-2 text-xs">{copy.reportThanks}</p>;
  return (
    <div className="mt-2 text-xs">
      {!open ? (
        <button type="button" className="underline" onClick={() => setOpen(true)}>{copy.reportProblem}</button>
      ) : (
        <div role="group" aria-label={copy.reportProblem} className="flex flex-wrap items-center gap-2">
          <label>
            <span className="zs-sr-only">{copy.reportReason}</span>
            <select value={reason} onChange={(event) => setReason(event.target.value as ListingProblemReason)} aria-label={copy.reportReason} className="rounded border border-slate-200 px-2 py-1">
              {LISTING_PROBLEM_REASONS.map((item) => <option key={item} value={item}>{PROBLEM_REASON_LABELS[item][language]}</option>)}
            </select>
          </label>
          <button type="button" className="rounded border border-slate-200 px-2 py-1 font-bold" onClick={() => void send()}>{copy.reportSend}</button>
          <button type="button" className="px-2 py-1" onClick={() => setOpen(false)}>{copy.reportCancel}</button>
        </div>
      )}
      {status === "failed" && <p role="alert">{copy.reportFailed}</p>}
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
    <article className="zs-directory-card rounded-xl border border-slate-200 bg-white p-5" data-listing-id={listing.id}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-black">{listing.name}</h2>
          <p className="mt-1 text-xs font-bold">{DIRECTORY_CATEGORY_LABELS[listing.category][language]}{listing.subcategories.length ? ` · ${listing.subcategories.join(", ")}` : ""}</p>
        </div>
        <button type="button" onClick={() => onToggleFavorite(listing.id)} aria-pressed={favorite} aria-label={`${favorite ? copy.removeFavorite : copy.saveFavorite}: ${listing.name}`} className="rounded-full border border-slate-200 p-2">
          <Heart size={15} fill={favorite ? "currentColor" : "none"} aria-hidden="true" />
        </button>
      </div>
      {listing.description && <p className="mt-2 text-sm">{listing.description}</p>}
      <dl className="mt-3 grid gap-1 text-sm">
        <div><dt className="inline font-bold">{copy.phone}: </dt><dd className="inline">{phoneDigits.length >= 3 ? <a href={`tel:${phoneDigits}`} className="inline-flex items-center gap-1"><Phone size={13} aria-hidden="true" />{listing.phone}</a> : shown(listing.phone, copy)}</dd></div>
        <div><dt className="inline font-bold">{copy.address}: </dt><dd className="inline">{/^no fixed site/i.test(listing.address) ? copy.noFixedSite : shown(listing.address, copy)}</dd></div>
        <div><dt className="inline font-bold">{copy.hours}: </dt><dd className="inline">{shown(listing.hours, copy)}{listing.hours !== NOT_STATED ? ` (${copy.hoursPerSource})` : ""} · <span data-open-state={state}>{OPEN_STATE_LABELS[state][language]}</span></dd></div>
        <div><dt className="inline font-bold">{copy.eligibility}: </dt><dd className="inline">{shown(listing.eligibility, copy)}</dd></div>
        <div><dt className="inline font-bold">{copy.walkIn}: </dt><dd className="inline">{listing.walkIn === "yes" ? copy.walkInYes : listing.walkIn === "appointment" ? copy.walkInAppointment : listing.walkIn === "walk-in or appointment" ? copy.walkInBoth : copy.notStated}</dd></div>
        <div><dt className="inline font-bold">{copy.cost}: </dt><dd className="inline">{shown(listing.cost, copy)}</dd></div>
        <div><dt className="inline font-bold">{copy.spanishIntake}: </dt><dd className="inline">{yesNo(listing.spanishIntake, copy)}</dd> · <dt className="inline font-bold">{copy.interpreter}: </dt><dd className="inline">{yesNo(listing.interpreterOnRequest, copy)}</dd></div>
        <div><dt className="inline font-bold">{copy.transit}: </dt><dd className="inline">{shown(listing.transitRoute, copy)}</dd></div>
      </dl>
      <WhatToBringPanel listing={listing} language={language} />
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        {map && <a href={map} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold"><MapPin size={13} aria-hidden="true" />{copy.map}<span className="zs-sr-only"> {copy.opensNewTab}</span></a>}
        <a href={listing.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold"><ExternalLink size={13} aria-hidden="true" />{copy.source}<span className="zs-sr-only"> {copy.opensNewTab}</span></a>
      </div>
      <p className="zs-directory-provenance mt-3 border-t border-slate-100 pt-2 text-[11px]" data-provenance="public-source">
        {copy.provenance} · {copy.checked} {listing.accessDate} · <strong>{copy.mayBeOutOfDate}</strong>
        {listing.baselineListingId ? ` · ${copy.baseline} (${listing.baselineListingId})` : ""}
      </p>
      <ReportProblem listing={listing} language={language} />
    </article>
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
    <main className="zipshift-county-directory min-h-screen px-4 py-6 md:px-8 lg:px-12">
      <div className="mx-auto max-w-7xl">
        <header className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <p className="text-xs font-black uppercase tracking-[.16em]">{listings.length} {copy.sourceCount}</p>
            <h1 className="mt-2 text-3xl font-black tracking-tight">{copy.title}</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6">{copy.subtitle}</p>
          </div>
          <button type="button" onClick={onBack} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold">{copy.back}</button>
        </header>
        <section className="zipshift-directory-controls rounded-xl border border-slate-200 p-4">
          <div className="flex flex-col gap-3 md:flex-row">
            <label className="relative flex-1">
              <Search size={17} className="absolute left-3 top-3" aria-hidden="true" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} className="w-full rounded-lg border border-slate-200 py-2.5 pl-10 pr-3 text-sm" placeholder={copy.search} aria-label={copy.searchLabel} />
            </label>
            <select value={category} onChange={(event) => setCategory(event.target.value as DirectoryCategory | "")} aria-label={copy.categoryLabel} className="rounded-lg border border-slate-200 px-3 py-2.5 text-sm">
              <option value="">{copy.allCategories}</option>
              {DIRECTORY_CATEGORIES.filter((item) => item !== "dv").map((item) => <option key={item} value={item}>{DIRECTORY_CATEGORY_LABELS[item][language]}</option>)}
            </select>
            <select value={city} onChange={(event) => setCity(event.target.value)} aria-label={copy.cityLabel} className="rounded-lg border border-slate-200 px-3 py-2.5 text-sm">
              <option value="">{copy.allCities}</option>
              {DIRECTORY_CITIES.map((item) => <option key={item} value={item}>{item === "Countywide" ? copy.countywide : item}</option>)}
            </select>
          </div>
          <div role="group" aria-label={copy.quickFilters} className="mt-3 flex flex-wrap gap-2">
            {QUICK_FILTER_KEYS.map((key) => (
              <button key={key} type="button" aria-pressed={quick[key]} data-quick-filter={key} onClick={() => setQuick((current) => ({ ...current, [key]: !current[key] }))} className={`rounded-full border px-3 py-1.5 text-xs font-bold ${quick[key] ? "border-current" : "border-slate-200"}`}>
                {QUICK_FILTER_LABELS[key][language]}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <p role="status" aria-live="polite">{copy.showing} {filtered.length} {copy.of} {listings.length} {copy.listings}</p>
            <span>{favorites.length} {copy.saved}</span>
            <button type="button" onClick={exportFilteredCsv} className="rounded-lg border border-slate-200 px-3 py-2 font-bold">{copy.exportCsv}</button>
            <button type="button" onClick={() => window.print()} className="rounded-lg border border-slate-200 px-3 py-2 font-bold">{copy.print}</button>
          </div>
          <p className="mt-2 text-xs">{copy.safetyNote}</p>
        </section>
        {loading ? (
          <SkeletonCards className="mt-6" count={6} label={copy.loading} />
        ) : loadError ? (
          <p role="alert" className="mt-6 text-sm">{copy.loadError}</p>
        ) : (
          <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((listing) => <ListingCard key={listing.id} listing={listing} language={language} favorite={favorites.includes(listing.id)} onToggleFavorite={toggleFavorite} now={now} />)}
            {!filtered.length && (
              <div className="col-span-full rounded-xl border border-slate-200 p-10 text-center text-sm">
                <p>{copy.noResults}</p>
                <button type="button" onClick={clearFilters} className="mt-3 rounded-lg border border-slate-200 px-3 py-2 font-bold">{copy.clearFilters}</button>
              </div>
            )}
          </div>
        )}
        <p className="mt-6 text-xs leading-5">{copy.footer}</p>
      </div>
    </main>
  );
}
