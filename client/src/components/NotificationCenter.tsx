import { useEffect, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { Bell, CheckCheck, ClipboardList, FileSignature, HeartHandshake, RefreshCw, ShieldCheck, UserCog } from "lucide-react";
import { ChipRow } from "./flow/FlowChrome";
import { Button, Page, StatePanel } from "./kit/Kit";
import { NOTIFICATION_ACTION_LABELS, notificationTarget, routeToSearch, type AppRoute, type NavContext, type NotificationCategory, type NotificationInput } from "../lib/routes";

export type NotificationRecord = NotificationInput;

type NotificationCenterProps = {
  language?: "en" | "es";
  /** Who is signed in, so staff and client notifications open the right workspace. */
  ctx?: NavContext;
  /** Opens the screen a card points at (the same routes the menu uses). */
  onOpenRoute?: (route: AppRoute) => void;
  onBack: () => void;
  onProfile: () => void;
  onHelp: () => void;
  onRead?: (id: string) => void;
  initialNotifications?: NotificationRecord[];
};

const READ_KEY = "zipshift-notification-read";
type NotificationFilter = "all" | NotificationCategory;

export const NOTIFICATION_COPY = {
  en: {
    intro: "Each card opens the notice, form or referral it is about.",
    filters: "Filter notifications",
    all: "All",
    privacy: "Privacy",
    consent: "Consent",
    referral: "Referrals",
    care: "Care steps",
    documents: "Documents to sign",
    staff: "Staff",
    unread: "unread",
    unreadLabel: "Unread",
    readLabel: "Read",
    markAll: "Mark all as read",
    loading: "Loading your updates",
    signedOutTitle: "Sign in to see your updates",
    signedOutBody: "Your referral updates and consent reminders show here after you sign in.",
    signIn: "Sign in",
    emptyTitle: "You are all caught up",
    emptyFilter: "Nothing in this filter",
    emptyBody: "New privacy notices, consent reminders and referral updates will show here.",
    checked: "Last checked",
    checkAgain: "Check again",
    needHelp: "Need help now?",
    needHelpBody: "Ask for help and we will connect you.",
    askHelp: "Ask for help",
    nearest: "Opens the closest page we have for this.",
  },
  es: {
    intro: "Cada tarjeta abre el aviso, formulario o referencia del que habla.",
    filters: "Filtrar notificaciones",
    all: "Todas",
    privacy: "Privacidad",
    consent: "Consentimiento",
    referral: "Referencias",
    care: "Pasos de cuidado",
    documents: "Documentos para firmar",
    staff: "Personal",
    unread: "sin leer",
    unreadLabel: "Sin leer",
    readLabel: "Leída",
    markAll: "Marcar todo como leído",
    loading: "Cargando sus avisos",
    signedOutTitle: "Inicie sesión para ver sus avisos",
    signedOutBody: "Aquí verá los avisos de sus referencias y consentimientos después de iniciar sesión.",
    signIn: "Iniciar sesión",
    emptyTitle: "No tiene avisos nuevos",
    emptyFilter: "No hay nada en este filtro",
    emptyBody: "Aquí verá avisos de privacidad, de consentimiento y de sus referencias.",
    checked: "Revisado a las",
    checkAgain: "Revisar otra vez",
    needHelp: "¿Necesita ayuda ahora?",
    needHelpBody: "Pida ayuda y le conectamos.",
    askHelp: "Pedir ayuda",
    nearest: "Abre la página más cercana que tenemos.",
  },
};

/** Spanish for the titles the server sends (messages carry record details and stay as sent). */
const TITLE_ES: Record<string, string> = {
  "Privacy notice available": "Aviso de privacidad disponible",
  "Consent agreement review": "Revise su acuerdo de consentimiento",
  "Access feedback recorded": "Comentario de acceso guardado",
  "Your referral follow-up was recorded": "Se guardó el seguimiento de su referencia",
  "Thanks for telling us how it went": "Gracias por contarnos cómo le fue",
  "Your referral information was updated": "Se actualizó la información de su referencia",
  "Referral request submitted": "Se envió la solicitud de referencia",
  "Your referral received a staff update": "Su referencia tiene una novedad del personal",
  "Your referral record was updated": "Se actualizó el registro de su referencia",
  "Your care plan received a milestone update": "Su plan de cuidado tiene un paso nuevo",
  "Your care plan milestone was updated": "Se actualizó un paso de su plan de cuidado",
  "Your care plan milestone was completed": "Se completó un paso de su plan de cuidado",
  "Referral update": "Novedad de su referencia",
};

const CATEGORY_ICONS: Record<NotificationCategory, LucideIcon> = { privacy: ShieldCheck, consent: ClipboardList, referral: Bell, care: HeartHandshake, documents: FileSignature, staff: UserCog };

function loadReadIds() {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(READ_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

export default function NotificationCenter({ language = "en", ctx = { account: null }, onOpenRoute, onProfile, onHelp, onRead, initialNotifications = [] }: NotificationCenterProps) {
  const copy = NOTIFICATION_COPY[language];
  const [notifications, setNotifications] = useState<NotificationRecord[]>(initialNotifications);
  const [readIds, setReadIds] = useState<string[]>(loadReadIds);
  const [lastChecked, setLastChecked] = useState(() => new Date());
  const [loading, setLoading] = useState(() => typeof window !== "undefined" && initialNotifications.length === 0);
  const [signedOut, setSignedOut] = useState(false);
  const [filter, setFilter] = useState<NotificationFilter>("all");

  const refresh = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/notifications", { credentials: "include" });
      if (response.status === 401) { setSignedOut(true); setNotifications([]); return; }
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error || "error");
      setSignedOut(false);
      setNotifications(body.notifications || []);
      setLastChecked(new Date());
    } catch {
      setNotifications((current) => current);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (!initialNotifications.length) void refresh(); }, []);

  const persist = (next: string[]) => { try { localStorage.setItem(READ_KEY, JSON.stringify(next.slice(-100))); } catch { /* storage may be unavailable */ } };
  const markRead = (id: string) => {
    if (readIds.includes(id)) return;
    const next = [...readIds, id];
    setReadIds(next);
    persist(next);
    onRead?.(id);
  };
  const markAllRead = () => {
    const next = Array.from(new Set([...readIds, ...notifications.map((notification) => notification.id)]));
    setReadIds(next);
    persist(next);
  };

  const items = notifications.map((notification) => ({ notification, target: notificationTarget(notification, ctx) }));
  const unread = items.filter(({ notification }) => !readIds.includes(notification.id)).length;
  const categories = Array.from(new Set(items.map(({ target }) => target.category)));
  const visible = items.filter(({ target }) => filter === "all" || target.category === filter);
  const open = (notification: NotificationRecord, route: AppRoute) => { markRead(notification.id); onOpenRoute?.(route); };

  return (
    <Page data-screen="notifications">
      <div className="zs-card__row" style={{ alignItems: "center" }}>
        <p className="zs-page__intro">{copy.intro}</p>
        {unread > 0 ? <span className="zs-badge" data-unread-count>{unread} {copy.unread}</span> : null}
      </div>
      {categories.length > 1 ? (
        <ChipRow label={copy.filters} value={filter} onChange={(id) => setFilter(id as NotificationFilter)} chips={[{ id: "all", label: copy.all }, ...categories.map((category) => ({ id: category, label: copy[category] }))]} />
      ) : null}
      {loading ? (
        <StatePanel kind="loading" title={copy.loading} />
      ) : signedOut ? (
        <StatePanel kind="info" icon={<Bell size={26} />} title={copy.signedOutTitle} body={copy.signedOutBody} action={<Button onClick={onProfile}>{copy.signIn}</Button>} />
      ) : visible.length ? (
        <>
          <ul className="zs-list zs-list--gap zs-stagger" aria-label={copy.filters}>
            {visible.map(({ notification, target }) => {
              const read = readIds.includes(notification.id);
              const Icon = CATEGORY_ICONS[target.category];
              const title = language === "es" ? TITLE_ES[notification.title] || notification.title : notification.title;
              const actionLabel = NOTIFICATION_ACTION_LABELS[target.action][language];
              return (
                <li key={notification.id}>
                  <button
                    type="button"
                    className="zs-list-row zs-notification"
                    data-notification-id={notification.id}
                    data-route={routeToSearch(target.route)}
                    data-action={target.action}
                    data-unread={!read || undefined}
                    aria-label={`${actionLabel}: ${title}. ${read ? copy.readLabel : copy.unreadLabel}`}
                    onClick={() => open(notification, target.route)}
                  >
                    <span className="zs-list-row__icon" aria-hidden="true"><Icon size={20} /></span>
                    <span className="zs-list-row__text">
                      <span className="zs-list-row__title">{title}</span>
                      <span className="zs-list-row__sub">{notification.message}</span>
                      <span className="zs-list-row__sub">{new Date(notification.createdAt).toLocaleString(language === "es" ? "es-US" : "en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}{target.approximate ? ` · ${copy.nearest}` : ""}</span>
                    </span>
                    {!read ? <span className="zs-unread-dot" aria-hidden="true" /> : null}
                    <span className="zs-list-row__action" aria-hidden="true">{actionLabel}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {unread > 0 ? <Button tone="secondary" onClick={markAllRead}><CheckCheck size={18} aria-hidden="true" />{copy.markAll}</Button> : null}
        </>
      ) : (
        <StatePanel kind="empty" title={filter === "all" ? copy.emptyTitle : copy.emptyFilter} body={copy.emptyBody} action={<Button tone="secondary" onClick={() => void refresh()}><RefreshCw size={16} aria-hidden="true" />{copy.checkAgain}</Button>} />
      )}
      <p className="zs-page__intro" style={{ fontSize: 13 }}>{copy.checked} {lastChecked.toLocaleTimeString(language === "es" ? "es-US" : "en-US", { hour: "numeric", minute: "2-digit" })}</p>
      <section className="zs-card zs-card--flat" aria-labelledby="zs-notify-help">
        <h2 id="zs-notify-help" className="zs-card__title">{copy.needHelp}</h2>
        <p className="zs-card__sub">{copy.needHelpBody}</p>
        <div className="zs-card__actions"><Button tone="secondary" size="sm" onClick={onHelp}>{copy.askHelp}</Button></div>
      </section>
    </Page>
  );
}
