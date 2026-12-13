import { LockKeyhole } from "lucide-react";
import { useFieldOperations } from "./FieldOperationsContext";
export default function PrivacyModeToggle() { const { privacyMode, setPrivacyMode } = useFieldOperations(); return <button onClick={() => setPrivacyMode(!privacyMode)} aria-pressed={privacyMode} className={`rounded-xl px-3 py-2 text-xs font-black ${privacyMode ? "bg-brand text-white" : "bg-[var(--zs-theme-surface-muted)] text-[var(--zs-theme-text)]"}`}><LockKeyhole size={14} className="mr-1 inline" />Privacy {privacyMode ? "on" : "off"}</button>; }
