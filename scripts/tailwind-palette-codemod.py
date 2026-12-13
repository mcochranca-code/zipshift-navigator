"""One-off codemod: Tailwind palette classes (slate-500, rose-50…) → design tokens.

Run from the repo root. Rewrites client/src/components/**/*.tsx and client/src/pages/*.tsx
(not components/ui, the vendored primitives). The guard in
client/src/lib/rawColorGuard.test.ts keeps them from coming back.
"""
import re, pathlib
NEUTRAL = "slate|gray|zinc|neutral|stone"
mix = lambda v, p=35: f"[color-mix(in_srgb,var({v})_{p}%,transparent)]"
FAM = {
  "danger": ("rose|red|pink", "--zs-color-danger-text", "--zs-color-danger-soft", "--zs-color-danger"),
  "warning": ("amber|yellow|orange", "--zs-color-warning-text", "--zs-color-warning-soft", "--zs-color-warning-text"),
  "primary": ("blue|indigo|sky|teal|cyan|violet|purple", "--zs-theme-primary-strong", "--zs-theme-primary-soft", "--zs-theme-primary"),
  "success": ("green|emerald|lime", "--zs-color-success-text", "--zs-color-success-soft", "--zs-color-success-text"),
}
PAT = re.compile(r"(?<![\w-])(bg|text|border|divide|fill|stroke|ring|from|to|via|accent|outline|placeholder)-(" + NEUTRAL + "|" + "|".join(f[0] for f in FAM.values()) + r")-(\d{2,3})(?:/(\d+))?(?![\w-])")

def neutral(kind, n):
    if kind == "text" or kind == "placeholder" or kind == "fill" or kind == "stroke":
        if n <= 300: return "[var(--zs-theme-on-hero-muted)]"
        if n <= 600: return "[var(--zs-theme-muted)]"
        return "[var(--zs-theme-text)]"
    if kind in ("border", "divide", "ring", "outline"):
        return "[var(--zs-color-border)]" if n <= 200 else "[var(--zs-color-border-strong)]"
    if kind == "bg":
        if n >= 800: return "[var(--zs-color-overlay)]"
        if n <= 100: return "[var(--zs-theme-surface-muted)]"
        return "[var(--zs-color-surface-sunken)]"
    return "[var(--zs-theme-muted)]"

def color(fam, kind, n):
    _, text, soft, strong = FAM[fam]
    if kind in ("text", "fill", "stroke", "placeholder"): return f"[var({text})]"
    if kind in ("border", "divide", "ring", "outline"): return mix(strong, 35 if n < 400 else 80)
    if kind == "bg":
        if n <= 300: return f"[var({soft})]"
        return f"[var({'--zs-theme-primary' if fam == 'primary' else ('--zs-color-success-strong' if fam == 'success' else text)})]"
    return f"[var({strong})]"

def sub(m):
    kind, family, n = m.group(1), m.group(2), int(m.group(3))
    if re.fullmatch(NEUTRAL, family): v = neutral(kind, n)
    else: v = color(next(k for k, f in FAM.items() if re.fullmatch(f[0], family)), kind, n)
    return f"{kind}-{v}"

total = 0
files = [p for p in pathlib.Path("client/src/components").rglob("*.tsx") if "/ui/" not in str(p) and not p.name.endswith(".test.tsx")] + list(pathlib.Path("client/src/pages").glob("*.tsx"))
for p in files:
    if p.name.endswith(".test.tsx"): continue
    s = p.read_text(); new, k = PAT.subn(sub, s)
    new = re.sub(r"(?<![\w:/-])bg-white(?![\w/-])", "bg-[var(--zs-theme-surface)]", new)
    new = re.sub(r"(?<=:)bg-white(?![\w/-])", "bg-[var(--zs-theme-surface)]", new)
    if new != s: p.write_text(new); total += k
print("replaced", total)
