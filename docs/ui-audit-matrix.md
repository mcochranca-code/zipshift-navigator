# UI audit matrix

Status after `hark/ui-cohesion`, December 2026. ✅ done · ◐ partly done · — not applicable · ✗ not yet.

"Axe covered" means a vitest-axe test renders the screen (`Home.routes.a11y.test.tsx` covers every route and every staff section). "Motion" means the screen uses the kit transitions and respects `prefers-reduced-motion` (`a11y-motion.css`).

| Screen / section | Kit + tokens | StaffForm pattern | Motion | Axe covered | Spanish |
|---|---|---|---|---|---|
| Public home | ✅ | — | ✅ | ✅ | ✅ |
| Find help / search | ✅ | — | ✅ | ✅ | ✅ |
| County resource directory | ✅ | — | ✅ | ✅ | ✅ |
| GreenBook | ✅ | — | ✅ | ✅ | ✅ |
| Ask for help (AOR) | ✅ | — | ✅ | ✅ | ✅ |
| Notifications | ✅ | — | ✅ | ✅ | ✅ |
| Sign-in and role portal | ✅ | — | ✅ | ✅ | ◐ |
| Staff home (stage grid) | ✅ | — | ✅ | ✅ | ◐ |
| Staff intake | ✅ | ✅ | ✅ | ✅ | ◐ |
| Care coordination | ✅ | ✅ | ✅ | ✅ | ◐ |
| Handoffs (in and out) | ✅ | ✗ | ✅ | ✅ | ◐ |
| Outcomes and CA-510 | ✅ | ✗ | ✅ | ✅ | ◐ |
| Reports and exports | ✅ | — | ✅ | ✅ | ✗ |
| Research studies | ◐ | ✗ | ◐ | ✅ | ✗ |
| Admin control center | ◐ | ✗ | ◐ | ✅ | ✗ |

## Follow-ups: staff forms not yet on StaffForm

- Invites
- Admin control center
- Research
- YellowBook
- Outcome recorder
- Handoff transitions (accept, decline, close)
