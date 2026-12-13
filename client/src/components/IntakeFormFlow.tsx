import { useState } from "react";
import { CONTACT_PREFERENCES, CONTACT_PREFERENCE_LABELS, HOUSING_STATUSES, HOUSING_STATUS_LABELS, contactNeedsPhone, isContactPreference } from "../../../shared/accessOutcomes";

/** Every client-facing string in the intake flow, in English and Spanish (brief (c)8). */
export const INTAKE_COPY = {
  en: {
    title: "Ask for help",
    back: "Go back",
    progress: "Step {step} of 4",
    step1: "About you",
    firstName: "First name or nickname *",
    firstNamePlaceholder: "First name",
    lastName: "Last name (optional)",
    lastNamePlaceholder: "Last name",
    dob: "Date of birth (optional)",
    phone: "Phone number (optional)",
    email: "Email (optional)",
    step2: "What you need",
    housing: "Where are you staying right now? (optional)",
    skip: "Skip this question",
    income: "Money you get each month (optional)",
    familySize: "How many people are in your family?",
    services: "What do you need help with? *",
    step3: "Papers",
    papersHelp: "Check the papers you have. Do not upload anything. You can ask for help even if you have no papers.",
    photoId: "Photo ID",
    proofOfIncome: "Proof of income",
    medicalRecords: "Medical records",
    step4: "Privacy and consent",
    age: "I am 18 or older, or I have a parent or guardian's OK *",
    locationPrivacy: "Location privacy",
    hideLocation: "Hide my location from other people",
    consent: "I agree to share my information with service groups so they can help me *",
    sdoh: "You can use where I'm staying to learn who gets help and what gets in the way. (Optional. Researchers only see totals, never your name. If you leave this unchecked, we don't save it.)",
    reach: "How can we reach you?",
    accessibility: "Access needs",
    backButton: "Back",
    next: "Next",
    submit: "Send",
    submitting: "Sending…",
    failed: "We couldn't send your form. Please try again.",
    services_list: { "Emergency Shelter": "A place to stay tonight", "Food Assistance": "Food", "Medical Care": "Medical care", "Mental Health": "Mental health", Housing: "Housing", Transportation: "Rides or bus help", "Legal Help": "Legal help", Employment: "A job", "Documents/ID": "Papers or ID" } as Record<string, string>,
    access_list: { "Large Print": "Large print", "Audio Format": "Audio", "Sign Language Interpreter": "Sign language interpreter", "Service Animal Accommodation": "Service animal" } as Record<string, string>,
  },
  es: {
    title: "Pedir ayuda",
    back: "Volver",
    progress: "Paso {step} de 4",
    step1: "Sobre usted",
    firstName: "Nombre o apodo *",
    firstNamePlaceholder: "Nombre",
    lastName: "Apellido (opcional)",
    lastNamePlaceholder: "Apellido",
    dob: "Fecha de nacimiento (opcional)",
    phone: "Número de teléfono (opcional)",
    email: "Correo electrónico (opcional)",
    step2: "Lo que necesita",
    housing: "¿Dónde se está quedando ahora? (opcional)",
    skip: "Saltar esta pregunta",
    income: "Dinero que recibe cada mes (opcional)",
    familySize: "¿Cuántas personas hay en su familia?",
    services: "¿Con qué necesita ayuda? *",
    step3: "Papeles",
    papersHelp: "Marque los papeles que tiene. No suba nada. Puede pedir ayuda aunque no tenga papeles.",
    photoId: "Identificación con foto",
    proofOfIncome: "Comprobante de ingresos",
    medicalRecords: "Expediente médico",
    step4: "Privacidad y consentimiento",
    age: "Tengo 18 años o más, o tengo el permiso de un padre o tutor *",
    locationPrivacy: "Privacidad de ubicación",
    hideLocation: "Ocultar mi ubicación a otras personas",
    consent: "Acepto compartir mi información con grupos de servicio para que me ayuden *",
    sdoh: "Pueden usar dónde me quedo para saber quién recibe ayuda y qué lo impide. (Opcional. Los investigadores solo ven totales, nunca su nombre. Si no marca esto, no lo guardamos.)",
    reach: "¿Cómo podemos comunicarnos con usted?",
    accessibility: "Necesidades de acceso",
    backButton: "Atrás",
    next: "Siguiente",
    submit: "Enviar",
    submitting: "Enviando…",
    failed: "No pudimos enviar su formulario. Intente de nuevo.",
    services_list: { "Emergency Shelter": "Un lugar para quedarse esta noche", "Food Assistance": "Comida", "Medical Care": "Atención médica", "Mental Health": "Salud mental", Housing: "Vivienda", Transportation: "Transporte o ayuda con el autobús", "Legal Help": "Ayuda legal", Employment: "Trabajo", "Documents/ID": "Papeles o identificación" } as Record<string, string>,
    access_list: { "Large Print": "Letra grande", "Audio Format": "Audio", "Sign Language Interpreter": "Intérprete de lenguaje de señas", "Service Animal Accommodation": "Animal de servicio" } as Record<string, string>,
  },
} as const;

const SERVICE_VALUES = ["Emergency Shelter", "Food Assistance", "Medical Care", "Mental Health", "Housing", "Transportation", "Legal Help", "Employment", "Documents/ID"];
const ACCESS_VALUES = ["Large Print", "Audio Format", "Sign Language Interpreter", "Service Animal Accommodation"];

interface IntakeFormProps {
  /** Language for every client-facing string (English and Spanish).*/
  language?: "en" | "es";
  onBack: () => void;
  onSubmit: (data: IntakeData, referralId?: string) => void;
}

interface IntakeData {
  // Personal Info
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  phone: string;
  email: string;
  
  // Situation
  housingStatus: string;
  monthlyIncome: string;
  familySize: number;
  servicesNeeded: string[];
  
  // Documents
  hasID: boolean;
  hasProofOfIncome: boolean;
  hasMedicalRecords: boolean;
  
  // Privacy & Consent
  ageVerified: boolean;
  locationPrivacy: boolean;
  dataSharing: boolean;
  sdohConsent: boolean;
  contactPreference: string;
  accessibilityNeeds: string[];
}

export default function IntakeFormFlow({ onBack, onSubmit, language = "en" }: IntakeFormProps) {
  const c = INTAKE_COPY[language];
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formData, setFormData] = useState<IntakeData>({
    firstName: "",
    lastName: "",
    dateOfBirth: "",
    phone: "",
    email: "",
    housingStatus: "",
    monthlyIncome: "",
    familySize: 1,
    servicesNeeded: [],
    hasID: false,
    hasProofOfIncome: false,
    hasMedicalRecords: false,
    ageVerified: false,
    locationPrivacy: true,
    dataSharing: false,
    sdohConsent: false,
    contactPreference: "call",
    accessibilityNeeds: [],
  });

  const handleInputChange = (field: string, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleServiceToggle = (service: string) => {
    setFormData((prev) => ({
      ...prev,
      servicesNeeded: prev.servicesNeeded.includes(service)
        ? prev.servicesNeeded.filter((s) => s !== service)
        : [...prev.servicesNeeded, service],
    }));
  };

  const handleAccessibilityToggle = (need: string) => {
    setFormData((prev) => ({
      ...prev,
      accessibilityNeeds: prev.accessibilityNeeds.includes(need)
        ? prev.accessibilityNeeds.filter((n) => n !== need)
        : [...prev.accessibilityNeeds, need],
    }));
  };

  const canProceed = () => {
    // Only a first name or nickname is needed to start. Requiring a last name,
    // date of birth or housing status stopped people without ID from finishing.
    if (step === 1) return formData.firstName.trim().length > 0;
    if (step === 2) return formData.servicesNeeded.length > 0;
    if (step === 3) return true;
    if (step === 4) return formData.ageVerified && formData.dataSharing;
    return false;
  };

  const handleSubmit = async () => {
    if (!canProceed()) return;

    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `${formData.firstName} ${formData.lastName}`.trim(),
          phone: contactNeedsPhone(isContactPreference(formData.contactPreference) ? formData.contactPreference : null) ? formData.phone : null,
          needs: formData.servicesNeeded,
          consent: formData.dataSharing,
          housingStatus: formData.sdohConsent ? formData.housingStatus || null : null,
          sdohConsent: formData.sdohConsent && Boolean(formData.housingStatus),
          contactPreference: isContactPreference(formData.contactPreference) ? formData.contactPreference : null,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(c.failed);
      }

      const data = await response.json() as { referralId?: string };
      onSubmit(formData, data.referralId);
      // Referral ID: data.referralId is available for confirmation screen
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : c.failed);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--zs-theme-surface)] flex flex-col">
      {/* Header */}
      <div className="bg-[var(--zs-theme-primary)] text-white p-4 flex items-center gap-3">
        <button type="button" onClick={onBack} className="text-2xl" aria-label={c.back}><span aria-hidden="true">‹</span></button>
        <h1 className="text-xl font-bold">{c.title}</h1>
      </div>

      {/* Progress Indicator */}
      <div className="flex gap-2 p-4 bg-[var(--zs-theme-surface-muted)]" role="progressbar" aria-valuemin={1} aria-valuemax={4} aria-valuenow={step} aria-label={c.progress.replace("{step}", String(step))}>
        {[1, 2, 3, 4].map((s) => (
          <div
            key={s}
            className={`flex-1 h-2 rounded ${
              s <= step ? "bg-[var(--zs-theme-primary)]" : "bg-[var(--zs-color-surface-sunken)]"
            }`}
          />
        ))}
      </div>

      {/* Error Message */}
      {error && (
        <div className="mx-4 mt-4 p-3 bg-[var(--zs-color-danger-soft)] border border-[color-mix(in_srgb,var(--zs-color-danger)_80%,transparent)] text-[var(--zs-color-danger-text)] rounded">
          {error}
        </div>
      )}

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 pb-24">
        {/* Step 1: Personal Information */}
        {step === 1 && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold">{c.step1}</h2>
            <div>
              <label htmlFor="intake-first-name" className="block text-sm font-medium mb-1">{c.firstName}</label>
              <input
                id="intake-first-name"
                type="text"
                value={formData.firstName}
                onChange={(e) => handleInputChange("firstName", e.target.value)}
                className="w-full border rounded px-3 py-2"
                placeholder={c.firstNamePlaceholder}
                disabled={loading}
              />
            </div>
            <div>
              <label htmlFor="intake-last-name" className="block text-sm font-medium mb-1">{c.lastName}</label>
              <input
                id="intake-last-name"
                type="text"
                value={formData.lastName}
                onChange={(e) => handleInputChange("lastName", e.target.value)}
                className="w-full border rounded px-3 py-2"
                placeholder={c.lastNamePlaceholder}
                disabled={loading}
              />
            </div>
            <div>
              <label htmlFor="intake-dob" className="block text-sm font-medium mb-1">{c.dob}</label>
              <input
                id="intake-dob"
                type="date"
                value={formData.dateOfBirth}
                onChange={(e) => handleInputChange("dateOfBirth", e.target.value)}
                className="w-full border rounded px-3 py-2"
                disabled={loading}
              />
            </div>
            <div>
              <label htmlFor="intake-phone" className="block text-sm font-medium mb-1">{c.phone}</label>
              <input
                id="intake-phone"
                type="tel"
                value={formData.phone}
                onChange={(e) => handleInputChange("phone", e.target.value)}
                className="w-full border rounded px-3 py-2"
                placeholder="(555) 123-4567"
                disabled={loading}
              />
            </div>
            <div>
              <label htmlFor="intake-email" className="block text-sm font-medium mb-1">{c.email}</label>
              <input
                id="intake-email"
                type="email"
                value={formData.email}
                onChange={(e) => handleInputChange("email", e.target.value)}
                className="w-full border rounded px-3 py-2"
                placeholder="email@example.com"
                disabled={loading}
              />
            </div>
          </div>
        )}

        {/* Step 2: Situation Assessment */}
        {step === 2 && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold">{c.step2}</h2>
            <div>
              <label htmlFor="intake-housing-status" className="block text-sm font-medium mb-2">{c.housing}</label>
              <select
                id="intake-housing-status"
                value={formData.housingStatus}
                onChange={(e) => handleInputChange("housingStatus", e.target.value)}
                className="w-full border rounded px-3 py-2"
                disabled={loading}
              >
                <option value="">{c.skip}</option>
                {HOUSING_STATUSES.map((status) => <option key={status} value={status}>{HOUSING_STATUS_LABELS[status][language]}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="intake-income" className="block text-sm font-medium mb-2">{c.income}</label>
              <input
                id="intake-income"
                type="text"
                value={formData.monthlyIncome}
                onChange={(e) => handleInputChange("monthlyIncome", e.target.value)}
                className="w-full border rounded px-3 py-2"
                placeholder="$0"
                disabled={loading}
              />
            </div>
            <div>
              <label htmlFor="intake-family-size" className="block text-sm font-medium mb-2">{c.familySize}</label>
              <input
                id="intake-family-size"
                type="number"
                min="1"
                value={formData.familySize}
                onChange={(e) => handleInputChange("familySize", parseInt(e.target.value))}
                className="w-full border rounded px-3 py-2"
                disabled={loading}
              />
            </div>
            <div>
              <p className="block text-sm font-medium mb-2">{c.services}</p>
              <div className="space-y-2">
                {SERVICE_VALUES.map((service) => (
                  <label key={service} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={formData.servicesNeeded.includes(service)}
                      onChange={() => handleServiceToggle(service)}
                      className="w-4 h-4"
                      disabled={loading}
                    />
                    <span className="text-sm">{c.services_list[service] || service}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Step 3: Documents */}
        {step === 3 && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold">{c.step3}</h2>
            {/* No uploads on the client path (brief (c)4, Privacy 2): just tick what you have. */}
            <p className="text-sm text-[var(--zs-theme-muted)] mb-4">{c.papersHelp}</p>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={formData.hasID}
                onChange={(e) => handleInputChange("hasID", e.target.checked)}
                className="w-4 h-4"
                disabled={loading}
              />
              <span className="text-sm">{c.photoId}</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={formData.hasProofOfIncome}
                onChange={(e) => handleInputChange("hasProofOfIncome", e.target.checked)}
                className="w-4 h-4"
                disabled={loading}
              />
              <span className="text-sm">{c.proofOfIncome}</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={formData.hasMedicalRecords}
                onChange={(e) => handleInputChange("hasMedicalRecords", e.target.checked)}
                className="w-4 h-4"
                disabled={loading}
              />
              <span className="text-sm">{c.medicalRecords}</span>
            </label>
          </div>
        )}

        {/* Step 4: Privacy & Consent */}
        {step === 4 && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold">{c.step4}</h2>
            
            <div className="bg-[var(--zs-theme-primary-soft)] border border-[color-mix(in_srgb,var(--zs-theme-primary)_35%,transparent)] rounded p-3">
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={formData.ageVerified}
                  onChange={(e) => handleInputChange("ageVerified", e.target.checked)}
                  className="w-4 h-4 mt-1"
                  disabled={loading}
                />
                <span className="text-sm">{c.age}</span>
              </label>
            </div>

            <div>
              <p className="block text-sm font-medium mb-2">{c.locationPrivacy}</p>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={formData.locationPrivacy}
                  onChange={(e) => handleInputChange("locationPrivacy", e.target.checked)}
                  className="w-4 h-4"
                  disabled={loading}
                />
                <span className="text-sm">{c.hideLocation}</span>
              </label>
            </div>

            <div className="bg-[var(--zs-color-success-soft)] border border-[color-mix(in_srgb,var(--zs-color-success-text)_35%,transparent)] rounded p-3">
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={formData.dataSharing}
                  onChange={(e) => handleInputChange("dataSharing", e.target.checked)}
                  className="w-4 h-4 mt-1"
                  disabled={loading}
                />
                <span className="text-sm">{c.consent}</span>
              </label>
            </div>

            {formData.housingStatus && <div className="bg-[var(--zs-theme-surface-muted)] border border-[var(--zs-color-border)] rounded p-3">
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={formData.sdohConsent}
                  onChange={(e) => handleInputChange("sdohConsent", e.target.checked)}
                  className="w-4 h-4 mt-1"
                  disabled={loading}
                />
                <span className="text-sm">{c.sdoh}</span>
              </label>
            </div>}

            <div>
              <label htmlFor="intake-contact-preference" className="block text-sm font-medium mb-2">{c.reach}</label>
              <select
                id="intake-contact-preference"
                value={formData.contactPreference}
                onChange={(e) => handleInputChange("contactPreference", e.target.value)}
                className="w-full border rounded px-3 py-2"
                disabled={loading}
              >
                {CONTACT_PREFERENCES.map((preference) => <option key={preference} value={preference}>{CONTACT_PREFERENCE_LABELS[preference][language]}</option>)}
              </select>
            </div>

            <div>
              <p className="block text-sm font-medium mb-2">{c.accessibility}</p>
              <div className="space-y-2">
                {ACCESS_VALUES.map((need) => (
                  <label key={need} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={formData.accessibilityNeeds.includes(need)}
                      onChange={() => handleAccessibilityToggle(need)}
                      className="w-4 h-4"
                      disabled={loading}
                    />
                    <span className="text-sm">{c.access_list[need] || need}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer Buttons */}
      <div className="fixed bottom-0 left-0 right-0 bg-[var(--zs-theme-surface)] border-t p-4 flex gap-3">
        <button
          onClick={() => setStep(Math.max(1, step - 1))}
          disabled={step === 1 || loading}
          className="flex-1 px-4 py-3 border rounded font-medium disabled:opacity-50"
        >
          {c.backButton}
        </button>
        {step < 4 ? (
          <button
            onClick={() => setStep(step + 1)}
            disabled={!canProceed() || loading}
            className="flex-1 px-4 py-3 bg-[var(--zs-theme-primary)] text-white rounded font-medium disabled:opacity-50"
          >
            {c.next}
          </button>
        ) : (
          <button
            onClick={handleSubmit}
            disabled={!canProceed() || loading}
            className="flex-1 px-4 py-3 bg-[var(--zs-color-success-strong)] text-white rounded font-medium disabled:opacity-50"
          >
            {loading ? c.submitting : c.submit}
          </button>
        )}
      </div>
    </div>
  );
}
