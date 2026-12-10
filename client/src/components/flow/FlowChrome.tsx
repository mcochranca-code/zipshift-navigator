import { useId, useState, type ReactNode } from "react";
import { CheckCircle2, ChevronLeft, CircleHelp, X } from "lucide-react";
import { FLOW_COPY, stepLabel, type FlowLanguage } from "../../lib/flowCopy";

/**
 * Shared chrome for the public step flows, matching the iPhone mockups
 * (AOR Step 8 gallery): a header with back, "Step N of M" and help; radio list
 * cards with distance; state screens (empty, unavailable, not offered); a
 * success screen with a next-steps checklist; Back/Continue fixed at the bottom.
 * Colours come from the section theme (tokens.css, data-theme on <html>).
 */

export function FlowHeader({ title, step, total, onBack, helpText, language, trailing }: {
  title: string;
  step?: number;
  total?: number;
  onBack: () => void;
  helpText?: string;
  language: FlowLanguage;
  trailing?: ReactNode;
}) {
  const copy = FLOW_COPY[language];
  const [helpOpen, setHelpOpen] = useState(false);
  const helpId = useId();
  return (
    <header className="zs-flow-header zs-theme-fade">
      <div className="zs-flow-header__row">
        <button type="button" className="zs-flow-icon-button" onClick={onBack} aria-label={copy.goBack}>
          <ChevronLeft size={24} aria-hidden="true" />
        </button>
        <div className="zs-flow-header__titles">
          <h1 className="zs-flow-header__title">{title}</h1>
          {step && total ? <p className="zs-flow-header__step" data-step-label>{stepLabel(language, step, total)}</p> : null}
        </div>
        {helpText ? (
          <button type="button" className="zs-flow-icon-button" aria-expanded={helpOpen} aria-controls={helpId} aria-label={helpOpen ? copy.closeHelp : copy.help} onClick={() => setHelpOpen((open) => !open)}>
            {helpOpen ? <X size={22} aria-hidden="true" /> : <CircleHelp size={22} aria-hidden="true" />}
          </button>
        ) : <span className="zs-flow-icon-spacer" aria-hidden="true" />}
        {trailing}
      </div>
      {helpText && helpOpen && (
        <div id={helpId} className="zs-flow-help" role="region" aria-label={copy.helpTitle}>
          <p>{helpText}</p>
        </div>
      )}
    </header>
  );
}

/** Back and Continue, fixed to the bottom of the screen above the home indicator. */
export function FlowFooter({ backLabel, continueLabel, onBack, onContinue, continueDisabled = false, continueBusy = false, continueTone = "primary" }: {
  backLabel?: string;
  continueLabel?: string;
  onBack?: () => void;
  onContinue?: () => void;
  continueDisabled?: boolean;
  continueBusy?: boolean;
  continueTone?: "primary";
}) {
  return (
    <div className="zs-flow-footer zs-theme-fade" data-flow-footer>
      {onBack && backLabel ? <button type="button" className="zs-flow-button zs-flow-button--secondary" onClick={onBack}>{backLabel}</button> : null}
      {onContinue && continueLabel ? <button type="button" className={`zs-flow-button zs-flow-button--${continueTone}`} onClick={onContinue} disabled={continueDisabled} aria-busy={continueBusy || undefined}>{continueLabel}</button> : null}
    </div>
  );
}

export type RadioCardOption = { id: string; title: string; subtitle?: string; meta?: string; metaLabel?: string };

/** One-choice list drawn as cards. Native radios keep keyboard and screen-reader behaviour. */
export function RadioCardList({ name, legend, options, value, onChange }: {
  name: string;
  legend: string;
  options: RadioCardOption[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <fieldset className="zs-radio-list">
      <legend className="zs-sr-only">{legend}</legend>
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <label key={option.id} className="zs-radio-card zs-theme-fade" data-selected={selected || undefined}>
            <input type="radio" name={name} value={option.id} checked={selected} onChange={() => onChange(option.id)} />
            <span className="zs-radio-card__dot" aria-hidden="true" />
            <span className="zs-radio-card__text">
              <span className="zs-radio-card__title">{option.title}</span>
              {option.subtitle ? <span className="zs-radio-card__subtitle">{option.subtitle}</span> : null}
            </span>
            {option.meta ? <span className="zs-radio-card__meta" aria-label={option.metaLabel}>{option.meta}</span> : null}
          </label>
        );
      })}
    </fieldset>
  );
}

/** Filter chips (toggle buttons) under a search box. */
export function ChipRow({ label, chips, value, onChange }: {
  label: string;
  chips: Array<{ id: string; label: string }>;
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="zs-chip-row" role="group" aria-label={label}>
      {chips.map((chip) => (
        <button key={chip.id} type="button" className="zs-chip zs-theme-fade" aria-pressed={chip.id === value} onClick={() => onChange(chip.id)}>{chip.label}</button>
      ))}
    </div>
  );
}

type StateTone = "empty" | "unavailable" | "not-offered" | "info";

/** Full-screen state: no results, not taking requests, service not offered. */
export function FlowState({ tone, icon, title, body, listTitle, items, children }: {
  tone: StateTone;
  icon: ReactNode;
  title: string;
  body: string;
  listTitle?: string;
  items?: readonly string[];
  children?: ReactNode;
}) {
  return (
    <section className={`zs-flow-state zs-flow-state--${tone}`} data-flow-state={tone} aria-labelledby={`zs-flow-state-${tone}`}>
      <div className="zs-flow-state__icon" aria-hidden="true">{icon}</div>
      <h2 id={`zs-flow-state-${tone}`} className="zs-flow-state__title">{title}</h2>
      <p className="zs-flow-state__body">{body}</p>
      {items && items.length ? (
        <div className="zs-flow-state__list">
          {listTitle ? <p className="zs-flow-state__list-title">{listTitle}</p> : null}
          <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Success screen with a next-steps checklist (Referral created / Saved for later). */
export function FlowSuccess({ title, body, stepsTitle, steps, children }: {
  title: string;
  body?: ReactNode;
  stepsTitle: string;
  steps: readonly string[];
  children?: ReactNode;
}) {
  return (
    <section className="zs-flow-success" data-flow-success aria-labelledby="zs-flow-success-title">
      <div className="zs-flow-success__icon" aria-hidden="true"><CheckCircle2 size={44} strokeWidth={2} /></div>
      <h2 id="zs-flow-success-title" className="zs-flow-success__title">{title}</h2>
      {body ? <div className="zs-flow-success__body">{body}</div> : null}
      <h3 className="zs-flow-success__steps-title">{stepsTitle}</h3>
      <ul className="zs-flow-success__steps">
        {steps.map((step) => <li key={step}><CheckCircle2 size={22} aria-hidden="true" /><span>{step}</span></li>)}
      </ul>
      {children}
    </section>
  );
}
