# Changelog

All notable changes to Velair are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.5.13] - 2026-12-18

### Security

- Engine updated to Electron 45.8.2 (Chromium 156.0.8078.159).

## [0.5.12] - 2026-12-17

### Security

- Engine updated to Electron 45.8.1 (Chromium 156.0.8078.157).

## [0.5.11] - 2026-12-16

### Added

- Passkeys: when a security key (or Touch ID, once enabled) holds several accounts for a site, Velair asks which one to use. Before, the sign-in was cancelled.

### Security

- Engine updated to Electron 45.8.0 (Chromium 156.0.8078.149).

## [0.5.10] - 2026-12-16

### Fixed

- A tab dragged out of the sidebar shown by hovering the left edge did not open in a new window.

## [0.5.9] - 2026-12-15

### Fixed

- The sidebar shown by hovering the left edge closed as soon as an extension's popup or a context menu opened from it.

### Security

- A review of the browser's internals closed several weaknesses: an extension needs the cookies permission to read cookies, and its install prompt says it can read the open tabs; a certificate exception covers one site only; warning pages can no longer be forged to bypass a protection; links chosen by a page or an extension cannot open internal pages or local files; "always open" for another application is remembered per site; more download types are held before opening; imported site scripts arrive switched off.
- The window's own interface is served from the internal scheme instead of local files, which closes the last Electron fuse left open in 0.5.7.

### Changed

- Saved passwords use the asynchronous system key store, required by the next Electron version. Nothing changes for existing passwords.

## [0.5.8] - 2026-12-15

### Fixed

- Favorites, pinned tabs, archive and history saved before the rename to Velair showed a letter instead of the site icon.
- The sidebar shown by hovering the left edge closed when the pointer moved above the address field.

## [0.5.7] - 2026-12-15

### Security

- The released app can no longer be started as a plain Node, given a debugger or fed injected code from the outside, refuses to start if its code was modified, and encrypts cookies on disk with the system key store.

## [0.5.6] - 2026-12-15

### Fixed

- Automatic updates never started in the released builds: the update check failed before reaching the network. Versions up to 0.5.5 cannot update themselves; install this one by hand once, later versions arrive on their own.

## [0.5.5] - 2026-12-15

### Changed

- Maintenance release: the website moved to velair.app, nothing changes in the app.

## [0.5.4] - 2026-12-15

### Changed

- Vela is now Velair. Your existing profile (Spaces, tabs, history, settings) is kept.

### Security

- macOS builds are signed with a Developer ID certificate and notarized by Apple.

## [0.5.3] - 2026-12-15

### Security

- Engine updated to Electron 45.7.0 (Chromium 156.0.8078.129).

## [0.5.2] - 2026-12-15

### Fixed

- Release packaging: each macOS runner builds its own architecture only, and the Windows installer keeps the name the update feed points to. 0.5.1 was tagged but never published.

## [0.5.1] - 2026-12-15

### Security

- Engine updated to Electron 44.12.2 (Chromium 152.0.7977.169).

## [0.5.0] - 2026-10-12

### Added

- Windows work like Arc's (D037): a Space can be open in several windows, each with a Today of its
  own; favorites, pinned tabs and folders are shared, and a favorite or pinned tab open in two
  windows has its own page in each. ⌘N opens a new window on the same Space.
- Drag a tab out of the window: a snapshot follows the cursor, and dropping it opens a new window
  on the same Space where it lands, or moves the tab into the Velair window under the cursor.
- ⌘-click a favorite or a pinned tab to open its page as a new Today tab (⌘⇧-click: in the
  background); the favorite stays where it is.
- Favorites whose page is open show a small dot under their icon, like apps running in the Dock.
- Extension bar between the address field and the favorites: pinned extensions as tiles, the rest
  behind a puzzle tile where they can be pinned and reordered.
- Downloads view: the downloads replace the sidebar, grouped by day; Escape or Back returns to the
  tabs.
- After an Arc import, Arc's Chrome Web Store extensions are listed, already checked, and installed
  again in one click.

### Removed

- Linux builds: Velair ships for macOS and Windows only (D038).

### Changed

- A download no longer opens the downloads view by itself: its button shows the progress and a
  toast confirms it started.
- Closing a window moves its Today tabs to the top of its Space's Today in the other windows.

## [0.4.0] - 2026-10-12

### Added

- Chrome Web Store: open it from Settings → Extensions and click "Add to Velair". A prompt lists what
  the extension can do (Chrome's wording) before anything is installed; extensions reach every
  Space and profile, update themselves, and are reloaded at launch.
- Extension buttons in the sidebar (next to back / forward / reload), with badges and popups.
- The chrome.* APIs Electron lacks (action, tabs, windows, contextMenus, cookies, permissions,
  webNavigation, commands, notifications) are provided and mapped onto Velair's tabs; extensions
  using the `browser.*` namespace get them too. 16 of the 20 most used extensions now work fully or
  with minor glitches (docs/EXTENSIONS.md).

- Quick search: type a keyword and Tab in the command bar (y YouTube, p Perplexity, g Google,
  c ChatGPT, w Wikipedia, gh GitHub, r Reddit, a Amazon, x X, m Maps) to search that site, with
  its suggestions and your recent searches there; the list is editable in Settings > General.
- Arc migration in one go: Arc profiles become Velair profiles attached to their Spaces, passwords
  and cookies are imported into the matching profile (macOS asks once to read "Arc Safe Storage"),
  importing again merges instead of duplicating.
- Favorites belong to a profile (D029): every Space shows the favorites of its own profile, as in
  Arc; the grid folds beyond twelve with a "+N" tile; imported tabs fetch their favicon in the
  background.
- Password popover: typing filters the accounts; ↑ ↓ Enter and Escape work from the page itself.
- Spaces palette (⌘⇧S, the layers button next to the Space dots, Spaces menu): every Space as a
  card with its colour, emoji, name, profile and tab count, searchable and keyboard driven; the row
  of dots scrolls and keeps the active Space in view (D031).
- macOS traffic lights belong to the sidebar: hidden with it, back when it floats over the page
  or docks again, never drawn over the page alone.
- Floating sidebar: slides in and out on the same spring as the docked one, all the way to the
  edge, and a re-hover mid-slide brings it back without restarting; its overlay now covers only the sidebar column, so the page underneath is
  never occluded and no longer flashes when the sidebar slides away.
- Sidebar polish from hands-on feedback: no pale rail at the window edge when the sidebar is
  open, the floating sidebar spans the full height, the header puts back / forward / reload on
  the right like Arc, folders use filled open/closed glyphs without a chevron, double-click no
  longer renames (right-click > Rename or F2), and the Space's emoji and name sit under the
  favorites instead of the bottom bar.
- Sidebar motion from Arc's own numbers (D033): the slide is a spring (response 0.3 s, damping
  0.99) instead of a fixed 220 ms curve, and a small tab peeks out of the left edge as the pointer
  approaches when the sidebar is hidden.
- Drop a tab onto another tab in the sidebar to open the two side by side; the pair then shows as
  one split pill in the Today list, as in Arc.
- Shortcuts aligned with Arc's defaults: ⌘⇧C copies the URL (⌘⇧⌥C as Markdown), ⌘⇧N opens a
  private window (its own throwaway profile and Space), ⌃⌘N new Space, ⌘⇧K clears the unpinned
  tabs, ⌘1…9 jump to the Nth tab, ⌃⇧+ / ⌃⇧- add and close a split, ⌃⇧1…4 focus a pane, ⌘⇧L
  archived tabs, ⌘. stops loading; ⌘N is now in the File menu. All remain rebindable.
- Sealed Spaces (D030): the command bar only offers the current Space's tabs, archive and history;
  history is recorded per Space, and Arc history is imported into the Spaces using each profile.

### Changed

- Velair is now GPL-3.0-or-later; the Velair name and logo are reserved (TRADEMARKS.md).

### Fixed

- Arc import: a site that is a favorite in two Arc profiles becomes two favorites again.
- After a restart, Web Store extensions are listed and loaded before the first tab opens.
- The sidebar spring catches up with real time after a stalled frame.
- Password popover: it closed and reopened on the field it had just filled, hiding the next
  field; it now fills both fields, lands on the password and only comes back on a click.
- Import panel: source rows keep a fixed grid (the name column collapsed under a long option
  label); the Arc hint and the Safari Full Disk Access message are short and translated.
- Sidebar: the toggle inside the floating sidebar docks it back; the content inset, corner radius
  and hover edge follow the slide instead of jumping on the last frame.
- Window dragging by the top edge and double-click zoom are reliable after a page loads.
- Auto Picture-in-Picture applies to YouTube only; the floating window's "back to tab" button
  brings the tab and the window back.
- Arc import: favorites of every profile were merged into one grid; folders were duplicated on a
  second import.
- Cookie import: host-only cookies (no leading dot) were turned into domain cookies, which broke
  Google's "cookie settings" check and dropped `__Host-` cookies; importing again now replaces a
  cookie instead of stacking a second one. New command "Clear cookies for this site" (⌘T) wipes
  the current site's cookies in the Space's session and reloads.
- Google sign-in refused Velair ("this browser or app may not be secure"): pages now get the
  `window.chrome` object every Chromium browser exposes (Electron leaves it empty), and the user
  agent carries the reduced `Chrome/N.0.0.0` version like Chrome itself (D032).


## [0.3.0] - 2026-10-11

### Added

- Password manager: logins are offered to be saved after a sign-in, encrypted with the OS
  keychain, and filled from a popover under the login field; Settings > Passwords.
- Multi-window (D024): ⌘N opens a window on another Space; Spaces move between windows, overlays
  and Peek follow the active window.
- Import from Arc (the whole sidebar: Spaces with name, emoji and colour, pinned tabs and nested
  folders in order, open tabs, favorites, plus history), Safari (bookmarks, Reading List and
  history; asks for Full Disk Access when macOS denies the read) and Firefox (bookmarks and
  history from the most recent profile), next to Chrome, Brave and Edge.
- Safe browsing: known phishing and malware URLs (URLhaus, OpenPhish lists bundled and refreshed
  daily, checked locally) are stopped before they load, with an interstitial and a way through.
- Customisable keyboard shortcuts (velair://shortcuts): click a chord to record a new one, conflicts
  are explained, custom chords are badged and reset in one click.
- Language setting (System / English / Français): menus, settings and internal pages follow it live.

### Fixed

- Command bar and switcher no longer lose the keyboard selection when the pointer happens to rest
  over the list while results arrive.

## [0.2.0] - 2026-10-11

### Added

- HTTP and proxy authentication prompt; links to other apps (`zoommtg:`, `slack:`…) ask once per
  scheme; PDFs open inline; print, save page, open local files (dialog, drag & drop, Finder/argv),
  view source, translate page/selection via Peek; richer context menus (save link, copy image
  address, video picture-in-picture, email address).
- Private spaces (in-memory profile: no history, favicons, archive or persisted tabs), clear
  browsing data, default-browser setting, download folder and ask-where-to-save, find match case,
  HTTPS-first with silent fallback, Global Privacy Control header.
- Command bar results now include history (FTS5) and the archive on demand.

### Fixed

- `capturePage()` on a tab that never committed or is parked on an HTTP auth challenge killed the
  browser process (Electron 44): switcher previews and snapshots now skip such tabs.
- Toasts were drawn under the page view; they live in the sidebar column (or the overlay).
- A bypassed certificate was reported as a secure connection; a navigation that became a download
  left a blank tab; "Undo" after Clear skipped internal pages; ⌘⇧N created a space without opening
  its editor; the split picker offered the pane you were in.
- Content blocker `$redirect` rules no longer spam `ERR_UNSAFE_REDIRECT` in page consoles.

### Changed

- State is broadcast as action deltas with revisions (D019); the state database heals itself and
  saves with row-level upserts (D023); prefs are debounced, fsync'd and backed up.
- Crash handling: shell/overlay renderers are revived, GPU restarts re-layout views, main keeps
  local minidumps, an unclean exit is reported at the next start.
- CI runs the e2e suite on ubuntu, macOS and Windows; Electron major bumps are no longer
  auto-merged.

### Changed (UX polish pass, two independent design reviews)

- Motion vocabulary: every button answers a press in the same frame; sidebar lists glide (FLIP) on
  reorder/insert; overlays play a 90 ms exit; Space switches cross-fade every tinted surface
  (registered colour properties); hover-reveal sidebar keeps a 180 ms leave grace.
- Sidebar: loading ring on the favicon (no row shift), audio equaliser, Space dots without layout
  animation, download progress ring on the downloads button, "Clear" with Undo, nav tooltips
  with shortcuts.
- One theme source for the shell, overlays and internal pages (global preference overrides the
  Space mode); internal pages are tinted by the Space colour.
- Internal pages: sliding segmented control, toggle thumb that stretches while pressed, friendlier
  network errors, styled range/select/checkbox controls, reader blockquote without side stripe.
- Onboarding: annotated miniature sidebar replaces the identical card grid.
- Copy: no em dashes, tab titles without the "Velair" suffix, plain-case permission pills.
- Accessibility: muted/faint ink contrast raised on light Space gradients; spinners static and the
  sidebar tween skipped under reduced motion; larger hit targets (Space dots, onboarding steps).

## [0.1.0] - 2026-10-10

### Security (review pass 2)

- Favicon URLs carry a per-launch secret token; icons that cannot be cached are not loaded from
  the remote URL (D017).
- Certificate interstitial also covers redirect targets and fragment URLs; subresource and
  redirect cases are e2e-tested against a local self-signed server.
- Reader-mode sanitiser also walks the children of removed elements.
- Dead `app/pickFile` / `app/readFile` / `tab/pip` / `certificate/error` IPC channels removed.

### Fixed (review pass 2)

- Update notes could be re-shown after every overlay close once queued; hide hooks are one-shot.
- macOS Dock re-activation created an invisible window (and was skipped when a Little window
  was open).
- Peek "Open as tab" leaked a second renderer and showed a reloaded page instead of the peeked one
  (D018); unloading a pinned tab spawned a throw-away renderer.
- Permission prompts no longer replace an open command bar/switcher; camera + microphone stop at
  the first denial; screen-share loopback audio only on Windows.
- Unreserved shortcuts survive a page's `stopPropagation()`; Zap selector type-checked; prefs
  listeners isolated; ATC wildcard runs collapsed and capped; import backups pruned; Peek view
  destroyed with the window; archive page refreshes when tabs change.

### Added

- Arc-style sidebar: global Favorites grid, per-space Pinned tabs with nested folders, Today tabs,
  drag & drop everywhere (reorder, into folders, to favorites, between spaces, into a split pane),
  inline rename, emoji icons, resizable and hideable sidebar with hover reveal.
- Spaces: unlimited, each with name, emoji, two-colour gradient + grain, light/dark/system
  appearance and an optional isolated profile (cookies/sessions). Ctrl+1…9, trackpad swipe, dots.
- Command bar (⌘T / ⌘L): URL + search (Google, DuckDuckGo, Bing, Brave, Kagi), search suggestions,
  fuzzy search across open tabs, archive, history, favorites and browser commands.
- Ctrl+Tab switcher with live previews, split view (2–4 panes, resizable, persisted per space),
  Peek for links from pinned/favorite tabs, Little Velair floating windows for links from other apps,
  Air Traffic Control rules, find in page, zoom, full screen, back/forward gestures.
- Auto-archive (12 h / 24 h / 7 d / 30 d) with a searchable archive, memory saver (sleeps idle tabs
  and frees their process, restores URL + scroll), lazy session restore that survives `kill -9`.
- Automatic Picture-in-Picture when leaving a tab that plays video.
- Boosts: per-site CSS/JS, Zap element picker, font presets, export/import.
- Downloads panel, history, per-site permissions with prompts, favicons cache, certificate
  interstitial, crash/network error pages, context menus.
- Import from Chrome/Brave/Edge (bookmarks + history), JSON export/import of all data,
  three-screen onboarding, keyboard shortcuts page.
- Built-in content blocker (EasyList + EasyPrivacy, per-site toggle, counters), site control center,
  reader mode, palette-from-image themes, glass sidebar, unpacked MV3 Chrome extensions.
- Auto-updates (electron-updater, checked at launch and every 6 h, installed on quit) and a fully
  automated Electron/Chromium bump pipeline (engine watch + Renovate).
