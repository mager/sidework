# Sidework

A private workbench for personal projects and client work, with a public gallery for personal software.

Sidework connects three parts of a developer’s work: the projects they build, the changes they make to shared tools, and the things they want to learn next. This first prototype uses @mager’s real projects and public contribution evidence.

## Run locally

Use Node.js 22.19 or later.

```sh
npm install
npm run dev -- --host 127.0.0.1 --port 4345
```

Use [the setup guide](docs/github-auth.md) for GitHub sign-in and Firestore. Local access uses a short-lived Vercel OIDC token. Missing configuration leaves the public profile available and shows signup as unavailable.

- `/signup/`: GitHub sign-in, immediate access until the preview fills, a waitlist after that, and a preview of @mager’s projects.
- `/waiting/`: signed-in waitlist status and Check access.
- `/invite/`: old links redirect to signup; codes no longer create sessions.
- `/friends/`: access-controlled local follows and first-project entry.
- `/settings/`: access-controlled Appearance, workspace reset and restore, sign-out, and an owner-only Open admin link.
- `/admin/connect/`: main-site sign-in transfer to the separate admin site; it does not expose account records.
- `/projects/nextmove/`, `/projects/cantalo/`, `/projects/homeport/`, `/projects/moodsh/`, `/projects/perch/`, `/projects/prxps/`: public project detail pages.
- `/contributions/`, `/contributions/[slug]/`, `/contributions/drafts/`: public committed story details with source evidence, plus an access-controlled index and private draft editor.
- `/onboarding/`: GitHub library for public repositories, stars, and forks. Search each collection and import selected owned repositories or forks.
- `/showcase/`: approved accounts review and publish one project with up to six favorite repos. The public link opens a snapshot, and authors choose whether it appears in Explore.
- `/mager/`: public profile with one list of personal projects and external contribution stories; available without an invite.
- `/`: access-controlled discovery of GitHub developers and their public projects.
- `/workbench/`: project story editor, private profile draft, searchable contribution history, discovery, and a four-project weekly plan.
- `npm test`: state, URL safety, contribution normalization, saved collection, follows, theme, and workspace reset checks.
- `npm run build`: Vercel server output in `.vercel/output/`.

## What works

Anyone can read [@mager’s Sidework page](https://sidework.dev/@mager/) and open all its project and contribution stories without signing in. The Copy link button shares the profile. The original /mager/ URL still works.

Approved builders can publish one reviewed personal project with selected favorites. Choosing to list the showcase in Explore also makes it available at `/@<GitHub-login>/` while the author remains approved and the handle matches. The reserved /@mager/ URL opens the committed gallery. Unlisted snapshots work only through their opaque share link. Unpublishing removes access through both routes. Explore and authoring tools still require access.

The public profile alternates six personal projects with six authored external contribution stories, starting with Nextmove and Uber Direct SDK. It uses two columns on desktop and one on mobile. Small project thumbnails keep their original colors; full screenshots appear only on detail pages. All work, Projects, and Contributions are normal links that work without JavaScript. Categories appear only under Projects. Older Explore filter links open the matching public profile view. The contribution list excludes repositories owned by the story author. Each contribution row shows its verified GitHub owner avatar and a direct repository link; its title opens the Sidework story.

Normal links open separate detail pages with no content borders or panel frames. Project pages use compact headings and place the screenshot beside the story on desktop. At 1000px and below, the image sits above the story; at 760px and below, the story uses one column. Screenshots keep their natural ratio and source size limits. Pages show purpose, source metadata, text-only technology tags, app and save actions, and More by @mager links. prxps uses a real test-account screenshot captured with owner permission. Saved links open the matching detail page. Anyone can open the /mager/ profile and its published project and contribution links. Raw PR history stays in the workbench, with selected evidence on contribution detail pages. Add a contribution opens the existing private editor; it does not publish.

- Public project showcase with demo, source, and build-log links.
- Friends with empty and followed-profile views for the real @mager profile.
- Empty new workspaces and a local reset with a restore copy.
- Six authored contribution stories with selected PR and commit evidence, plus a private account draft editor.
- Contribution search and status filters, with source links and dated evidence.
- Skill filters for four curated contribution opportunities.
- Saved opportunities and planned / in progress / submitted states.
- Private project stories with a tagline, description, stage, screenshot, source links, and optional notes about purpose and learning.
- Live project preview, up to six featured projects, accessible ordering controls, and JSON export of the selected profile draft.
- A plugin for Claude Code, Codex, and OpenCode that tracks projects and upstream PR reviews, plus an authenticated MCP endpoint for private profile drafts.
- Public GitHub refresh for @mager’s repositories and recent pull requests, with loading, timeout, and rate-limit recovery.
- Markdown export of the public work record.
- Responsive layouts, keyboard navigation, and Light, Dark, and System themes.

The interface uses an illustrated night skyline, cyan actions and coral highlights. Light mode uses teal and berry accents. Project screenshots retain their original colors. System is the default theme. The theme selector appears only in Settings → Appearance. Home and Friends use the same header, including Saved and Import projects. Signed-in headers show the GitHub avatar at the far right; it links to Settings and has an accessible @handle label. Waiting accounts return to their waitlist status, and legacy sessions use a profile icon. A saved choice applies before paint; System follows changes to the device theme. Theme changes also update other open tabs. Without JavaScript, CSS follows the device theme.

## Owner admin

The separate [admin site](https://sidework-admin.vercel.app) shows signup records from Firestore. Open Settings → Admin → Open admin as the configured owner. Search by @handle or email, use visible choices for access status and email consent, and inspect signup and last sign-in dates. Use Grant access for a waiting account or Manage access to return an approved account to waiting. Each change records an audit event. Account deletion and email delivery are unavailable.

The admin uses a separate eight-hour session and checks the approved owner account by GitHub numeric ID on every private request. A successful owner check renews a valid session after four hours. Sign-in uses the main site and a one-time PKCE handoff. Both Vercel projects use this repository on `main`; deploy both when their shared sign-in flow changes. See [admin setup](docs/admin.md) for route limits, keyless database access, and checks.

## Prototype boundaries

GitHub signup records the verified numeric ID, login, verified email, and access status in Firestore. The preview admits up to 100 accounts, including the configured owner. At capacity, new signups join the waitlist. Existing waiting accounts and any spots that open after the preview fills are managed by the owner. Check access opens the Workbench after approval. The account session lasts 30 days and renews after 15 days when the server verifies the current account. Email delivery is not connected. GitHub OAuth and Firestore are live. Local and production checks covered owner access, waiting access, consent changes, sign-out, and repeat sign-in. A production HTTP callback check covered cancellation with valid OAuth state.

Private exports, draft review, and MCP templates now use the signed-in account’s numeric GitHub ID and current @handle. Manual approval grants private tools. The [MVP plan](docs/mvp.md) tracks the remaining work for a public release. Approved accounts save project stories, featured order, and contribution drafts on the server. Another browser loads those private drafts after sign-in. Approved accounts can publish one project and a short favorites list at a shareable URL. Explore listing requires a separate checkbox. There is no shared social graph. Saves, follows, and plans remain in browser `localStorage`, with a GitHub numeric ID suffix for signed-in accounts. Existing browser drafts remain intact until an explicit browser reset; import to the account requires review and a save. Legacy sessions keep browser-local drafts, with no automatic migration of legacy keys. Theme stays browser-global. Anyone with access to the browser profile can inspect its local data. Drafts and plans are not posted to GitHub or included in the public profile. See [private account drafts](docs/account-drafts.md) for storage, conflicts, import, and recovery.

The existing @mager profile is a committed snapshot. Saving a private draft does not publish it. To update the profile, edit `src/data/projects.ts`, `src/data/contribution-stories.json`, or the contribution snapshot and rebuild. Source links provide the current GitHub state. All routes use `noindex` while this remains a prototype.

The weekly goal counts distinct saved projects marked submitted by the user. It does not infer a merge or verify a submission. Opportunity availability is a dated observation; check the issue and related PRs before starting. Shiki’s example already has related work and needs coordination.

## Data and assets

- Six recent PR states were fetched from GitHub on November 4, 2026. The snapshot preserves merged, draft, open, and closed as separate states.
- Older contribution evidence comes from @mager’s October 12, 2026 [public contribution record](https://mager.co/software/contributions.json). The workbench displays a selection; it does not claim a full GitHub history or complete activity totals.
- Six contribution stories come from @mager’s software page, checked November 5, 2026. Their selected evidence retains its own check dates and states; it is not a complete activity record.
- Nextmove’s description and features were checked against its live site and the `mager/blunder-club` README on November 8, 2026. Its sharp 2× guest-game capture is stored at `public/images/nextmove-chess.png`.
- Cántalo’s description and features were checked against its live MATADORA page and `mager/cantalo` README on November 5, 2026. Its repository is private; no source code is included in Sidework.
- Other project descriptions and links come from [@mager’s software directory](https://mager.co/software/).
- The illustrated @mager portrait is an existing asset from magerblog, by [@hopperdraws](https://x.com/hopperdraws). It is included for this profile; it is not a reusable product logo.
- The Homeport and Mood Shell screenshots remain on @mager’s existing Vercel Blob image host. Real Cántalo and prxps captures are stored at `public/images/cantalo-matadora.jpg` and `public/images/prxps-games.jpg`. Perch uses `public/images/perch-demo.png`, a 2× capture of its built-in demo, labeled as sample data. Detail images use their actual dimensions, stay below their source width, and link to the full-size image. Asset origins and permission notes are in `docs/assets.json`.

## Typography

The site name is plain text with no logo. Bricolage Grotesque supports headings, descriptions, navigation, and controls. Automatic optical sizing, .005em body tracking, and 1.6 line height keep small text clear. Martian Mono marks project names, @handles, repository identifiers, and agent commands. Compact headings and source labels keep the focus on the software; descriptions retain the reading face. Text sizes use rem units. The signup page pairs a two-line headline with a [decorative skyline](docs/superpowers/specs/after-hours-art.md). Gallery descriptions use 1rem at all widths; larger maker handles and project names give the list a clearer reading order. The waitlist page explains access for new accounts.

The three active Latin WOFF2 subsets are self-hosted. They are self-hosted with `font-display: swap`; the interface and display fonts are preloaded. No external font request is needed. Other writing systems use the fallback stack. Sources and SIL Open Font Licenses are in `public/fonts/`.

## Next build

1. Add profile ownership, preview, publish, edit, and unpublish for projects and contributions.
2. Complete access, recovery, and deletion checks before opening the preview.
3. Add shared follows, saves, and source refresh for V1.

See [the MVP and V1 release plan](docs/mvp.md) for acceptance checks and current limits.

Keep project ownership separate from upstream contribution credit. Keep activity separate from learning and impact. Never rank people by raw commit counts.

## Personal and client projects

Open [My projects](https://sidework.dev/workbench/#projects) and choose **Add a project**. Choose Personal or Client, enter the name and description, and optionally add a client name, stage, next step and due date. No repository or demo link is required. Filter the list by project type and stage, or search for a client, project, next step or tool. Existing projects and GitHub imports start as Personal unless already classified.

Client projects stay out of featured selections, profile draft files and showcase publishing. Changing a featured project to Client removes it from the selection. A previously published snapshot stays online until you unpublish it in [Your showcase](https://sidework.dev/showcase/). Changing a project back to Personal clears the client name. Next steps and due dates are private for both types. Full private account backups include all planning fields.

## Project stories and profile drafts

A fresh workbench starts without projects or featured selections. Import repositories or create a story, then open My projects → Edit project. Older browser version 1 workspaces without an `includeExamples` field keep the seeded examples. Account workspaces start empty. Explicit browser import includes selected examples as private copies; it does not change the committed public profile. The editor previews safe text, HTTPS screenshots, and project links. It warns before discarding unsaved changes and retains the form when a save fails.

Feature up to six personal projects, then open Profile draft to change their order. Export draft downloads selected stories as `sidework-profile-draft.json`, marked `private-draft`. This export includes projects only; it does not include contribution drafts. Review a draft file restores a backup or opens an agent-prepared file after review. Agents can also return a direct review link. Saving a reviewed profile draft updates matching private stories and replaces featured order; unrelated projects, contribution drafts, and weekly plans remain. Approved accounts save to the server; legacy sessions save in this browser. Publishing one reviewed personal project is a separate step in Your showcase.

Backups offers a separate download of all loaded account projects, contribution drafts, and featured order. It also offers explicit review of browser drafts and full account backup restore. Full restore replaces all private drafts and order after review; download the current account drafts first. The backup must have the same numeric account ID. Failed saves retain changes and offer a recovery download.

## Contribution stories and drafts

`/contributions/` shows six authored @mager stories from the software page. Each detail page separates the story from selected PR or commit evidence, with source links and check dates. PR states remain explicit; commits do not receive a merge state. Only the index and private editor require approved account or valid legacy session access. The exact public `/mager/` profile places external stories beside personal projects in one work list.

`/contributions/drafts/` previews and saves up to 20 private stories to an approved account, or in this browser for a legacy session. Each needs a project name, @handle, upstream repository, description, and HTTPS GitHub PR, issue, or commit URL from that repository. URL validation does not verify identity, authorship, or current source state. Account contribution drafts use the server `contributionDrafts` field; project imports, profile draft review, and workbench saves preserve them. Full account backups include them. Existing browser copies remain in `sidework-workbench-v1` (with `:github:<numeric-id>` for accounts). Settings reset and restore affect those browser copies only. Contribution publishing and agent draft preparation are not connected.

## Friends and starting fresh

After GitHub sign-in, approved accounts open Workbench and waiting accounts open the pending page. Friends lists local follows and offers the sole public profile, @mager. Follow and Unfollow do not send requests or create a shared social record.

Open Settings → Workspace → Reset my workspace to clear browser data. The reset clears browser project and contribution drafts, browser featured order, the weekly plan, saves, and follows. It does not delete server account drafts or change their featured order. It keeps access and the theme choice. Before changing those values, it stores one restore copy in `localStorage` under `sidework-reset-backup-v1` (with `:github:<numeric-id>` for accounts). Restore previous workspace recovers that copy. Each later reset replaces it; clearing browser storage removes it. The copy stays in the same browser and origin. A successful reset or restore opens Friends.

The public @mager profile and its dated evidence remain unchanged. Your workbench labels that public evidence separately from private work. A fresh workspace can import a repository even when it is part of the public snapshot.

## Agent connections

Install the Sidework plugin for Claude Code, Codex, or OpenCode. Use `sidework-update` for a personal recap or client draft backed by local commit history. Commit subjects are shared with your agent. Use `sidework-init` to import public projects into your Sidework workbench and select your upstream PRs. Use `sidework-pr-watch` to get the next action from live GitHub review comments. Check one PR without watching it, or schedule alerts that explain what changed. Start with the [plugin install guide](plugins/sidework/README.md).

To prepare a private profile draft, create a scoped token in Workbench → Agents and connect to Sidework MCP. Open the review link in Sidework to check and save the draft. See the [MCP guide](docs/agents.md).

## License

Code is MIT licensed. The portrait, screenshot, personal project descriptions, and third-party contribution records retain their original rights and attribution; the code license does not grant rights to reuse those assets as your own identity or work.

## Account access and deployment

Live site: https://sidework.dev. The previous `sidework-ten.vercel.app` address redirects to the custom domain.

Astro renders all pages on the server with the Vercel adapter. On the main site, public application routes are `/admin/connect/` (sign-in transfer only), `/signup/`, the exact `/auth/github/` start and `/auth/github/callback/` routes, GET and HEAD for `/mager/`, its committed project and contribution detail links, `/@<handle>/` and exact `/showcase/<id>/` links, `/invite/` (redirect only), and `/api/signout`. Waiting accounts may use `/waiting/` and `/api/account/updates`. Other website routes require an approved account session or a valid legacy invite cookie. `/api/account/drafts` requires an approved account session and a matching expected-account header; legacy cookies do not grant draft API access. `/api/mcp` requires its own scoped bearer token. Account tokens recheck approval in the database on each request.

Responses use `private, no-store`. Protected account routes fail closed when the database is unavailable; the public profile stays available. Static assets and committed showcase data remain public. See [GitHub sign-in setup](docs/github-auth.md) for environment variables, keyless database access, access limits, and recorded checks.

Old invite codes are no longer accepted. Existing invite cookies and version 1 agent tokens remain valid until expiry or removal of their invitation hash. Keep `SIDEWORK_INVITE_HASHES` and the existing `SIDEWORK_SESSION_SECRET` to preserve those sessions. Rotating the session secret ends all signed sessions and tokens. Sign out clears this browser’s account, OAuth, and legacy invite cookies; local work remains.

The GitHub library reads public repositories, stars, and forks directly from GitHub in the browser. It reads pages of 100 and keeps the last complete results for a collection during a visit if a refresh fails. Stars open the source repository on GitHub. Approved accounts can save public repos as private favorites, add a recommendation note, and include those favorites when they publish a showcase. Repositories and forks support bulk import, with duplicate checks by repository ID and source URL. Imported drafts save to the approved account, or in the current browser for a legacy session. Account drafts allow up to 5,000 projects within the 700,000-byte limit. Enter an organization handle to browse public repositories owned by that organization.
