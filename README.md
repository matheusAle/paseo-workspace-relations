# Workspace relations for Paseo

A [Paseo](https://paseo.sh) plugin that adds a **Relations** sidebar view: Paseo's workspace sidebar,
with the workspaces an agent spawned nested under the workspace that spawned them, and richer pull
request status on every row.

![The Relations sidebar: sub-agent workspaces nested under their parent, with pull request state and the hover card](assets/sidebar.png)

## What it adds

- **Nested sub-agent workspaces.** A workspace created by another workspace's agent appears
  indented under it, as deep as the chain goes, joined by guide lines. Hover a parent and use its
  chevron to collapse its sub-agents.
- **Pull request details.** Rows show drafts as drafts, the number of approvals (`2/3` when the
  repository requires reviews), and merge conflicts. The hover card also says whether the pull
  request can merge. The default sidebar's rows get the same draft, approval and conflict details.
- **The default sidebar, otherwise.** Project grouping (or status grouping), status indicators,
  timestamps, checks, services, labels, "Show more", the Pinned section, the hover card, the "+" to
  start a workspace in a project, and the display preferences menu.
- **Agent states.** A workspace with two or more agent tabs shows a mark and count per state
  ("1 needs input · 2 working · 1 done"). Sub-agents and background helpers aren't tabs, so they
  aren't counted. The title line shows the app's waiting count (background work and awaited agents)
  and heartbeat count on Paseo 0.22 and later.
- **Drag to reorder.** Projects and pinned workspaces always; the workspaces in a project when Sort
  is Manual. Sub-agent workspaces reorder among their siblings, and a parent takes its sub-agents
  with it.
- **Change the nesting.** "Remove from parent", "Nest under…" and "Restore original parent" in the
  workspace menu, or drag a row onto the middle of another row to nest it (the target is outlined),
  or between top-level rows to unnest it. Nesting stays within one project on one host (or the
  host's No project list), can't form a loop and stops at eight levels; pinned workspaces can't be
  nested. See [Changing the nesting](#changing-the-nesting).
- **Workspace menu** from the ⋮ button or a right-click: copy path or branch, rename, pin, labels,
  nesting, archive.

![Dragging a sub-agent workspace, with its own sub-agent, to the top of its siblings](assets/drag-reorder.gif)

![The workspace menu opened with a right-click](assets/context-menu.png)

## Install

```bash
paseo plugin add github:matheusAle/paseo-workspace-relations
```

Then choose **Settings → Sidebar → Sidebar view → Relations**.

Approval counts come from the `gh` (GitHub) or `glab` (GitLab) CLI, run in the workspace's
directory on the daemon host. Install and sign in to the one your repositories use. The host asks
once per workspace on screen, shared by every row and card showing it:

- every minute by default; change it under **Display preferences → Pull request refresh**
  (30 seconds to 15 minutes, or only when asked)
- right away when Paseo sees the pull request change (state, draft, mergeability, review decision,
  checks)
- when you choose **Refresh pull requests** from a project's ⋮ menu

The required approval count comes from branch protection, which usually only repository admins can
read; otherwise the row shows the approval count alone. It's cached for an hour per repository and
base branch; Refresh pull requests reads it again.

Requires Paseo 0.16.1 or later.

## Changing the nesting

Paseo records a workspace's creator (`parentWorkspaceId`) and offers no way to change it, so the
plugin stores your choice as an override in the workspace's metadata:

```json
{ "workspace-relations.parent": { "workspaceId": "<parent workspace id>" } }
```

`"workspaceId": null` shows the workspace at the top level. The parent shown is the override if
there is one, else the parent Paseo recorded, else the workspace of the agent that created it.
Malformed values are ignored. Restore original parent removes the key. Metadata syncs across
devices, is deleted with the workspace, and agents can see it with `inspect_workspace`.

The rule for where a workspace can go: the same section, meaning the same host and the same project
(or both outside any project), so a change never moves a row into another section. Not the
workspace itself or one of its sub-workspaces, so no loop forms. And the moved subtree must fit
within the eight-level depth cap. Pinned and filtered-out workspaces are outside every section.

Dragging works with the mouse and with a touch hold, in any sort:

- the middle half of another row nests under it, with that row outlined; an invalid target shows
  nothing and the drop does nothing
- between rows of the row's own list reorders it, as before (Manual sort only)
- between rows of another list moves it there, so between top-level rows unnests it; a line marks
  where it lands, and under Manual sort it keeps that place

The change shows at once and is saved in the background. If saving fails, the row goes back and a
message says why. Hosts older than workspace metadata report "Update the host to use metadata."

## Limitations

- Project icons show as letter avatars.
- The workspace menu has no Mark as read/unread or Open in file manager, and the project menu has
  only Open project settings (web), Copy path and Refresh pull requests. Plugins can't reach the
  other app actions.
- The order you set here is kept on the device and separate from the default sidebar's. On web it
  starts from the default sidebar's order the first time the view loads.
- Other plugins' workspace row badges only render in the default sidebar view.

## Development

```bash
npm install
npm run typecheck
npm test
paseo plugin install "$PWD"          # once, from this directory
paseo plugin reload workspace-relations
```

After a reload, reload the app window to pick up client changes.
