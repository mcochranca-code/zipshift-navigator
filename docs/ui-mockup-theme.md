# UI refresh: iPhone mockups and section themes

ZipShift Navigator is an informatics-based intervention strategy for the route between a need and an actionable contact with a community service. This refresh changes how the public client screens look. It does not change what they do, what they store, or what they send.

## Section themes (owner decision, 2026-12-10)

- **ZipShift is blue by default.** Navy titles (`#0b1f4d`) and a royal-blue primary (`#1d4ed8`).
- **GreenBook is green.** On the GreenBook screen (the directory, `client-directory`) the UI uses deep forest green (`#166534` primary, `#123d2b` header). It switches back to blue when you leave.
- The theme is `<html data-theme="blue|green">`, set by `Home` from the current screen with `themeForScreen()` (`client/src/lib/appTheme.ts`). `index.html` starts as blue, so the splash is blue too.
- The values live in `client/src/lib/appTheme.ts` and are published as CSS variables in `client/src/styles/tokens.css` (`--zs-theme-*`, `--zs-tile-*`). The theme also re-points `--zs-color-brand`, `--zs-color-on-brand`, `--zs-color-brand-soft` and the focus ring, so older screens that use the brand tokens follow the section colour.
- Dark mode (`data-zs-theme="dark"`) has its own blue and green values.
- The switch cross-fades colour only (`.zs-theme-fade`). With `prefers-reduced-motion: reduce` or the in-app "Reduce motion" setting, it swaps instantly.

### Contrast

`client/src/lib/appTheme.test.ts` checks every themed pairing for blue/green × light/dark:

- text on its background is at least **4.5:1** (titles, body text, muted text, links, button labels, header text, every home tile's title and description);
- UI parts are at least **3:1** (control borders, radio dots, tile icon circles and glyphs, focus ring);
- `tokens.css` matches `appTheme.ts` exactly, so the two cannot drift.

### Agency brand colour (PR 2 rule)

An agency's custom brand colour is still checked against white. Under 4.5:1 it is rejected: the server refuses it (PR 2), and the client ignores a stored value that fails (`agencyBrandColor()`), so the section theme is used instead. The custom colour still only tints the staff sidebar.

## Home (mockup a4)

- Header with a street-grid map texture, the ZipShift Navigator pin logo, End session, notifications and menu.
- Large rounded tile cards with a tinted background and a circular icon: **Search**, **Map**, **GreenBook**, **AOR Feedback** (the existing ask-for-help / feedback flow), **Saved**.
- A trust banner: "Information you can check. Each listing shows where it came from and when it was last checked." It points at the provenance labels; it does not claim listings are verified.
- Everything that was on Home before (start here, quick guide, check my referral, privacy and research consent, resume card, ZIP search, categories, near you) is still there below the tiles.
- A 5-tab bar: Home, Search (`search-results`), Map (`map`), GreenBook (`client-directory`), Saved (`favorites`). "Get Help" is the AOR Feedback tile; "More" (settings, remember-on-device, language) moved into the menu as "Settings and more".

## Step flows (mockup g, step 8 gallery)

Shared pieces in `client/src/components/flow/FlowChrome.tsx`:

- header with Back, "Step N of M" and a Help button that opens a short help note for the step;
- radio list cards (native radios) with the distance when we know it;
- a selected-detail card ("You selected") with phone, address, distance, hours, services, and the provenance and "May be out of date" labels;
- search with category chips;
- empty, unavailable and not-offered state screens;
- Back and Continue fixed at the bottom;
- success screens with a next-steps checklist.

Used by the ask-for-help flow (`gethelp`, steps 1–3) and the referral destination chooser (`referral-destination`, step 2 of 3).

## Kept as before

- English and Spanish for every new string (`client/src/lib/flowCopy.ts`, `DIRECTORY_COPY` in `ClientDirectory.tsx`). `ReferralDestinationFlow`, `ClientDirectory` and `FlowChrome` are now fully translated and checked by `spanishCoverage.test.ts`.
- Domestic-violence and other sensitive listings never appear in the referral chooser or GreenBook; a safety search shows the hotline-only card.
- Session-only storage: "Save for later" writes to session storage only.
- Focus order (header, content, footer), 44px targets, labelled controls, and axe checks (`Home.mockupUi.test.tsx`).
- PWA and offline behaviour, the offline banner, and the service worker are unchanged. The manifest and `theme-color` are now the blue header colour.
- On phones, the staff field-tools dock sits above the tab bar, and is hidden on the step-flow screens so each flow has one bottom bar.

## Screenshots (390×844)

- `docs/media/ui-mockup-home-390x844.png`
- `docs/media/ui-mockup-referral-step-390x844.png` (pick a place, step 2 of 3)
- `docs/media/ui-mockup-referral-selected-390x844.png` (selected-detail card)
- `docs/media/ui-mockup-referral-saved-390x844.png` (success with next steps)
- `docs/media/ui-mockup-greenbook-390x844.png` (GreenBook in green; the API was offline for the capture, so the list shows its error state)
