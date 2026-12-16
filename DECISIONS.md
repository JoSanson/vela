# Decisions

Format: context → options → choice → why. Newest at the bottom.

## D001 — Name
Context: need a short original name, MIT, no Arc trademark.
Options: Velair, Kite, Fjord, Halo.
Choice: **Velair** (originally named after the Sails constellation). Internal scheme `velair://`, app id `app.vela.browser`.
Why: short, pronounceable, no major browser uses it, evokes navigation.

## D002 — Shell window type
Context: tabs must be `WebContentsView`s managed by main. The shell UI needs its own web contents.
Options: (a) `BaseWindow` + one `WebContentsView` for the shell + one per tab; (b) `BrowserWindow`
(whose own `webContents` renders the shell) + tab `WebContentsView`s added to `win.contentView`.
Choice: **(b)**.
Why: `BrowserWindow` extends `BaseWindow` and exposes `contentView`; Playwright `_electron`
`firstWindow()` resolves the shell page directly; native title-bar/traffic-light options are richer.
Tab views are layered above the shell view and positioned to the content area.

## D003 — Package manager layout (revised)
Context: pnpm + electron-builder + native module (`better-sqlite3`).
Options: default isolated `node_modules` vs `node-linker=hoisted`.
Choice: **default isolated layout** (initially hoisted, reverted in 7.7).
Why: electron-builder 26 collects production dependencies through `pnpm list --prod --json`, whose
paths point into `node_modules/.pnpm`; with `node-linker=hoisted` that store does not exist, the
collector logs "cannot find path for dependency better-sqlite3@undefined" and ships an app.asar
without `better-sqlite3`/`electron-updater` (the packaged app cannot start). The isolated layout
packages correctly (verified by listing app.asar) and `@electron/rebuild` still rebuilds the
native module from `postinstall`.

## D004 — TypeScript version
Context: `npm view typescript version` returns 7.x (Go-based compiler). ESLint/typescript-eslint and
electron-vite/esbuild ecosystems target 5.x.
Choice: **TypeScript 5.9.x** pinned.
Why: avoids ecosystem breakage; strictness flags identical.

## D005 — Renderer state model
Context: tabs/spaces live in main (they own `WebContents`). Renderer must render them at 60 fps.
Options: renderer owns the model and asks main to mirror; main owns, renderer mirrors.
Choice: **main owns the model** (`packages/core` reducer run in main); renderer receives full
snapshot on connect then incremental patches, stored in a Zustand store.
Why: single source of truth, survives renderer reload, lets `kill -9` restore from SQLite written
by main on every mutation (debounced 150 ms + flush on quit).

## D006 — Internal pages
Context: history, downloads, settings, shortcuts, archive, onboarding, error interstitials.
Choice: `velair://` privileged scheme registered via `protocol.registerSchemesAsPrivileged` and served
with `protocol.handle` from the renderer bundle (multi-page vite build). Each internal page is a
normal tab (`WebContentsView`) with `sandbox: true` and the internal preload.
Why: same security posture as web tabs, no special-casing in TabManager, testable in e2e.

## D007 — Memory saver implementation
Context: sleeping tabs must free ~all memory.
Choice: destroy the `WebContents` (`view.webContents.close()` + remove child view). Keep
`{url,title,favicon,scrollY,navigationHistory}` in core state; recreate on activate; restore scroll via
`executeJavaScript` after `did-finish-load`. Never sleep tabs that are audible, pinned-always-active,
or currently in a visible split pane.
Why: `webContents.setBackgroundThrottling` alone keeps the renderer process alive; destroying is the
only way to reach ≈0 MB.

## D008 — Background tab load reduction
Choice: non-active visible-less views get `setBackgroundThrottling(true)` (default), are removed from
the window's view tree (`removeChildView`) rather than hidden, so Chromium treats them as occluded
and throttles timers/rAF; media-playing tabs keep playing (audio continues when occluded).
Why: `setVisible(false)` on a child view keeps compositor resources; detaching from the tree releases them.

## D009 — e2e runner on macOS
Context: spec asks for `xvfb-run` when no display. Dev machine is macOS with a display.
Choice: `pnpm e2e` runs headed on macOS; CI linux job wraps with `xvfb-run -a`. Script detects
`process.platform === 'linux' && !process.env.DISPLAY`.

## D010 — Overlay view for everything that must float above web content
Context: tab views are native `WebContentsView`s stacked above the shell page, so the shell cannot
draw on top of pages. Options: shrink the active view; a transparent window; a dedicated view.
Choice: one always-loaded transparent `WebContentsView` ("overlay") attached only while an overlay
(command bar, switcher, space editor, peek chrome, permission prompt, floating sidebar) is open.
Peek content is a second view added above the overlay so clicks reach the page.
Why: instant (< 16 ms, the page is pre-rendered), no window juggling, one React app.

## D011 — Single main window in v1
Context: a `WebContentsView` can only live in one window; `activeSpaceId` is global state.
Choice: one main window; Cmd+N opens a Little window instead. Multi-window is deferred.

## D012 — Peek trigger heuristic
Choice: only cross-registrable-domain navigations that start < 600 ms after a mouse click in a
pinned/favorite tab open Peek, and never for URLs that look like auth flows (oauth/login/sso…).
Why: avoids breaking SSO redirects while matching Arc's behaviour for ordinary links.

## D013 — GitHub push needs the `workflow` scope
Context: `gh repo create --push` was rejected ("refusing to allow an OAuth App to create or update
workflow … without `workflow` scope"). Re-authentication is interactive.
Choice: repo created (private, empty); everything is ready locally; the owner runs once:
`gh auth refresh -h github.com -s workflow && git -C ~/dev/velair push -u origin main --tags`.
Auto-update is proven locally with a generic feed server instead of GitHub Releases.

## D014 — Reserved vs unreserved shortcuts
Context: menu accelerators always win, so ⌘S/⌘D/Ctrl+1…9 never reached pages (Docs, Figma…).
Choice: `ShortcutDef.reserved`. Reserved shortcuts stay menu accelerators. Unreserved ones have no
accelerator; the tab preload listens for them on `window` and forwards the id to main *after*
dispatch, only if the page did not `preventDefault()`. The shell handles them itself when focused.
Why: matches Chrome's behaviour; keeps the sandboxed preload exposing nothing to pages (it only
sends a fixed id that main validates against the unreserved set).

## D015 — window.open popups are child windows
Context: returning `{action:'deny'}` + opening a tab makes `window.open()` return `null`, which
breaks OAuth/payment popups relying on `window.opener`/`postMessage`. A `createWindow` returning a
`WebContentsView` left the renderer waiting forever in Electron 44.
Choice: `disposition === 'new-window'` → `action: 'allow'` with hardened
`overrideBrowserWindowOptions`; the child window gets the tab guards in `did-create-window`.
Plain links (`target=_blank`, middle-click) still open as tabs.

## D016 — Broadcast state without the archive
Context: every navigation tick (title/favicon/loading) re-sent the whole state, including up to
5000 archive entries, to three renderers.
Choice: `state/changed` carries `archive: []`; the archive page and the command bar fetch
`archive/search` on demand. Native layout/re-stacking happens only when the visible panes change.

## D017 — Favicon URLs carry a per-launch token

A `Referer` check alone does not protect `velair://favicon/<host>` (review pass 2): a hostile page
can load it with `referrerpolicy="no-referrer"` and learn, through `onload`/`onerror`, which hosts
the user visited. The served path is now `velair://favicon/<token>/<host>` with a random 128-bit
token per launch. Persisted URLs (tab state, history) stay tokenless; the renderer inserts the
current token (from `snapshot/get`) when it renders an `<img>`. Icons that cannot be cached are
not shown rather than loaded from the remote URL, so the shell genuinely never contacts websites.

## D018 — Peek promotion hands the view over before the dispatch

"Open as tab" from Peek used to dispatch `tab/open` and then adopt the peek view; `reconcile` ran
in between and created a second renderer for the same URL (leaked, never attached). The view is now
registered in `TabManager` first (`openWithView`), then the tab is opened: reconcile finds the
existing view and attaches it. Same ordering rule for "unloading" a pinned tab: the active tab
changes before `tab/reset`, so no throw-away renderer is spawned.

## D019 — Renderers replay actions, main broadcasts deltas

Every state tick used to ship the whole `CoreState` to the shell, the overlay and each internal
page (95 KB at 200 tabs, ~1 MB at 2000, several times per navigation). Main now coalesces the
actions of one tick into a single `state/changed` delta `{fromRev, rev, actions}`; renderers run
them through the same pure reducer (`packages/core/src/delta.ts`) and keep the archive empty
(D016). Actions whose result depends on the archive (`archive/*`, `state/replace`) are sent as a
snapshot. A revision gap triggers a `snapshot/get` resync, so a renderer that loads late or drops
a message heals itself.

## D020 — Private browsing is a Space with an ephemeral profile

Rather than a separate window kind (D011 keeps one main window), a private space uses a profile
whose partition has no `persist:` prefix: Chromium keeps cookies and storage in memory, main
records no history and caches no favicons for it, the reducer never archives its tabs, the state
repository never writes them, and `dropEphemeralTabs` removes them at the next start. The space
itself (name, theme) survives so the user keeps their "Private" entry point.

## D021 — HTTPS-first with silent fallback

Typed hosts already defaulted to https. Now every plain `http://` main-frame navigation to a
non-local host is upgraded; if the https attempt fails (connection or certificate error) the
original http URL loads and the host is remembered for the session. Local hosts (localhost,
RFC 1918 ranges, `*.local`) are never upgraded. Chrome calls this HTTPS-Upgrades.

## D022 — External-app links ask once per scheme

`zoommtg:`, `slack:`, `vscode:`… were silently dropped by the window-open and navigation guards.
They now go through `ExternalLinkManager`: an overlay prompt ("Open in app?") with a remembered
per-scheme answer in prefs. `javascript:`, `file:` and `velair:` stay blocked unconditionally.

## D023 — The state database heals itself

`openDatabase` runs `quick_check`, refuses a schema newer than the binary (so a downgrade never
destroys data), takes a `VACUUM INTO` backup before any migration and daily, and on corruption
quarantines the file and restores the newest backup (or starts fresh) with a toast. Rows that fail
to parse are skipped individually. Saves are diff-based upserts and retried with backoff instead of
being dropped when the disk is full.

## D024 — Windows show Spaces; a Space lives in one window at a time

> Superseded by D037 (a Space may be shown in several windows through per-window instances).

Multi-window replaces D011. Every main window displays exactly one Space; opening a Space that
another window already shows swaps the two windows' Spaces, so a tab's native view only ever has
one parent. `WindowManager.main` is "the window to act on" (focused, else most recently focused):
menus, ⌘T and prompts target it. The overlay (command bar, switcher, prompts) and Peek are single
views re-parented to the acting window, like a system sheet. Each renderer sees `activeSpaceId`
as the Space of its own window (`window/space`), while main's global `activeSpaceId` follows
focus. ⌘N opens a window on the first Space no window displays, creating one if needed.


## D025 — Browser import: Arc keeps its structure, Safari goes through XML plists

Arc's `StorableSidebar.json` is mapped 1:1 instead of being flattened into bookmarks: each Arc
space becomes a Velair Space (name, emoji, theme derived from `primaryColorPalette.midTone` with the
"to" stop pulled 55% towards `tintedLight`, else a preset), the pinned container becomes pinned
tabs and nested folders in order, the unpinned container becomes today tabs, every top-apps
container feeds the global favorites. Split views are flattened into their parent. URLs are
deduplicated per space and across favorites. Imported today tabs keep Arc's `createdAt` but get
`lastActiveAt = now` so auto-archive does not sweep them before the user has seen them. Arc has
no bookmarks of its own, so its row offers "Recreate Spaces, pinned tabs and favorites" and
history (the Chromium `User Data/Default/History`). Arc profiles are not mapped to Velair profiles.

Safari's `Bookmarks.plist` is converted with `plutil -convert xml1` and read by a small XML plist
parser rather than `-convert json`: plutil refuses to emit JSON for plists containing `<date>` or
`<data>`, and the Reading List carries both. `~/Library/Safari` is TCC-protected: `stat` succeeds
but `open` fails with EPERM, so detection opens the files and reports "Grant Velair Full Disk
Access…" instead of listing Safari as available. Firefox uses the most recently modified
`places.sqlite` across profiles; `profiles.ini` is not consulted. Every sqlite read goes through a
temp copy including `-wal`/`-shm`/`-journal` siblings.

## D026 — Safe browsing from local lists, not a remote lookup API

Known phishing and malware URLs are checked against lists kept on disk (URLhaus hosts and the
OpenPhish feed, bundled at build time by `scripts/fetch-safebrowsing.mjs` and refreshed daily
into `userData/safebrowsing.json`). Google Safe Browsing's Update API would be more complete but
needs an API key, quota and a privacy story for hash prefixes; the local lists cost nothing, never
send a URL anywhere and are good enough to stop the bulk of what people actually click. The check
runs in the content blocker's always-on `onBeforeRequest` for main frames: the request is
cancelled, and the tab's `did-fail-load` turns that failure into the interstitial (racing
`loadURL` against Chromium's own error page proved order-dependent). "Visit anyway" allows the
host until restart only.

## D027 — Localisation with a 90-line ICU subset and typed dictionaries

Strings live in `packages/shared/src/i18n/{en,fr}/<area>.ts` as flat objects; the French file
`satisfies Record<keyof typeof en, string>` so a missing translation is a type error, and the unit
test refuses empty strings. The runtime supports `{name}` and `{n, plural, …}` only, resolved with
`Intl.PluralRules`; i18next/FormatJS would add ~100 kB to each renderer for features a browser
shell does not need. The locale is `prefs.language` ('system' | 'en' | 'fr') resolved against
`app.getLocale()` (pinned by `VELAIR_LOCALE` in tests); main rebuilds the application menu on change
and every renderer re-renders through `useT()`. English messages are byte-identical to the
previous hard-coded strings so the e2e suite doubles as a regression test for the extraction.

## D028 — Arc migration reads the browser's own encrypted stores, with the user's keychain consent

Arc, Chrome, Brave and Edge keep passwords (`Login Data`) and cookies (`Cookies`) in SQLite,
encrypted with AES-128-CBC under a key derived from a random password stored in the OS keychain
("Arc Safe Storage"). Velair decrypts them locally: on macOS the `security` CLI asks the user once
to allow Velair to read that keychain item; on Linux the basic backend's fixed password is used;
Windows (DPAPI) is not supported yet. Cookies land in the Velair profile that matches the Chromium
profile directory (names from `Local State`), so sessions never mix; passwords go through the
same `safeStorage` store as the password manager. Nothing leaves the machine, and importing again
reuses spaces and profiles instead of duplicating them (folders of the same name are refilled,
not twinned). The grid folds beyond twelve with a "+N" tile.

## D029 — Favorites belong to a profile, not to a Space nor to the whole browser

Arc attaches favorites (top apps) to a profile: every Space that uses the profile shows the same
row, and two Spaces on different profiles show different ones. Velair had a single global grid, so
an owner with one Arc profile per Space saw one merged, wrong grid everywhere. A favorite now
carries `profileId` (null = the default profile), `favoriteTabs(state, spaceId)` returns the ones
of that Space's profile, a tab favorited from a Space takes the Space's profile, and the favorite
browses with that profile's session (cookies, logins) exactly like the Space's own tabs. Arc import
writes each top-apps container into the Velair profile its Arc profile maps to, and adopts the
profile-less favorites of an earlier import rather than duplicating them. Changing a Space's
profile does not move favorites along, as in Arc. Spaces stay 100 % independent: one profile per
Space gives separate cookies, passwords, history partitions and favorites.

## D030 — Spaces are sealed: tabs, archive and history never cross over

The owner's model is one Space = one world. Beyond cookies and logins (the profile, D029), the
command bar used to list every open tab, archived tab and history entry of the browser, and the
history was a single list. Now: the command bar indexes only the current Space's tabs (plus the
favorites of its profile), its archive and its history; a page's history row stays unique (full-text
index, favicon) but each Space keeps its own presence and visit counts in `history_spaces`, written
by the tab, Peek and Little Velair that visited it (a favorite files under the Space it is open in).
Arc import writes each Arc profile's history into every Space mapped to that profile. The history
page (velair://history) still shows everything, for search and deletion. Visits recorded before this
change carry no Space and therefore only appear on the history page.

## D031 — One Spaces palette instead of an endless row of dots

With a dozen Spaces the bottom row overflowed and gave no clue which dot was which. The row now
scrolls (the active Space is always brought into view) and a palette (⌘⇧S, the layers button, the
Spaces menu) shows every Space as a card: colour, emoji, name, profile, tab count, ⌃n shortcut, with
instant search over names and profiles and full keyboard navigation. Space management (rename,
colour, profile, delete) stays in the Space editor, one right-click away from each card.

## D033 — Sidebar motion follows a spring, with Arc's measured parameters

Ghidra on Arc 1.167.0 (study of 2026-10-11, tools under `~/dev/tools`) shows the sidebar's
collection-view transitions driven by a Motion spring with two regimes, response 0.3 s / damping
ratio 0.99 (programmatic) and 0.55 s / 0.94 (gesture), settle epsilon 0.001, and an
`EdgeFeedbackView` of 30 pt sliding from −35 px to +12 px as a spring-driven progress. Velair's
sidebar slide used a 220 ms ease-out-quint; it now integrates a damped spring (`@velair/shared`
`Spring`, SwiftUI parametrisation) with the crisp regime for both directions, clamped to the
travel so no pixel ever shows past the edge, and an `EdgeHint` tab peeks out of the left edge as
the pointer comes within 40 px while the sidebar is hidden. The gesture regime is exported for the
floating sidebar once it moves off CSS keyframes. Animations stay on transform/opacity only.

## D032 — Pages see a Chromium browser, not an Electron shell

Google's sign-in rejected Velair after the e-mail step ("this browser or app may not be secure").
Probing from hidden windows (fresh sessions, fake e-mail) showed what matters: stripping the
`Electron/` and `Velair/` tokens is not enough, the full `Chrome/152.0.7977.130` build number is a
tell (Chrome sends `152.0.0.0` since its user-agent reduction), and above all Electron leaves
`window.chrome` empty while every Chromium browser (Chrome, Edge, Brave, Arc) exposes `chrome.app`,
`chrome.runtime`, `chrome.csi` and `chrome.loadTimes`. The tab preload now installs those stubs in
the main world at document-start on http(s) pages; the client-hint brands stay honest
(`Chromium` only, no "Google Chrome"), and `Sec-CH-UA` is left alone because Chromium refuses
requests whose client-hint headers were rewritten. The probe scripts live outside the repo; the
behaviour is covered by the user-agent unit test and by hand on accounts.google.com.


## D034 — The README names Arc (nominative use)
Context: the launch positions Velair as the open-source Arc alternative; the earlier rule banned the
Arc name everywhere.
Choice: Arc is named in docs, the README, repo topics and the benchmark, only to describe
compatibility and compare, with a "not affiliated with The Browser Company or Atlassian" notice.
No Arc logo, screenshot of Arc's UI or asset anywhere; the app's branding and UI stay Velair-only
(the importer's source list is the one place the UI says "Arc").
Why: comparative, nominative use is what every "X alternative" project does and is what people
search for; the notice and the absence of marks keep it from implying endorsement.

## D035 — GPL-3.0-or-later, with the name and logo reserved
Context: the owner does not want Velair forked into a closed, paid product; Chrome extension APIs
that Electron lacks are best covered by electron-chrome-extensions, which is GPL-3.0 (or a paid
proprietary licence). The repository had never been published and has a single author, so the
licence could change at no cost.
Choice: the whole project moves from MIT to GPL-3.0-or-later. TRADEMARKS.md reserves the "Velair"
name and logo: forks must rebrand. Contributions are accepted under the same licence
(inbound = outbound, stated in CONTRIBUTING.md).
Why: copyleft keeps every distributed fork open source, which removes the business case for a
closed commercial copy while staying OSI open source (the positioning and contributors need that).
The trademark policy, not the licence, is what stops a look-alike "Velair" from riding the brand.

## D036 — Extension buttons live in the sidebar's top row
Context: Web Store extensions need a visible button (popup, badge); Velair has no toolbar.
Choice: electron-chrome-extensions' `<browser-action-list>` sits in the NavBar row, between the
sidebar toggle and back / forward / reload, bound to the active Space's profile partition. Its
element is injected by the shell preload (inlined in the bundle, sandboxed preloads cannot require
node_modules) and its icons come over the `crx:` scheme, allowed in the shell CSP's `img-src` only.
Why: that row is where Arc shows extensions, it is always visible with the sidebar, and it costs no
new chrome.

## D037 — Windows work like Arc's: per-window Today, shared pinned and favorites, tear-off

Supersedes D024. Read from Arc's binary: each window keeps a `windowContentSidebarItemMap` (its own web
contents per sidebar item), unpinned containers come `shared` or tied to a `windowID`, and the sidebar
drag handler has `onDragWillPresentPlaceholderWindow`, `onDragDidUpdateTargetWindow`,
`moveDraggingItemsToTargetWindow` and `acceptDropIntoNewWindow(position:)`.

- A Space shown in a second window is shown through an instance (`Space.parentId`): own Today, active
  tab and split; pinned tabs, folders, name, theme and profile stay the root's (the reducer maps an
  instance's pinned container and folders to the root, `space/update` mirrors to instances).
- A favorite or pinned tab on screen in another window gets its own page in this one: a shadow tab
  (`Tab.shadowOf`), in no container, highlighted as its item, closed with it, never archived.
  `settleSharedTabs` turns any leftover double display into a shadow for the window not in front.
- ⌘N and dragging a tab out of the window open the same Space; a drag over another Velair window
  moves the tab there. A scaled snapshot follows the cursor outside every window meanwhile.
- Closing a window folds its instances: their Today tabs join the top of the root's Today, so
  nothing is lost (Arc archives them instead). Only one window comes back at launch, so
  `foldInstances` runs on load, export and import.
- ⌘-click on a favorite or a pinned tab opens its current page as a new Today tab (⌘⇧ in the
  background), leaving the item in place.

## D038 — macOS and Windows only

Context: the first GitHub CI run showed Linux packaging and e2e needing their own fixes, for a
platform Arc never served and the owner does not target.
Choice: no Linux builds, e2e or docs. electron-builder, ci.yml and release.yml build macOS (arm64,
x64) and Windows (x64); e2e runs on macOS and Windows; the importer drops its Linux paths and the
`peanuts` keyring fallback. Tooling jobs (quality, CodeQL, audit, engine watch) still run on
ubuntu-latest, which says nothing about the product. Supersedes the Linux half of D009.

## D039 — The website lives in site/, static and dependency-free

`site/` holds the marketing site (one landing page in English, French and Spanish). One HTML
template plus `src/i18n/{en,fr,es}.json`, rendered by `site/build.mjs` (no dependency) into `dist/`,
`/fr/` and `/es/` with hreflang, sitemap and robots. The hero is a rendered film (`site/film/`):
real pages captured headless (`capture.mjs`), a Velair window built in HTML whose every frame is a
pure function of time (`film.js`), rendered at 120 fps and blended to 60 fps for motion blur
(`render.mjs`). The film carries no language; the six scene captions stay in HTML, translated and
synced to the video's time, and the page sky follows the Space on screen. Reduced motion shows a
still frame. Fonts (Funnel Display / Funnel Sans, OFL) are self-hosted so a visit calls no third
party except the GitHub stars count. Vercel serves it with
root directory `site`; the build fails if the CSP hash for the one inline script drifts.

## D040 — The command bar ranks like a search engine that knows you

Context: the bar ranked by fixed kind weights (tab > command > history) and plain subsequence
matching, with history ordered by last visit and capped at 8 rows. It never learned, missed
reordered words, typos and accents, and listed the same page as tab, history and archive.
Choice: one pure engine in `packages/core/src/omnibox` (`rankOmnibox`, `rankHome`), fed by every
source as `OmniCandidate`s.
- Matching: accent- and case-free, any word order, tokens may split across title and URL, initials
  ("hn"), one typo from 4 chars and two from 8 (optimal string alignment, prefix-aware).
- Signals: text match, Firefox-style frecency, and adaptive history: `input_history`
  (migration 5, sealed per Space like D030, nothing in private Spaces, erased with the history it
  came from, a year's retention) records what was typed and then picked. A past pick for the typed
  prefix wins outright; commands and Spaces learn the same way through their ids.
- One row per page (URL key without scheme, `www.`, hash, trailing slash): an open tab wins and
  becomes "Switch to tab", never the tab on screen.
- Enter: an inline completion (host, or full URL once a path is typed, about three recent visits or
  an open tab needed), else a typed URL, else the best match only when it is a clear one (tab or
  favorite on a word prefix, a command on a full prefix of 3+ chars, a Space by its exact name, a
  site by host prefix), else "search for what I typed". Destructive commands are never the default.
- Instant answers (arithmetic, unit conversions) without eval or network; `>` narrows to commands,
  `?` forces a search.
- Main answers each keystroke in one `omnibox/query` round trip (frecent top 150 cached 5 s,
  full-text matches by frecency, pages picked before); the renderer re-ranks the previous answer
  until the new one lands, and selection follows a row id, so the list neither blinks nor moves
  under the cursor.
Budget: 2 000 candidates in < 30 ms (the bar never sees more than ~1 000).

## D041 — Camera and microphone: undecided reads as "ask", one prompt, macOS access chained
Electron's permission check is boolean, so an undecided camera/microphone read as "denied" in
`navigator.permissions` and Google Meet refused to even call `getUserMedia`. The check now answers
true unless the site was blocked; `getUserMedia` always goes through the request handler, so Velair's
prompt still guards actual access. Cost: device labels are visible before the prompt (low entropy,
accepted). A request for both devices shows one "camera and microphone" prompt and remembers both
halves. On macOS an allowed request then asks the system for access when it was never asked, and
opens the matching Privacy pane of System Settings when it was refused there.

## D042 — The Library: Media, Downloads, Spaces; Media includes macOS screenshots
Arc's bottom-left button opens a Library that takes the window. Velair's keeps three panels (Media,
Downloads, Spaces); Easels, Boosts and Archived Tabs stay where they already live. Media lists
downloaded images/videos plus the user's screenshots, found through Spotlight
(`kMDItemIsScreenCapture == 1`) in the folder `com.apple.screencapture location` names, else the
Desktop: it works whatever the system language calls the files, at the cost of one macOS prompt for
Desktop access the first time thumbnails load (chosen by the user over downloads-only). Thumbnails
are Quick Look (`nativeImage.createThumbnailFromPath`), loaded only as tiles near the viewport. Main
only opens, previews or drags paths it listed itself. The tab views are hidden (`setVisible`) while
the Library shows, so the shell draws it over the whole window without a second view.

## D043 — The engine pipeline is one job that waits, on GITHUB_TOKEN alone
Two months in, the automation had shipped nothing: engine bumps merged with `GITHUB_TOKEN` never
fired the `push` workflow that tags and releases, auto-merge with no required checks merged red
PRs in seconds, and once Electron 45 existed every bump counted as a major and waited for a human,
so 44.x security fixes stopped as well. Nothing reported any of it.
Choice: `engine-watch.yml` does the whole path in one job (bump pin and app version on a branch,
dispatch CI and wait, squash-merge, tag, dispatch the release and wait, check the updater files are
on the release) and opens one issue when a step fails. It follows the pinned major; a newer major
is announced in an issue and lands through the same job with `allow_major`. Each run first finishes
a release left halfway. `main` requires the CI checks. Renovate leaves `electron` alone.
Why not the PAT the first design recommended: it expires, and the failure mode of an expired
token is the one we just had, silence. Cost: an idle ubuntu runner for the length of CI plus the
release (free on a public repo).

## D044 — Malware hosts come from malware-filter, and dead feeds are a CI failure
abuse.ch put the URLhaus host file behind a per-user Auth-Key on 2026-10-21; the app parsed the
410 page as an empty list and kept its last list for good. A key cannot ship in an open-source
binary, so hosts come from malware-filter's keyless republication of URLhaus (every 12 h, GitLab
Pages with a GitHub Pages mirror). OpenPhish is unchanged. Non-2xx answers are errors, and
`audit.yml` fetches every list the app fetches, daily: a feed that moves opens an issue.
Cost: one more party between URLhaus and the user, up to 12 h behind it.


## D045 — End-to-end tests get one retry on CI

The e2e jobs are required checks, for pull requests and for the engine pipeline that ships
security updates unattended. A few tests depend on things outside the repo (the live Chrome Web
Store, window focus on a hosted runner), and with no retry any one of them stops a release.
One retry, on CI only; locally a failure stays a failure. Playwright reports a test that passed
on retry as "flaky" in the job log, and a real race still fails twice. Races found this way are
fixed in the test or the app, not left to the retry.

## 2026-12-15 · Velair identity

The visible name, workspace packages, internal URLs and repository use Velair. Keep the original bundle and installer ID to preserve the update path. When an installed build finds an existing Vela profile and no Velair state, it reuses the original directory without moving or deleting data. On macOS, initialize Electron with the original keychain name for that profile. Existing exports and saved internal URLs remain readable. Release tags, historical binary names and signed artifacts remain unchanged.

## D046 — The website moved to its own repository

Supersedes D039 on where the site lives. `site/` is now `JoSanson/velair-site`, deployed by Vercel
to https://velair.app on every push to its `main`. Why: the site ships on its own rhythm (copy,
articles, SEO) and has nothing to build from the app; in this repo every copy change ran the app's
whole CI, and a Vercel project on this repo would have deployed on every engine bump. History was
kept (subtree split). The app's social preview image (`docs/images/social-preview.png`) is still
rendered by the site's `film/social.mjs` and copied here by hand.

## D047 — Electron fuses are set on the packaged app

Until v0.5.6 the released binary kept Electron's defaults: anything running as the user could
start it as a plain Node (`ELECTRON_RUN_AS_NODE`), inject code through `NODE_OPTIONS`, or attach
a debugger to the main process (`--inspect`) and read what the browser holds. Off since v0.5.7:
`runAsNode`, `enableNodeOptionsEnvironmentVariable`, `enableNodeCliInspectArguments`. On:
`enableCookieEncryption` (cookies encrypted with the OS key store, like the saved passwords; a
one-way migration, older versions cannot read the cookies afterwards), `onlyLoadAppFromAsar` and
`enableEmbeddedAsarIntegrityValidation` (the app code cannot be swapped without breaking startup).
`grantFileProtocolExtraPrivileges` stays on: the shell is loaded from `file://` and its module
scripts need it; turning it off means serving the shell from `velair://` first.
The e2e and perf suites run the bundle with the development Electron and see none of this, so
`scripts/smoke-packaged.mjs` starts the packaged app on every CI and release build, and fails on a
wrong fuse, a window that does not open, or an inspector that does.

## D048 — The shell is served from `velair://shell`, not `file://`

Completes D047. The main window, the overlay and the Little window were loaded from `file://`,
which only runs module scripts because Electron grants the file protocol extra privileges; the
fuse had to stay on. They are now `velair://shell/<document>.html`, served by the same handler as
the internal pages, and `grantFileProtocolExtraPrivileges` is off: a local HTML file opened in a
tab gets what Chrome gives it, nothing more. Trust is unchanged: the shell's IPC rights come from
its WebContents id (`trustShell`), never from its URL, so loading a shell document in a tab gives
that tab nothing. The shell keeps no origin-bound storage, so the origin change loses no state.

## D049 — Security review of December 2026: what was fixed, what was left

A read-only review of the IPC handlers, preloads, protocol handler, password manager, downloads and
extension layer found no path from a plain web page to privileged code without user action. Fixed
in v0.5.9, one commit per finding in #69: cookie access for extensions (a `pnpm` patch on
electron-chrome-extensions, guarded by a test), certificate and unsafe-site exceptions (`bypass.ts`:
main accepts only what it showed, per host), the favicon endpoint (no bridge, sandboxed), addresses
chosen by a page or an extension (web only), external applications (per site and scheme),
downloads (more held types), imports and page-set settings.
Left open, knowingly:
- the extension library still does not check host permissions for `tabs.insertCSS` nor `tabs` for
  the tab list; the install prompt says so instead ("read your browsing history" is always shown);
- held downloads are a deny-list; an allow-list would hold common documents and is a product choice;
- `prefs/set` from an internal page can still change ordinary settings (search engine, download
  folder): internal pages are Velair's own code, and the keys that load code are refused;
- phishing protection is still the local lists of D044; a real-time service needs a key that
  cannot ship in an open-source binary, hence a relay server.
The patch on electron-chrome-extensions makes a version bump of that library fail to install until
the patch is redone or the check exists upstream: intended.

## D050 — An image of your own as a tab or folder icon is kept inline

"Change icon…" offered emoji only. A picked image (anything Chromium decodes) is redrawn by the
sidebar as a 64 px square PNG, whole and centred, and stored where the emoji was, as a
`data:image/png;base64,…` value. Reasons: it travels with the state (backup, export, second window)
with no file to keep in step, it needs no new protocol endpoint or IPC, and a few kilobytes per
customised item is negligible. Only that exact shape, under 96 KB, is drawn as an image
(`isImageIcon` in core): any other text in the field stays text, so an imported file cannot make the
sidebar load an address. Spaces keep emoji only, their icon is also used in native menus.
