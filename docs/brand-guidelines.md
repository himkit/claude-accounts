# Brand Guidelines v1.0

> Last updated: 2026-12-30
> Status: Draft
> Covers: the desktop app (Windows, Linux), the macOS app, the README and the GitHub page.

This file owns the name, the words, the app mark and the rules about Anthropic's brand. It does not
own UI values: colors live in `desktop/src/styles/tokens.css`, type, space and components in
`desktop/src/styles/ds.css`, and the macOS values in `Sources/ClaudeAccounts/Theme.swift`. When a
value here differs from those files, the files are right and this document needs an update.

Do not generate tokens from this file. A brand-to-token sync run at the repository root does not see
the tokens in `desktop/` and writes a second set in `assets/`.

## Quick Reference

| Element | Value |
|---------|-------|
| Name | Claude Accounts |
| Primary Color | #0068D6 |
| Secondary Color | #C76B45 |
| Primary Font | The system font of each platform |
| Voice | Exact, Calm, Plain |
| One line | See which Claude account has room, and switch to it. |
| Always say | Unofficial. Not made by or affiliated with Anthropic. |

---

## 1. Positioning

**For** people with more than one Claude account who reach a usage limit in the middle of work.
**It** shows the usage of each account and switches the Claude desktop app, the `claude` CLI, or both.
**Unlike** signing out and in by hand, it keeps the login of each account, so a switch needs no new sign-in.

### Core Attributes

| Attribute | Meaning |
|-----------|---------|
| **Exact** | It says what will happen before it happens, and what did happen after. |
| **Safe** | It saves and backs up first. A switch that stops in the middle can be finished or undone. |
| **Local** | Logins stay on the computer of the user. |

### Ready texts

| Use | Text |
|-----|------|
| One line | See which Claude account has room, and switch to it. |
| GitHub description | Switch the Claude desktop app and the claude CLI between your accounts. Shows usage limits. Unofficial. macOS, Windows, Linux. |
| Short paragraph | Claude Accounts keeps the login of each of your Claude accounts. It shows how much of each usage limit is used, and switches the desktop app, the CLI, or both to another account. You sign in to each account one time. |

---

## 2. Relation to Anthropic

The app works with Claude, but it is not a product of Anthropic. Nobody should have to guess.

1. The README, the About tab and any store or release page carry this sentence, unchanged:
   "Unofficial. Not made by or affiliated with Anthropic."
2. No Anthropic or Claude logo is in the repository, in a build, or in promotion images.
3. To show the Claude desktop app as a place, the app may show the icon of the copy that is installed
   on this computer, read at run time (`DesktopAppMark` in `Sources/ClaudeAccounts/Views.swift`). The
   fallback is a generic monitor icon. The CLI always uses a generic terminal icon.
4. Use "Claude" to name the thing the app works with. Do not write "by Claude", "official", "partner"
   or "powered by Claude".
5. Do not copy Anthropic's typefaces, illustrations or page layouts.

---

## 3. App mark

A cream spark with nine uneven rays on a terracotta tile, with a graphite badge that holds two arrows.
The spark says "works with Claude", the arrows say "switch". The mark is drawn by code, not traced:
`scripts/make-icon.swift` (app icon) and `Sources/ClaudeAccounts/MenuBarGlyph.swift` (menu bar).

| Part | Value |
|------|-------|
| Tile, top | #E08C61 |
| Tile, bottom | #C76B45 |
| Spark, arrows | #F0EDE6 |
| Badge | #2B2B2B |

- Keep the badge. Without it, the tile is easy to take for Claude's own icon. The only exception is the
  menu bar at 1x, where the badge cannot be read.
- Keep the nine rays and their lengths. Do not make them even.
- Smallest size of the app icon: 16 px. Clear space: one badge radius on each side.
- Do not recolor, rotate, outline, animate or add a shadow. Do not put the spark in the UI as decoration.
- Change the scripts and draw the icons again. Do not edit the PNG files.

---

## 4. Color Palette

The UI is neutral with one blue. Terracotta belongs to the mark and is not a UI color.

### Primary Colors

| Name | Hex | Dark theme | Usage |
|------|-----|------------|-------|
| Accent | #0068D6 | #0673DD | The one primary button, the choice in use, the focus ring |
| Accent text, dark blue | #0059C2 | #7AB8FF | Links and text on a blue tint |

### Secondary Colors

| Name | Hex | Usage |
|------|-----|-------|
| Mark terracotta | #C76B45 | The app icon only |

### Neutral Palette

| Name | Hex | Dark theme | Usage |
|------|-----|------------|-------|
| Canvas | #ECECEE | #1E1E20 | Window background |
| Surface | #FFFFFF | #2B2B2E | Tables, panels, dialogs |
| Ink | #1C1C1E | #F2F2F4 | Names and body text |
| Secondary text | #636366 | #A7A7AD | Details and labels |
| Faint text | #74747A | #96969E | Hints, on Surface only (3.94:1 on Canvas is too weak) |

### Semantic Colors

| State | Hex | Dark theme | Usage |
|-------|-----|------------|-------|
| Usage under 70% | #8E8E93 | #7E7E86 | Bar only. Normal usage is quiet. |
| Usage 70 to 89% | #C06A00 | #FF9F0A | Bar |
| Usage 90% and up | #FF453A | #FF453A | Bar |
| Success | #1F7A33 | #4CC38A | Results |
| Warning | #9A5B00 | #FFB340 | Text that needs attention |
| Error | #C01F28 | #FF6961 | Text of errors |
| Destructive button | #D7373F | #D7373F | Fill, with white text |

- Color never carries a meaning alone. A usage bar has its percent, a choice has its word.
- Run `node scripts/check-contrast.mjs` in `desktop/` after a color change. Text needs 4.5:1, bars and
  borders 3:1. CI runs it too.

---

## 5. Typography

### Font Stack

The system font, so the window looks at home on each platform. No web fonts and no downloads.

| Role | Size / line | Weight |
|------|-------------|--------|
| Title | 15 / 20 | 600 |
| Name | 13 / 18 | 600 |
| Body | 13 / 18 | 400 |
| Meta | 12 / 16 | 400 |
| Commands | 12 / 18, monospace | 400 |

Space: 4, 8, 12, 16, 24 px. Radius: 6 px for controls, 10 px for panels, round for choices.

---

## 6. Voice & Tone

People read this app when their work has stopped and their login is about to change. They want facts.

### Brand Personality

| Trait | Description |
|-------|-------------|
| **Exact** | Names the account, the place and the number. |
| **Calm** | No alarm and no celebration, also when something fails. |
| **Plain** | Short sentences and common words. |

### Voice Chart

| Trait | Write | Do not write |
|-------|-------|--------------|
| Exact | "The desktop app now uses Alex" | "All set!" |
| Exact | "Jordan has the most room, 41% used." | "Smart pick: Jordan" |
| Calm | "The CLI did not switch to Sam" | "Oops, something went wrong" |
| Plain | "The desktop app quits and opens again." | "The application will be relaunched." |

### Rules

1. Present tense, one fact in a sentence, about 20 words at most.
2. Say what stops, what stays and what can be undone before a button that changes something.
3. A button names the result: "Forget", "Open the release page". Not "OK" or "Yes".
4. An error says what happened, what did not change, and what to do next.
5. Sentence case everywhere. "…" at the end of a menu item means that a dialog follows.
6. No emoji, no exclamation marks and no jokes in the app.
7. Every claim must be true in the code. A promise with "never" or "always" needs a test behind it.

### Tone by Context

| Context | Tone | Example |
|---------|------|---------|
| Before a change | Complete | "The desktop app quits and opens again. Tasks that run in it stop." |
| Success | One line | "The CLI now uses Sam" |
| Error | Calm, with the next step | "1 claude session did not quit. Type /exit in its terminal, then try again." |
| README | Factual, with limits stated | "The Claude desktop app keeps one login at a time." |
| Asking for a star | One quiet line, asked one time | "A star on GitHub helps other people find this app." |

### Forbidden Phrases

- "one click" (a switch has a review step)
- "never lose" (a promise that the app cannot prove)
- "saved you N sign-outs" (a guess about a benefit)
- "seamless" (say what it does)
- "effortless" (say what it does)
- "smart" (say what it does)
- "powerful" (say what it does)
- "unlimited" (a wrong picture of the app)
- "bypass" (a wrong picture of the app)
- "official" (it is not; "Unofficial" is required)

---

## 7. Words for the same thing

One word for one thing, in the app, the README and the CLI help.

| Thing | Say | Do not say |
|-------|-----|------------|
| A Claude account | account | profile, user |
| What the app keeps for an account | login ("desktop login", "CLI login") | token, credentials, session |
| The app from Anthropic | desktop app; "Claude desktop app" at the first mention | Claude (alone), Claude app |
| `claude` in a terminal | CLI; "claude CLI" at the first mention | Terminal `claude` CLI |
| Both of these | place | target |
| The account a place uses now | In use | Active, Current |
| A saved account that a place can switch to | Ready | Available |
| A running `claude` process | claude session | session (alone), terminal |
| A saved chat | conversation (open decision 3) | session |
| Copying chats between accounts | sync | share, merge |
| An account that takes part in sync | my account, "marked as mine" | mine account, owned |
| A usage window | 5-hour limit, weekly limit | 5h, session limit |

---

## 8. Images

- Screenshots show the real app with demo data (Alex, Sam, Jordan, taylor@example.com). No real
  account, email address or path of a person.
- Show light and dark. Crop to the window. No device frames, tilted windows, glows or gradients.
- Icons in the UI are Lucide outlines on desktop and SF Symbols on macOS. An icon stands for a thing or
  an action. It is not decoration.

---

## 9. Check before a release

- [ ] The Unofficial sentence is in the README, the About tab and the release page
- [ ] No Anthropic logo in the repository, the build or the images
- [ ] No forbidden phrase in new texts, and every new claim is true in the code
- [ ] New texts use the words of section 7, the same on macOS and desktop
- [ ] `check-contrast.mjs` passes
- [ ] Screenshots match the version that ships

---

## 10. Open decisions


1. **The mark is close to Claude's own icon.** Both are a cream spark on an orange tile. The badge and
   the nine rays separate them, but at 16 to 32 px in a dock or taskbar they are easy to mix up, and the
   two icons often sit side by side. Options: keep it; keep the spark and change the tile to graphite;
   or build the mark from the two arrows alone.
2. **The `claude` preview palette.** `?palette=claude` in `desktop/src/main.tsx` shows cream and
   terracotta surfaces. It is for previews only. As a user setting it would go against section 2.
3. **"Session" has two meanings.** It is a running `claude` process in the switch dialogs, and a saved
   chat in sync, backups and the README. Section 7 proposes "conversation" for the chat. That touches
   many texts on both platforms and the help of `claude-switch`, so it should be one change of its own.
