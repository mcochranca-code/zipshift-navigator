import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ShieldCheck, UserCircle } from "lucide-react";
import AdminControlCenter from "./AdminControlCenter";
import ResearchConsentPanel from "./ResearchConsentPanel";
import { Badge, Button, Card, Field, ListRow, Notice, Page, SectionHeader, StatePanel } from "./kit/Kit";

interface ClientUser {
  id: string;
  email: string;
  displayName: string;
  role: "client" | "admin" | "researcher";
}

interface ProfileData {
  phone: string | null;
  city: string | null;
  language: "en" | "es";
  accessibility: string[];
}

interface ProviderSummary {
  record_id: string;
  org_name: string;
  service_category: string;
  city: string;
  phone: string;
  hours: string;
}

interface ClientCase {
  id: string;
  caseNumber: string;
  serviceCategory: string;
  status: string;
  priority: string;
  createdAt: number;
  updatedAt: number;
}

type Lang = "en" | "es";
type OAuthProvider = "google" | "microsoft";
const OAUTH_PROVIDER_ORDER: OAuthProvider[] = ["google", "microsoft"];
const OAUTH_ERROR_KEYS = ["cancelled", "expired", "unavailable", "provider_error", "email_missing", "email_unverified", "staff_account", "account_inactive", "locked", "rate_limited"] as const;
type OAuthErrorKey = (typeof OAUTH_ERROR_KEYS)[number];

interface ClientProfileProps {
  providers: ProviderSummary[];
  onBack: () => void;
  onSessionChange: (user: ClientUser | null, saved: string[]) => void;
  language?: Lang;
  /** Deep link: open the consent section (and one agreement in it). */
  focus?: string;
  consentId?: string;
  /** Opens the privacy notice. */
  onOpenPrivacy?: () => void;
  /** Opens a referral's status. */
  onOpenReferral?: (caseId: string) => void;
}

const ACCESSIBILITY_NEEDS = ["Large print", "Screen reader support", "Sign language interpreter"] as const;

export const PROFILE_COPY = {
  en: {
    introIn: "Your saved places, your choices and your referrals.",
    introOut: "Make a free account to save places and follow your requests. You can also keep using ZipShift without one.",
    loading: "Loading your profile",
    signIn: "Sign in", create: "Create account", forgot: "Forgot password?", backToSignIn: "Back to sign in",
    tabs: "Sign in or create an account",
    name: "Name", namePlaceholder: "Your name",
    dob: "Date of birth", dobHint: "Used only to check the date makes sense.",
    email: "Email", emailPlaceholder: "you@example.com",
    password: "Password", passwordPlaceholder: "At least 12 characters, with a number",
    createButton: "Create my account", signInButton: "Sign in",
    forgotIntro: "Enter your email and we will prepare a reset link. For safety, we do not say if an account exists.",
    prepareReset: "Send reset link",
    created: "Your account is ready.", welcome: "Welcome back.",
    authError: "We could not sign you in. Check your email and password.",
    resetError: "We could not start the reset.",
    signOut: "Sign out",
    staffIntro: "This is a staff account. Your workspace tools are in the menu.",
    staffRole: { admin: "Administrator", researcher: "Staff", client: "Client" },
    details: "Your details",
    phone: "Phone", city: "Home city", selectCity: "Choose a city", language: "Language",
    accessibility: "Accessibility needs",
    needs: { "Large print": "Large print", "Screen reader support": "Screen reader support", "Sign language interpreter": "Sign language interpreter" } as Record<string, string>,
    save: "Save my details", saved: "Your details were saved.", saveError: "We could not save your details.",
    savedPlaces: "Saved places", savedEmpty: "No saved places yet. Tap the heart on a place to keep it here.", remove: "Remove", removeError: "We could not remove that place.",
    consentTitle: "Consent choices",
    serviceConsent: "Service consent",
    serviceConsentBody: "You choose what we share to connect you with help. You can change your mind at any time. Sharing for services and taking part in research are separate choices.",
    readPrivacy: "Read the privacy notice",
    referrals: "My referrals", referralsEmpty: "Requests you send while signed in show here.", viewStatus: "View status", sent: "Sent",
    continueWith: { google: "Continue with Google", microsoft: "Continue with Microsoft" } as Record<OAuthProvider, string>,
    orEmail: "or use your email",
    oauthOptions: "Other ways to sign in",
    oauthCreated: "Your account is ready. You signed in with your Google or Microsoft account.",
    dobNeeded: "Please add your date of birth once. We did not ask for it when you signed up.",
    oauthErrors: {
      cancelled: "Sign-in was cancelled. You can try again or use your email.",
      expired: "That sign-in took too long or was started in another window. Please try again.",
      unavailable: "That sign-in option is not available right now. Use your email instead.",
      provider_error: "We could not finish signing you in with that account. Please try again, or use your email.",
      email_missing: "That account did not share an email address with us, so we could not sign you in. Use your email instead.",
      email_unverified: "We could not confirm the email on that account. Sign in with your email and password instead.",
      staff_account: "This email belongs to a staff account. Staff sign in with a password and two-step sign-in, from Staff sign-in.",
      account_inactive: "This account is turned off. Contact the program if you think this is a mistake.",
      locked: "Too many failed sign-in attempts. Try again in 15 minutes.",
      rate_limited: "Too many sign-in attempts from this device. Please wait a few minutes and try again.",
    } as Record<OAuthErrorKey, string>,
  },
  es: {
    introIn: "Sus lugares guardados, sus decisiones y sus referencias.",
    introOut: "Cree una cuenta gratis para guardar lugares y seguir sus solicitudes. También puede usar ZipShift sin cuenta.",
    loading: "Cargando su perfil",
    signIn: "Iniciar sesión", create: "Crear cuenta", forgot: "¿Olvidó su contraseña?", backToSignIn: "Volver a iniciar sesión",
    tabs: "Iniciar sesión o crear una cuenta",
    name: "Nombre", namePlaceholder: "Su nombre",
    dob: "Fecha de nacimiento", dobHint: "Solo la usamos para revisar que la fecha tenga sentido.",
    email: "Correo electrónico", emailPlaceholder: "usted@ejemplo.com",
    password: "Contraseña", passwordPlaceholder: "Al menos 12 caracteres, con un número",
    createButton: "Crear mi cuenta", signInButton: "Iniciar sesión",
    forgotIntro: "Escriba su correo y preparamos un enlace para cambiar la contraseña. Por seguridad, no decimos si la cuenta existe.",
    prepareReset: "Enviar enlace",
    created: "Su cuenta está lista.", welcome: "Bienvenido de nuevo.",
    authError: "No pudimos iniciar su sesión. Revise su correo y contraseña.",
    resetError: "No pudimos empezar el cambio de contraseña.",
    signOut: "Cerrar sesión",
    staffIntro: "Esta es una cuenta del personal. Sus herramientas están en el menú.",
    staffRole: { admin: "Administración", researcher: "Personal", client: "Cliente" },
    details: "Sus datos",
    phone: "Teléfono", city: "Ciudad", selectCity: "Elija una ciudad", language: "Idioma",
    accessibility: "Necesidades de accesibilidad",
    needs: { "Large print": "Letra grande", "Screen reader support": "Lector de pantalla", "Sign language interpreter": "Intérprete de lengua de señas" } as Record<string, string>,
    save: "Guardar mis datos", saved: "Guardamos sus datos.", saveError: "No pudimos guardar sus datos.",
    savedPlaces: "Lugares guardados", savedEmpty: "Todavía no guarda lugares. Toque el corazón de un lugar para guardarlo aquí.", remove: "Quitar", removeError: "No pudimos quitar ese lugar.",
    consentTitle: "Mis consentimientos",
    serviceConsent: "Consentimiento de servicios",
    serviceConsentBody: "Usted decide qué compartimos para conectarle con ayuda. Puede cambiar de opinión cuando quiera. Compartir para recibir servicios y participar en investigación son decisiones separadas.",
    readPrivacy: "Leer el aviso de privacidad",
    referrals: "Mis referencias", referralsEmpty: "Aquí verá las solicitudes que envíe con su sesión iniciada.", viewStatus: "Ver estado", sent: "Enviada",
    continueWith: { google: "Continuar con Google", microsoft: "Continuar con Microsoft" } as Record<OAuthProvider, string>,
    orEmail: "o use su correo",
    oauthOptions: "Otras formas de iniciar sesión",
    oauthCreated: "Su cuenta está lista. Inició sesión con su cuenta de Google o Microsoft.",
    dobNeeded: "Agregue su fecha de nacimiento una sola vez. No se la pedimos al crear la cuenta.",
    oauthErrors: {
      cancelled: "Se canceló el inicio de sesión. Puede intentarlo otra vez o usar su correo.",
      expired: "El inicio de sesión tardó mucho o empezó en otra ventana. Inténtelo otra vez.",
      unavailable: "Esa forma de iniciar sesión no está disponible ahora. Use su correo.",
      provider_error: "No pudimos terminar de iniciar su sesión con esa cuenta. Inténtelo otra vez o use su correo.",
      email_missing: "Esa cuenta no compartió un correo con nosotros, así que no pudimos iniciar su sesión. Use su correo.",
      email_unverified: "No pudimos confirmar el correo de esa cuenta. Inicie sesión con su correo y contraseña.",
      staff_account: "Este correo es de una cuenta del personal. El personal entra con contraseña y verificación en dos pasos, desde el acceso para el personal.",
      account_inactive: "Esta cuenta está desactivada. Comuníquese con el programa si cree que es un error.",
      locked: "Demasiados intentos fallidos. Inténtelo otra vez en 15 minutos.",
      rate_limited: "Demasiados intentos desde este dispositivo. Espere unos minutos e inténtelo otra vez.",
    } as Record<OAuthErrorKey, string>,
  },
};

/** Reads and removes ?oauth= / ?oauth_error= that the sign-in callback adds, keeping the rest of the URL. */
export function takeOAuthResult(): { created: boolean; signedIn: boolean; error: OAuthErrorKey | "unknown" | null } {
  if (typeof window === "undefined") return { created: false, signedIn: false, error: null };
  const url = new URL(window.location.href);
  const result = url.searchParams.get("oauth");
  const errorCode = url.searchParams.get("oauth_error");
  if (!result && !errorCode) return { created: false, signedIn: false, error: null };
  url.searchParams.delete("oauth");
  url.searchParams.delete("oauth_error");
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  const error = errorCode ? ((OAUTH_ERROR_KEYS as readonly string[]).includes(errorCode) ? errorCode as OAuthErrorKey : "unknown") : null;
  return { created: result === "created", signedIn: result === "signed_in", error };
}

/** Brand marks from /brand (official colours live in the SVG files, outside the token-only screens). */
function ProviderMark({ provider }: { provider: OAuthProvider }) {
  return <img src={provider === "google" ? "/brand/google-g.svg" : "/brand/microsoft.svg"} alt="" aria-hidden="true" width={18} height={18} />;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "include", ...init });
  const text = await response.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { throw new Error("bad response"); }
  if (!response.ok) throw new Error(body?.error || "failed");
  return body as T;
}

export default function ClientProfile({ providers, onSessionChange, language = "en", focus, consentId, onOpenPrivacy, onOpenReferral }: ClientProfileProps) {
  const copy = PROFILE_COPY[language];
  const [user, setUser] = useState<ClientUser | null>(null);
  const [profile, setProfile] = useState<ProfileData>({ phone: "", city: "", language: "en", accessibility: [] });
  const [saved, setSaved] = useState<string[]>([]);
  const [cases, setCases] = useState<ClientCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"signin" | "create" | "forgot">("signin");
  const [form, setForm] = useState({ displayName: "", email: "", password: "", dateOfBirth: "" });
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [oauthProviders, setOauthProviders] = useState<OAuthProvider[]>([]);
  const [needsDateOfBirth, setNeedsDateOfBirth] = useState(false);
  const [dateOfBirth, setDateOfBirth] = useState("");

  const savedProviders = useMemo(() => providers.filter((provider) => saved.includes(provider.record_id)), [providers, saved]);

  const loadProfile = async () => {
    setLoading(true);
    try {
      const auth = await requestJson<{ user: ClientUser }>("/api/auth/me");
      if (auth.user.role !== "client") {
        setUser(auth.user);
        setSaved([]);
        setCases([]);
        onSessionChange(auth.user, []);
        return;
      }
      const [profileResult, savedResult, caseResult] = await Promise.all([
        requestJson<{ user: ClientUser; profile: ProfileData | null; needsDateOfBirth?: boolean }>("/api/profile"),
        requestJson<{ saved: Array<{ providerId: string }> }>("/api/saved-resources"),
        requestJson<{ cases: ClientCase[] }>("/api/cases/mine"),
      ]);
      setUser(profileResult.user);
      setProfile(profileResult.profile || { phone: "", city: "", language: "en", accessibility: [] });
      setNeedsDateOfBirth(Boolean(profileResult.needsDateOfBirth));
      const savedIds = savedResult.saved.map((item) => item.providerId);
      setSaved(savedIds);
      setCases(caseResult.cases);
      onSessionChange(profileResult.user, savedIds);
    } catch {
      setUser(null);
      setSaved([]);
      onSessionChange(null, []);
    } finally { setLoading(false); }
  };

  useEffect(() => {
    // Back from "Continue with Google/Microsoft": show the result in plain language.
    const oauth = takeOAuthResult();
    if (oauth.error) setError(oauth.error === "unknown" ? copy.oauthErrors.provider_error : copy.oauthErrors[oauth.error]);
    else if (oauth.created) setNotice(copy.oauthCreated);
    else if (oauth.signedIn) setNotice(copy.welcome);
    void loadProfile();
    // Only configured providers get a button; a failed lookup just shows email sign-in.
    requestJson<{ providers?: string[] }>("/api/auth/oauth/providers")
      .then((result) => setOauthProviders(OAUTH_PROVIDER_ORDER.filter((provider) => result.providers?.includes(provider))))
      .catch(() => setOauthProviders([]));
  }, []);
  useEffect(() => {
    if (focus !== "consents" || loading || !user) return;
    document.getElementById("zs-profile-consents")?.scrollIntoView?.({ block: "start" });
  }, [focus, loading, user]);

  const submitAuth = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await requestJson(mode === "create" ? "/api/auth/register" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "create" ? form : { email: form.email, password: form.password }),
      });
      await loadProfile();
      setNotice(mode === "create" ? copy.created : copy.welcome);
    } catch (err) { setError(err instanceof Error && err.message !== "failed" ? err.message : copy.authError); }
  };

  const requestPasswordReset = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      const result = await requestJson<{ message: string; resetToken?: string }>("/api/auth/forgot-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: form.email }) });
      setNotice(result.resetToken ? `${result.message} (${result.resetToken})` : result.message);
    } catch { setError(copy.resetError); }
  };

  const saveProfile = async () => {
    setError(null);
    try {
      await requestJson("/api/profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ displayName: user?.displayName, ...profile, ...(needsDateOfBirth && dateOfBirth ? { dateOfBirth } : {}) }) });
      if (needsDateOfBirth && dateOfBirth) setNeedsDateOfBirth(false);
      setNotice(copy.saved);
    } catch (err) { setError(err instanceof Error && err.message !== "failed" && err.message !== "bad response" ? err.message : copy.saveError); }
  };

  const removeSaved = async (providerId: string) => {
    try {
      await requestJson(`/api/saved-resources/${providerId}`, { method: "DELETE" });
      const next = saved.filter((id) => id !== providerId);
      setSaved(next);
      onSessionChange(user, next);
    } catch { setError(copy.removeError); }
  };

  const logout = async () => {
    await requestJson("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setUser(null);
    setSaved([]);
    onSessionChange(null, []);
  };

  if (loading) return <Page data-screen="client-profile"><StatePanel kind="loading" title={copy.loading} /></Page>;
  // The service consent notice ("consent-agreement-…") is this card; study consents are in the panel below.
  const serviceConsentFocus = Boolean(consentId?.startsWith("consent-agreement"));
  const dateFormat = (value: number) => new Date(value).toLocaleDateString(language === "es" ? "es-US" : "en-US", { month: "short", day: "numeric", year: "numeric" });

  return (
    <Page data-screen="client-profile">
      <p className="zs-page__intro">{user ? copy.introIn : copy.introOut}</p>
      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      {!user ? (
        <Card>
          {mode === "forgot" ? (
            <form onSubmit={requestPasswordReset} className="zs-stack">
              <p className="zs-card__sub" style={{ marginTop: 0 }}>{copy.forgotIntro}</p>
              <Field label={copy.email}><input required type="email" autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder={copy.emailPlaceholder} /></Field>
              <button type="submit" className="zs-btn zs-btn--primary zs-btn--block">{copy.prepareReset}</button>
              <Button tone="ghost" block onClick={() => setMode("signin")}>{copy.backToSignIn}</Button>
            </form>
          ) : (
            <form onSubmit={submitAuth} className="zs-stack">
              <div className="zs-segmented" role="group" aria-label={copy.tabs}>
                <button type="button" aria-pressed={mode === "signin"} onClick={() => setMode("signin")}>{copy.signIn}</button>
                <button type="button" aria-pressed={mode === "create"} onClick={() => setMode("create")}>{copy.create}</button>
              </div>
              {oauthProviders.length > 0 && <>
                <div className="zs-stack" role="group" aria-label={copy.oauthOptions}>
                  {oauthProviders.map((provider) => (
                    <a key={provider} className="zs-btn zs-btn--secondary zs-btn--block" href={`/api/auth/oauth/${provider}/start`} data-oauth-provider={provider}>
                      <ProviderMark provider={provider} /><span>{copy.continueWith[provider]}</span>
                    </a>
                  ))}
                </div>
                <p className="zs-card__sub" style={{ textAlign: "center", margin: 0 }}>{copy.orEmail}</p>
              </>}
              {mode === "create" && <>
                <Field label={copy.name}><input required minLength={2} maxLength={100} autoComplete="name" value={form.displayName} onChange={(event) => setForm({ ...form, displayName: event.target.value })} placeholder={copy.namePlaceholder} /></Field>
                <Field label={copy.dob} hint={copy.dobHint}><input required type="date" value={form.dateOfBirth} onChange={(event) => setForm({ ...form, dateOfBirth: event.target.value })} /></Field>
              </>}
              <Field label={copy.email}><input required type="email" autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder={copy.emailPlaceholder} /></Field>
              <Field label={copy.password}><input required minLength={12} type="password" autoComplete={mode === "create" ? "new-password" : "current-password"} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder={copy.passwordPlaceholder} /></Field>
              <button type="submit" className="zs-btn zs-btn--primary zs-btn--block">{mode === "create" ? copy.createButton : copy.signInButton}</button>
              {mode === "signin" && <Button tone="ghost" block onClick={() => setMode("forgot")}>{copy.forgot}</Button>}
            </form>
          )}
        </Card>
      ) : user.role !== "client" ? (
        <>
          <Card>
            <div className="zs-card__row">
              <div><p className="zs-eyebrow">{copy.staffRole[user.role]}</p><h2 className="zs-card__title" style={{ marginTop: 4 }}>{user.displayName}</h2><p className="zs-card__sub">{user.email}</p><p className="zs-card__sub">{copy.staffIntro}</p></div>
              <Button tone="secondary" size="sm" onClick={() => void logout()}>{copy.signOut}</Button>
            </div>
          </Card>
          {user.role === "admin" && <div className="zs-staff"><AdminControlCenter /></div>}
        </>
      ) : (
        <>
          <Card>
            <div className="zs-card__row">
              <div style={{ display: "flex", gap: 12, alignItems: "center" }}><span className="zs-list-row__icon" aria-hidden="true"><UserCircle size={22} /></span><div><h2 className="zs-card__title">{user.displayName}</h2><p className="zs-card__sub" style={{ marginTop: 0 }}>{user.email}</p></div></div>
              <Button tone="secondary" size="sm" onClick={() => void logout()}>{copy.signOut}</Button>
            </div>
          </Card>

          <SectionHeader title={copy.details} id="zs-profile-details" />
          <Card aria-labelledby="zs-profile-details">
            <div className="zs-stack">
              {needsDateOfBirth && <Field label={copy.dob} hint={copy.dobNeeded}><input type="date" value={dateOfBirth} onChange={(event) => setDateOfBirth(event.target.value)} /></Field>}
              <Field label={copy.phone}><input type="tel" autoComplete="tel" value={profile.phone || ""} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} /></Field>
              <Field label={copy.city}><select value={profile.city || ""} onChange={(event) => setProfile({ ...profile, city: event.target.value })}><option value="">{copy.selectCity}</option><option value="Modesto">Modesto</option><option value="Turlock">Turlock</option><option value="Ceres">Ceres</option></select></Field>
              <Field label={copy.language}><select value={profile.language} onChange={(event) => setProfile({ ...profile, language: event.target.value as Lang })}><option value="en">English</option><option value="es">Español</option></select></Field>
              <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
                <legend className="zs-field">{copy.accessibility}</legend>
                {ACCESSIBILITY_NEEDS.map((need) => <label key={need} className="zs-check"><input type="checkbox" checked={profile.accessibility.includes(need)} onChange={() => setProfile({ ...profile, accessibility: profile.accessibility.includes(need) ? profile.accessibility.filter((item) => item !== need) : [...profile.accessibility, need] })} /><span>{copy.needs[need]}</span></label>)}
              </fieldset>
              <Button block onClick={() => void saveProfile()}>{copy.save}</Button>
            </div>
          </Card>

          <SectionHeader title={copy.savedPlaces} id="zs-profile-saved" />
          {savedProviders.length ? (
            <ul className="zs-list zs-stagger" aria-labelledby="zs-profile-saved">
              {savedProviders.map((provider) => <li key={provider.record_id}><ListRow title={provider.org_name} subtitle={`${provider.service_category} · ${provider.city}`} trailing={<Button tone="danger" size="sm" onClick={() => void removeSaved(provider.record_id)}>{copy.remove}</Button>} /></li>)}
            </ul>
          ) : <StatePanel kind="empty" title={copy.savedPlaces} body={copy.savedEmpty} />}

          <SectionHeader title={copy.consentTitle} id="zs-profile-consents" />
          <div className="zs-stack" data-focus={focus === "consents" || undefined}>
            <Card tone={serviceConsentFocus ? "selected" : undefined} id="consent-service" data-deep-linked={serviceConsentFocus || undefined}>
              <div className="zs-card__row" style={{ justifyContent: "flex-start" }}>
                <span className="zs-list-row__icon" aria-hidden="true"><ShieldCheck size={20} /></span>
                <div><h3 className="zs-card__title">{copy.serviceConsent}</h3><p className="zs-card__sub">{copy.serviceConsentBody}</p></div>
              </div>
              {onOpenPrivacy && <div className="zs-card__actions"><Button tone="secondary" size="sm" onClick={onOpenPrivacy}>{copy.readPrivacy}</Button></div>}
            </Card>
            <ResearchConsentPanel language={language} focusConsentId={consentId} />
          </div>

          <SectionHeader title={copy.referrals} id="zs-profile-referrals" />
          {cases.length ? (
            <ul className="zs-list zs-stagger" aria-labelledby="zs-profile-referrals">
              {cases.map((caseRecord) => <li key={caseRecord.id}><ListRow title={caseRecord.serviceCategory} subtitle={`${caseRecord.caseNumber} · ${copy.sent} ${dateFormat(caseRecord.createdAt)}`} meta={<Badge>{caseRecord.status.replace("_", " ")}</Badge>} action={onOpenReferral ? copy.viewStatus : undefined} chevron={Boolean(onOpenReferral)} onClick={onOpenReferral ? () => onOpenReferral(caseRecord.id) : undefined} /></li>)}
            </ul>
          ) : <StatePanel kind="empty" title={copy.referrals} body={copy.referralsEmpty} />}
        </>
      )}
    </Page>
  );
}
