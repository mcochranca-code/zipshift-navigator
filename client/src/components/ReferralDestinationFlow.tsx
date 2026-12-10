import { useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Clock3, FileSearch, Info, MapPin, Navigation, Phone, Search } from "lucide-react";
import { writeSession } from "../lib/sessionStore";
import { FLOW_COPY, type FlowLanguage } from "../lib/flowCopy";
import { provenance, formatDay } from "../../../shared/recordProvenance";
import { isSafetySearch, withoutSensitiveLocations } from "../../../shared/sensitiveLocations";
import ZipShiftMap, { type Provider } from "./ZipShiftMap";
import DvHotlineCard from "./DvHotlineCard";
import { ChipRow, FlowFooter, FlowHeader, FlowState, FlowSuccess, RadioCardList } from "./flow/FlowChrome";

type Stage = "select" | "detail" | "confirm" | "handoff" | "saved" | "unavailable" | "mismatch";

type HandoffData = { outcome: "confirmed" | "needs-review" | "not-reached" | "service-unavailable"; failureReason: string; documentBurden: "none" | "light" | "high"; transitFeasibility: "feasible" | "limited" | "not-assessed"; reviewConfirmed: boolean };

/** Listing fields plus the optional provenance fields some records carry. */
type FlowProvider = Provider & { source?: string | null; source_url?: string | null; last_verified?: string | null; compiled_date?: string | null };

type ReferralDestinationFlowProps = {
  providers: FlowProvider[];
  initialProviderId?: string;
  requestedService?: string;
  darkMode?: boolean;
  language?: FlowLanguage;
  /** Known distance for a place ("1.2 mi"), or null when we do not know it. */
  distanceFor?: (provider: FlowProvider) => string | null;
  /** Where this sits in the ask-for-help steps. */
  step?: number;
  totalSteps?: number;
  /** Extra header control (End session). */
  headerTrailing?: ReactNode;
  onBack: () => void;
  onConfirm: (provider: FlowProvider, handoff: HandoffData) => void;
};

/** Category chips: a word list matched against the listing's service text. */
const CHIP_PATTERNS = {
  behavioral: /behavioral|mental|crisis|sud|counsel/i,
  food: /food|meal|pantry|calfresh|benefit/i,
  housing: /housing|shelter|voucher/i,
  legal: /legal|law|court/i,
  medical: /medical|health|clinic|fqhc/i,
} as const;
type ChipId = keyof typeof CHIP_PATTERNS | "all";

function serviceMatches(provider: Provider, requestedService: string) {
  if (!requestedService) return true;
  const service = `${provider.service_category} ${provider.program_name}`.toLowerCase();
  const request = requestedService.toLowerCase().replace(/assistance|help|care/g, "").trim();
  return !request || service.includes(request) || (request.includes("mental") && service.includes("behavioral")) || (request.includes("food") && service.includes("benefits"));
}

function isUnavailable(provider: Provider) {
  const status = `${provider.capacity_status} ${provider.waitlist_status}`.toLowerCase();
  return status.includes("unavailable") || status.includes("closed") || status.includes("full");
}

export default function ReferralDestinationFlow({ providers, initialProviderId, requestedService = "", darkMode = false, language = "en", distanceFor, step = 2, totalSteps = 3, headerTrailing, onBack, onConfirm }: ReferralDestinationFlowProps) {
  const copy = FLOW_COPY[language].referral;
  const common = FLOW_COPY[language];
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<ChipId>("all");
  const [view, setView] = useState<"list" | "map">("list");
  const [selectedId, setSelectedId] = useState(initialProviderId || "");
  const [state, setState] = useState<Stage>("select");
  const [handoff, setHandoff] = useState<HandoffData>({ outcome: "confirmed", failureReason: "", documentBurden: "none", transitFeasibility: "not-assessed", reviewConfirmed: false });
  // Safety listings (DV and similar) never appear as destinations, whatever the caller passed.
  const safeProviders = useMemo(() => withoutSensitiveLocations(providers), [providers]);
  const selected = safeProviders.find((provider) => provider.record_id === selectedId) || null;
  const safetySearch = isSafetySearch(query);

  const filteredProviders = useMemo(() => {
    const normalized = query.toLowerCase().trim();
    return safeProviders.filter((provider) => {
      const text = `${provider.org_name} ${provider.program_name} ${provider.service_category} ${provider.city}`;
      const matchesQuery = !normalized || text.toLowerCase().includes(normalized);
      const matchesChip = chip === "all" || CHIP_PATTERNS[chip].test(`${provider.service_category} ${provider.program_name}`);
      return matchesQuery && matchesChip;
    });
  }, [safeProviders, query, chip]);

  const continueFromList = () => {
    if (!selected) return;
    if (isUnavailable(selected)) setState("unavailable");
    else if (!serviceMatches(selected, requestedService)) setState("mismatch");
    else setState("detail");
  };

  const saveForLater = () => {
    if (!selected) return;
    // Session-only (brief (c)1): the draft is gone when the tab closes or the session ends.
    writeSession("zipshift-referral-draft", { providerId: selected.record_id, requestedService, savedAt: Date.now() });
    setState("saved");
  };

  const resetSelection = () => { setSelectedId(""); setState("select"); };
  const distance = (provider: FlowProvider) => distanceFor?.(provider) ?? null;

  const header = (onHeaderBack: () => void) => (
    <FlowHeader title={copy.title} step={step} total={totalSteps} onBack={onHeaderBack} helpText={copy.help} language={language} trailing={headerTrailing} />
  );
  const shell = (onHeaderBack: () => void, body: ReactNode, footer?: ReactNode) => (
    <div className="zs-flow" data-referral-flow={state}>
      {header(onHeaderBack)}
      <main id="main-content" tabIndex={-1} className="zs-screen zs-flow-body">{body}</main>
      {footer}
    </div>
  );

  const provenanceLine = (provider: FlowProvider) => {
    const prov = provenance(provider);
    return (
      <p className="zs-provenance" data-provenance>
        {prov.sample
          ? <span className="zs-provenance__warn"><Info size={14} aria-hidden="true" /> {copy.sample}</span>
          : prov.verified && prov.lastVerified
            ? <span className="zs-provenance__ok"><CheckCircle2 size={14} aria-hidden="true" /> {copy.checked} · {formatDay(prov.lastVerified, language)}</span>
            : <span className="zs-provenance__warn"><Info size={14} aria-hidden="true" /> {copy.notChecked}</span>}
        {prov.stale && <span className="zs-provenance__stale" data-stale-label>{copy.stale}</span>}
      </p>
    );
  };

  if (state === "saved") return shell(resetSelection, (
    <FlowSuccess title={copy.savedTitle} body={<p style={{ margin: 0 }}>{copy.savedBody}</p>} stepsTitle={common.nextSteps} steps={copy.savedSteps}>
      {selected && <div className="zs-detail-card" style={{ alignSelf: "stretch", textAlign: "left" }}><p className="zs-radio-card__title" style={{ margin: 0 }}>{selected.org_name}</p><p className="zs-radio-card__subtitle" style={{ margin: "2px 0 0" }}>{selected.program_name} · {selected.city}</p></div>}
      <div className="zs-flow-actions">
        <button type="button" className="zs-flow-button zs-flow-button--primary" onClick={onBack}>{copy.backToRequest}</button>
        <button type="button" className="zs-flow-button zs-flow-button--link" onClick={resetSelection}>{copy.chooseAnother}</button>
      </div>
    </FlowSuccess>
  ));

  if (state === "unavailable" && selected) return shell(resetSelection, (
    <FlowState tone="unavailable" icon={<AlertTriangle size={30} />} title={copy.unavailableTitle} body={`${selected.org_name}. ${copy.unavailableBody}`} listTitle={copy.youCan} items={copy.unavailableTips}>
      <div className="zs-flow-actions">
        <button type="button" className="zs-flow-button zs-flow-button--primary" onClick={resetSelection}>{copy.chooseAnother}</button>
        <button type="button" className="zs-flow-button zs-flow-button--link" onClick={saveForLater}>{copy.saveForLater}</button>
      </div>
    </FlowState>
  ), <FlowFooter backLabel={common.back} onBack={resetSelection} />);

  if (state === "mismatch" && selected) return shell(resetSelection, (
    <FlowState tone="not-offered" icon={<Info size={30} />} title={copy.notOfferedTitle} body={copy.notOfferedBody}>
      <div className="zs-detail-card" style={{ alignSelf: "stretch", textAlign: "left" }}>
        <p className="zs-flow-header__step" style={{ margin: 0 }}>{copy.requested}</p>
        <p className="zs-radio-card__title" style={{ margin: "2px 0 12px" }}>{requestedService || copy.generalHelp}</p>
        <p className="zs-flow-header__step" style={{ margin: 0 }}>{copy.thisPlaceOffers}</p>
        <ul style={{ margin: "4px 0 0", paddingLeft: 20 }}>{selected.service_category.split("/").map((service) => <li key={service}>{service.trim()}</li>)}</ul>
      </div>
      <div className="zs-flow-actions">
        <button type="button" className="zs-flow-button zs-flow-button--primary" onClick={resetSelection}>{copy.chooseAnother}</button>
      </div>
    </FlowState>
  ), <FlowFooter backLabel={common.back} onBack={resetSelection} />);

  if (state === "confirm" && selected) return shell(() => setState("detail"), (
    <>
      <h2 className="zs-flow-heading" style={{ textAlign: "center" }}>{copy.confirmHeading}</h2>
      <div className="zs-detail-card">
        <p className="zs-radio-card__title" style={{ margin: 0, fontSize: 17 }}>{selected.org_name}</p>
        <ul className="zs-detail-rows" style={{ marginTop: 10 }}>
          {selected.phone && <li><Phone size={16} aria-hidden="true" /><span>{selected.phone}</span></li>}
          <li><MapPin size={16} aria-hidden="true" /><span>{selected.address}</span></li>
          {distance(selected) && <li><Navigation size={16} aria-hidden="true" /><span>{distance(selected)}</span></li>}
        </ul>
        <p className="zs-flow-header__step" style={{ margin: "12px 0 0" }}>{copy.requested}: <strong style={{ color: "var(--zs-theme-title)" }}>{requestedService || copy.generalHelp}</strong></p>
      </div>
      <p className="zs-flow-sub" style={{ marginTop: 14 }}>{copy.confirmNote}</p>
    </>
  ), <FlowFooter backLabel={common.back} onBack={() => setState("detail")} continueLabel={copy.yesContinue} onContinue={() => setState("handoff")} />);

  if (state === "handoff" && selected) return shell(() => setState("confirm"), (
    <>
      <h2 className="zs-flow-heading">{copy.handoffTitle}</h2>
      <p className="zs-flow-sub">{copy.handoffHelp}</p>
      <div className="zs-detail-card" style={{ display: "grid", gap: 14 }}>
        <label className="zs-flow-label" style={{ margin: 0 }}>{copy.outcome}
          <select className="zs-flow-select" value={handoff.outcome} onChange={(event) => setHandoff((current) => ({ ...current, outcome: event.target.value as HandoffData["outcome"] }))}>
            {(Object.keys(copy.outcomes) as Array<keyof typeof copy.outcomes>).map((key) => <option key={key} value={key}>{copy.outcomes[key]}</option>)}
          </select>
        </label>
        <label className="zs-flow-label" style={{ margin: 0 }}>{copy.followUp}
          <textarea className="zs-flow-select" value={handoff.failureReason} maxLength={500} onChange={(event) => setHandoff((current) => ({ ...current, failureReason: event.target.value }))} placeholder={copy.followUpPlaceholder} style={{ minHeight: 80, resize: "vertical", paddingTop: 10 }} />
        </label>
        <label className="zs-flow-label" style={{ margin: 0 }}>{copy.documents}
          <select className="zs-flow-select" value={handoff.documentBurden} onChange={(event) => setHandoff((current) => ({ ...current, documentBurden: event.target.value as HandoffData["documentBurden"] }))}>
            {(Object.keys(copy.documentLevels) as Array<keyof typeof copy.documentLevels>).map((key) => <option key={key} value={key}>{copy.documentLevels[key]}</option>)}
          </select>
        </label>
        <label className="zs-flow-label" style={{ margin: 0 }}>{copy.transit}
          <select className="zs-flow-select" value={handoff.transitFeasibility} onChange={(event) => setHandoff((current) => ({ ...current, transitFeasibility: event.target.value as HandoffData["transitFeasibility"] }))}>
            {(Object.keys(copy.transitLevels) as Array<keyof typeof copy.transitLevels>).map((key) => <option key={key} value={key}>{copy.transitLevels[key]}</option>)}
          </select>
        </label>
      </div>
      <label className="zs-flow-check">
        <input type="checkbox" checked={handoff.reviewConfirmed} onChange={() => setHandoff((current) => ({ ...current, reviewConfirmed: !current.reviewConfirmed }))} />
        <span>{copy.reviewed}</span>
      </label>
    </>
  ), <FlowFooter backLabel={common.back} onBack={() => setState("confirm")} continueLabel={copy.saveHandoff} continueDisabled={!handoff.reviewConfirmed} onContinue={() => onConfirm(selected, handoff)} />);

  if (state === "detail" && selected) return shell(resetSelection, (
    <>
      <div className="zs-detail-card__selected">
        <span className="zs-detail-card__selected-icon" aria-hidden="true"><CheckCircle2 size={28} /></span>
        <p className="zs-detail-card__selected-label">{copy.youSelected}</p>
        <h2 className="zs-detail-card__name">{selected.org_name}</h2>
      </div>
      <div className="zs-detail-card" data-selected-detail>
        <ul className="zs-detail-rows">
          {selected.phone && <li><Phone size={16} aria-hidden="true" /><span>{selected.phone}</span></li>}
          <li><MapPin size={16} aria-hidden="true" /><span>{selected.address}</span></li>
          {distance(selected) && <li><Navigation size={16} aria-hidden="true" /><span>{distance(selected)}</span></li>}
          <li><Clock3 size={16} aria-hidden="true" /><span>{selected.hours || copy.hoursUnknown}</span></li>
        </ul>
        {selected.program_name && <p className="zs-flow-sub" style={{ margin: "12px 0 0" }}>{selected.program_name}</p>}
        <div className="zs-detail-tags" aria-label={copy.services}>{selected.service_category.split("/").map((service) => <span key={service}>{service.trim()}</span>)}</div>
        {provenanceLine(selected)}
      </div>
      <div className="zs-flow-links">
        <button type="button" className="zs-flow-button zs-flow-button--link" onClick={resetSelection}>{copy.changeSelection}</button>
        <button type="button" className="zs-flow-button zs-flow-button--link" onClick={saveForLater}>{copy.saveForLater}</button>
      </div>
    </>
  ), <FlowFooter backLabel={common.back} onBack={resetSelection} continueLabel={common.continue} onContinue={() => setState("confirm")} />);

  const chips = [{ id: "all", label: copy.allCategories }, ...(Object.keys(CHIP_PATTERNS) as Array<keyof typeof CHIP_PATTERNS>).map((id) => ({ id, label: copy.chips[id] }))];

  return shell(onBack, (
    <>
      <h2 className="zs-flow-heading">{copy.heading}</h2>
      <p className="zs-flow-sub">{copy.sub}</p>
      <div className="zs-flow-search">
        <Search size={18} aria-hidden="true" className="zs-flow-search__icon" />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={copy.searchPlaceholder} aria-label={copy.searchLabel} />
      </div>
      <div className="zs-flow-label-row">
        <p className="zs-flow-label">{copy.categories}</p>
        <button type="button" className="zs-flow-button zs-flow-button--link" aria-pressed={view === "map"} onClick={() => setView(view === "list" ? "map" : "list")}>{view === "list" ? copy.showMap : copy.showList}</button>
      </div>
      <ChipRow label={copy.categories} chips={chips} value={chip} onChange={(id) => setChip(id as ChipId)} />
      {safetySearch && <div style={{ marginBottom: 14 }}><DvHotlineCard language={language} compact /></div>}
      {view === "map"
        ? <div style={{ minHeight: 420, borderRadius: 16, overflow: "hidden" }}><ZipShiftMap providers={filteredProviders} selectedCity="all" onProviderSelect={(provider) => setSelectedId(provider.record_id)} darkMode={darkMode} scrollWheelZoom={false} label={copy.mapLabel} /></div>
        : filteredProviders.length
          ? <RadioCardList name="zs-referral-destination" legend={copy.listLabel} value={selectedId} onChange={setSelectedId} options={filteredProviders.map((provider) => ({ id: provider.record_id, title: provider.org_name, subtitle: `${provider.service_category.split("/")[0].trim()} · ${provider.city}`, meta: distance(provider) ?? undefined }))} />
          : <FlowState tone="empty" icon={<FileSearch size={28} />} title={copy.emptyTitle} body={copy.emptyBody} items={copy.emptyTips}>
              <div className="zs-flow-actions"><button type="button" className="zs-flow-button zs-flow-button--secondary" onClick={() => { setQuery(""); setChip("all"); }}>{copy.clearSearch}</button></div>
            </FlowState>}
    </>
  ), <FlowFooter backLabel={common.back} onBack={onBack} continueLabel={common.continue} continueDisabled={!selected} onContinue={continueFromList} />);
}
