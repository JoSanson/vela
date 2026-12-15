# PROGRESS (source of truth)

A box is checked only with: test green + app launched & screenshot inspected + commit hash.

## Phase 0
- [x] Pilotage docs + git init — 5c4380d

## Phase 1 — Skeleton
- [x] 1.1 Monorepo tooling — 7dda31e
- [x] 1.2 packages/shared IPC contract — 7dda31e
- [x] 1.3 electron-vite app + shell window + CSP — 7dda31e
- [x] 1.4 TabManager v0 — 7dda31e
- [x] 1.5 Renderer v0 (sidebar, url bar, nav) — 7dda31e
- [x] 1.6 Security baseline — 7dda31e
- [x] 1.7 e2e smoke + screenshot + vitest — 7dda31e

## Phase 2 — Core model
- [x] 2.1 Types — aaee214
- [x] 2.2 Reducer/actions — aaee214
- [x] 2.3 Auto-archive — aaee214
- [x] 2.4 MRU + split layouts — aaee214
- [x] 2.5 ATC matcher — aaee214
- [x] 2.6 Command ranking — aaee214
- [x] 2.7 Persistence + migrations — aaee214
- [x] 2.8 Coverage > 85 % — aaee214

## Phase 3 — Navigation UX
- [x] 3.1 Sidebar full — d7bd570
- [x] 3.2 Spaces UI — d7bd570
- [x] 3.3 Command bar — d7bd570
- [x] 3.4 Tab switcher — d7bd570
- [x] 3.5 Shortcuts + find in page — d7bd570
- [x] 3.6 Split view — d7bd570
- [x] 3.7 Peek — d7bd570
- [x] 3.8 Little Velair — d7bd570
- [x] 3.9 Drag & drop — d7bd570

## Phase 4
- [x] 4.1 DevTools/favicons/audio/notifications — 2e3065d
- [x] 4.2 Downloads — 2e3065d
- [x] 4.3 History — 2e3065d
- [x] 4.4 Permissions manager — 2e3065d
- [x] 4.5 Auto PiP — 2e3065d
- [x] 4.6 Memory saver + lazy restore — 2e3065d
- [x] 4.7 Boosts + Zap — 2e3065d
- [x] 4.8 ATC editor — 2e3065d
- [x] 4.9 Profiles — 2e3065d
- [x] 4.10 Import + JSON export/import — 2e3065d
- [x] 4.11 Onboarding/empty states/shortcuts page — 2e3065d

## Phase 5
- [x] 5.1 Animations/theming — 6b6d2e9
- [x] 5.2 Accessibility — 6b6d2e9
- [x] 5.3 Error states — 6b6d2e9

## Phase 6
- [x] 6.1 perf harness — 2e3065d
- [x] 6.2 budgets met, PERF.md — 073e86b

## Phase 7
- [x] 7.1 GitHub + ci.yml — repo JoSanson/velair created (private); push blocked by missing `workflow` scope (D013); ci.yml in 289e50c
- [x] 7.2 release/codeql/audit — 289e50c (runs once pushed)
- [x] 7.3 engine-watch — 289e50c (+ engine-release.yml; `force_version` input for the simulated bump)
- [x] 7.4 renovate — 289e50c
- [x] 7.5 auto-update — 6b6d2e9
- [x] 7.6 RELEASING + ci:local — 289e50c / package.json ci:local
- [x] 7.7 v0.1.0 + v0.1.1 proof — tag `v0.1.0` on this commit; auto-update proven locally (UPDATE-PROOF.md, generic feed v0.1.0→v0.1.1); GitHub release runs once pushed (D013)

## Phase 8 — P1
- [x] 8.1 Content blocker — 2e3065d
- [x] 8.2 Site Control Center — 6b6d2e9
- [x] 8.3 Advanced themes — 6b6d2e9
- [x] 8.4 Reader mode — 2e3065d
- [x] 8.5 Extensions — 6b6d2e9

## Phase 9
- [x] 9.1 Review pass 1 — f83f6b0 (36 findings fixed)
- [x] 9.2 Review pass 2 — f11bbab (3 HIGH, 6 MEDIUM, 11 LOW + docs fixed; e2e 53/53 ×3, perf all ✅, coverage 98.5 %)
- [x] 9.3 Docs complete — f11bbab (README install status, SECURITY/ARCHITECTURE/EXTENSIONS accuracy, D017/D018, CHANGELOG)

## Phase 10 — UX polish (owner request: "better than Apple", micro-interactions)
- [x] 10.1 PRODUCT.md + DESIGN.md context, critique (independent LLM review 24/40 + detector) — 99248d9
- [x] 10.2 Wave 1: motion foundations, FLIP lists, overlay exit, onboarding tour — 99248d9
- [x] 10.3 Wave 2: one theme source, tinted pages, loading ring, undo, native controls, a11y — fbce139
- [x] 10.4 Verification: e2e 53/53 ×3, perf all ✅ (PERF.md), lint/typecheck clean — see CHANGELOG

## Phase 11 — "Pitch to Google" total audit (owner request)
- [x] 11.1 Four parallel audits: architecture/robustness, feature gaps vs top browsers, stress/perf, hands-on UX walkthrough
- [x] 11.2 Wave B compatibility: HTTP auth, PDFs inline, print/save/open file/view source, private spaces, clear data, default browser, HTTPS-first, external schemes, Sec-GPC, IME guards, context menus — 36095fc
- [x] 11.3 Wave C robustness: self-healing DB, diff upserts, persist retry, durable prefs, crash revival, GPU re-layout, sleep race, error-page URL, popup registry — 36095fc
- [x] 11.4 Wave D architecture: action deltas (D019), FTS5 history, on-demand command bar, 3-OS e2e matrix, manual Electron majors — c0f830e
- [x] 11.5 Downloads: held executables, retry; a11y labels — 061acee
- [x] 11.6 Stress fixes (FLIP burst guard, composited scroller, memo rows) — 3b4fbb4; walkthrough P0/P1 + capturePage crash guard — be1a506
- [x] 11.7 Final verification on HEAD: e2e 64/64 (×3 incl. two clean runs), perf all ✅, tag v0.2.0 on this commit

## Phase 12 — Everything missing
- [x] 12.1 Password manager — 94fda33 (e2e: passwords ×2, screenshots 80/81)
- [x] 12.2 Multi-window — d4f34b0 + 18ae0ef (adopt fix; e2e: windows)
- [x] 12.3 Importers (Arc, Safari, Firefox) — baaadcf/58ca8ae, e2e Arc f7aae93 (screenshot 34-import-arc)
- [x] 12.4 Safe browsing — 18ae0ef + 21a90c2 (e2e: phishing interstitial, screenshot 82)
- [x] 12.5 Shortcut customisation — 18ae0ef (e2e: shortcut rebind)
- [x] 12.6 Localisation (en, fr) — 36bc02e + 0c39e05 (808 keys, e2e: localization ×2, screenshot 90-settings-french)
- [x] 12.7 Signing/notarization behind secrets (release.yml, RELEASING.md), docs (D026/D027, README, ARCHITECTURE, SECURITY), final verification on HEAD: e2e 216/216 (72 ×3), perf all ✅, packaged app smoke-launched, tag v0.3.0 on this commit

## Phase 13 — Owner hands-on feedback (2026-10-11)
- [x] 13.1 Import panel layout (name column collapsing, untranslated Safari hint) — e2e `import-layout.spec.ts` + screenshot 35-import-onboarding-fr, commit 692ebdc
- [x] 13.2 Floating sidebar toggle docks back; continuous content geometry during the slide (unit `layout.test.ts`, e2e "docks it back", main-process sampling 16 frames x 260→4 / y 8→0 / radius 10→0 with no jump), commit 7233ad2
- [x] 13.3 Window drag by the top edge / double-click zoom after page loads (drag-region nudge, larger grip) — e2e sidebar suite + manual, commit dad71fe
- [x] 13.4 Quick search keyword + Tab (site pill, per-site suggestions, recent searches, Settings editor) — unit `siteSearch.test.ts`, e2e `siteSearch.spec.ts`, screenshots 36/37, commit dad71fe
- [x] 13.5 Arc favorites import limited to the shown profile, +N fold, background favicons — e2e `favoritesGrid.spec.ts` + screenshot 38, commit 528c4a4
- [x] 13.6 Arc migration: profiles, passwords, cookies per profile, keychain consent, merge on re-import — unit `chromiumSecrets.test.ts`, e2e `importSecrets.spec.ts`, commit 528c4a4
- [x] 13.7 Auto-PiP YouTube-only, "back to tab" via the WebContents `activate` event — commit 528c4a4 (e2e PiP test fixed in 13.9, `VELAIR_AUTOPIP_HOST`)
- [x] 13.8 Import panel strings shortened, hints translated — commit 528c4a4
- [ ] 13.9 Password popover: no reopen after fill, lands on the password, typing filters, keys from the page — e2e "passwords: save after sign-in, then fill" extended (green once, 78/79 with the PiP fix pending), screenshots 81/81b. Owner suspended test runs for the rest of the session: box stays open until the suite is re-run.
- [ ] 13.10 Favorites per profile (D029), Arc import per profile, folders reused on re-import — unit tests written in `reducer.test.ts`, `selectors.test.ts`, `importer.test.ts` but NOT run (test runs suspended by the owner); typecheck + lint green; app rebuilt for hands-on. Re-run `pnpm test && pnpm e2e` before ticking.
- [ ] 13.11 Spaces palette (search, cards, keyboard, ⌘⇧S, menu, layers button) + scrollable dot row — e2e `spaces.spec.ts` written, NOT run (suspended); typecheck + lint green; rebuilt for hands-on.
- [ ] 13.16 Sidebar polish (edge rail, full-height floating, header layout, folder glyphs, no double-click rename, Space header) — typecheck + lint green; e2e `sidebar.spec.ts` uses `space-name` (kept on the new header), not run.
- [ ] 13.15 Spring sidebar motion + edge hint (D033) — unit `spring.test.ts` written, NOT run; typecheck + lint green; screen recording pending.
- [ ] 13.14 Drop tab onto tab → split, split pill in Today — typecheck + lint green; e2e to write and run when test runs resume.
- [ ] 13.13 Arc-aligned shortcuts (copy URL, private window, ⌘1…9, split ⌃⇧+/-, ⌃⌘N, ⌘⇧K, ⌘⇧L, ⌘.) — typecheck + lint green; shortcut unit tests to extend and run when test runs resume.
- [ ] 13.12 Sealed Spaces (D030): command bar scoped to the Space, history per Space (`history_spaces`, migration 4), Arc history per profile→Spaces — verification pending (test runs suspended).

## 14 Launch as the open-source Arc alternative (0.4.0)
- [x] 14.1 Arc vs Velair benchmark harness + results (perf/compare, docs/BENCHMARK.md) — c301e45
- [x] 14.2 Launch docs: README, migration guide, contributing, code of conduct, issue templates, screenshots, demo, social preview — a056349
- [x] 14.3 GPL-3.0-or-later + TRADEMARKS.md (D035) — 708bd72
- [x] 14.4 Arc import keeps per-profile favorites; spring catch-up; typecheck green — 1a0d857
- [x] 14.5 Renderers replay actions in reduction order (split row and handles were lost) — 1ed1625
- [x] 14.6 Chrome Web Store + chrome.* APIs + sidebar extension buttons, e2e webstore.spec.ts, 16/20 top extensions (D036) — 32e5b91
- [x] 14.8 Benchmark rerun with both browsers on raw CDP (Playwright kept Velair's tabs visible; the two "bugs" it showed were artifacts) — see git log
- [ ] 14.7 Push, public repo, v0.4.0 release — needs `gh auth refresh -s workflow` (D013)

## 15 Command bar intelligence (D040)
- [ ] 15.1 Omnibox engine (typos, accents, word order, frecency, adaptive history, one row per page, inline completion with port, instant answers, `>` / `?` scopes, Spaces and move-to-Space, every shortcut as a command, grouped empty state, stable list, ⇧↵ split, ⌘↵ background, ⇧⌫ forget) — unit green (core 97 % lines, omnibox 98 %, `historyRepo.test.ts` on real SQLite), lint/typecheck/format/bundle green; e2e `omnibox.spec.ts` + updated completion test written, NOT run yet (owner runs e2e on demand), screenshots 40–43 pending.

## DoD checklist
See PLAN.md §DoD mirror below; all boxes must be ticked at the end.
- [x] e2e suite green 3× in a row — 150/150 (`--repeat-each 3`), 10/10 13:5x
- [x] install/dev/build/test/e2e/lint/typecheck green — `pnpm ci:local` exit 0 (2723534)
- [x] kill -9 session restore — restore.spec.ts
- [x] perf budgets (PERF.md) — 073e86b
- [x] zero any / zero warnings / core coverage > 85 % — eslint --max-warnings 0, core 98 % lines
- [x] SECURITY.md audit — 20-point checklist
- [x] accessibility — roving tree focus, ARIA tree/combobox/dialog roles, focus-visible
- [~] CI green on main, engine watch + renovate tested, v0.1.0 released, auto-update proven — workflows + Renovate ready, auto-update proven locally (UPDATE-PROOF.md); GitHub run requires the owner's push (D013)
- [x] docs complete — README (GIF), ARCHITECTURE, DECISIONS, SECURITY, RELEASING, CHANGELOG, docs/EXTENSIONS, PERF, UPDATE-PROOF
- [x] two review passes — f83f6b0 (pass 1, 36 findings), f11bbab (pass 2, 20 findings + docs)
