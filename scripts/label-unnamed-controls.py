"""Add aria-label to <select>/<textarea>/<input> that have no label, id or aria-label.
Name comes from the bound value (studyForm.startDate → "Start date"). Usage: python3 scripts/label-unnamed-controls.py FILE..."""
import re, sys
PAT = re.compile(r"<(select|textarea|input)\b((?:(?!/?>)[^>])*?)value=\{([A-Za-z_.\[\]0-9]+)\}")
def human(expr):
    last = re.split(r"[.\[\]]", expr.strip("]"))[-1] or expr
    words = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", last).replace("_", " ").strip().lower()
    return words[:1].upper() + words[1:]
for path in sys.argv[1:]:
    s = open(path).read(); n = 0
    def sub(m):
        global n
        tag, before, expr = m.group(1), m.group(2), m.group(3)
        # look ahead to the end of this tag for an existing name
        rest = s[m.end(): s.find(">", m.end()) + 1]
        whole = before + rest
        if re.search(r"aria-label|aria-labelledby|\bid=", whole) or re.search(r'type="(checkbox|radio|file|hidden)"', whole): return m.group(0)
        n += 1
        return f'<{tag} aria-label="{human(expr)}"{before}value={{{expr}}}'
    s2 = PAT.sub(sub, s)
    open(path, "w").write(s2); print(path, n)
