import { Wifi, WifiOff } from "lucide-react";
import { useFieldOperations } from "./FieldOperationsContext";
export default function OfflineIndicator() { const { online, queue } = useFieldOperations(); if (online) return null; return <div className="fixed bottom-[5.5rem] left-1/2 z-[79] -translate-x-1/2 rounded-full bg-[var(--zs-color-warning-soft)] px-4 py-2 text-xs font-black text-[var(--zs-color-warning-text)] shadow-lg"><WifiOff size={14} className="mr-1 inline" />Offline · {queue.length} queued</div>; }
export function OnlineStatus() { const { online } = useFieldOperations(); return online ? <Wifi size={14} className="text-[var(--zs-color-success-text)]" /> : <WifiOff size={14} className="text-[var(--zs-color-warning-text)]" />; }
