Adds a "Relations" sidebar view: Paseo's workspace sidebar with each workspace's spawned
workspaces nested beneath it, plus richer pull request status. It also adds review details to
the default sidebar's rows.

## Relations sidebar view

Enable it from Settings > Sidebar > Sidebar view. It follows the default sidebar: workspaces grouped
by project (or by status), the same status indicators, timestamps, pull request, checks and service
details, "Show more" past seven workspaces, a Pinned section, a hover card with copyable branch and
path, a "+" on each project to start a new workspace there, and per-workspace actions (copy path or
branch, rename, pin, labels, archive) from the row's ⋮ button or a right-click. The display
preferences menu offers the same grouping, sort, title, show, host, project and label options, and
they are saved on this device.

Drag to reorder, as in the default sidebar: projects and pinned workspaces always, and the
workspaces in a project when Sort is Manual. With the mouse a drag starts once the pointer moves;
on touch, hold the row first. The order is kept on this device. On web it starts from the order the
default sidebar already has, copied once from the app's storage the first time the view loads.

A workspace with two or more agent tabs shows how many are in each state: needs input, failed,
ready to review, working, waiting, done. Sub-agents show in their parent's subagent track rather
than as tabs, so they aren't counted, and neither are background helpers. On Paseo 0.22 and later
the title line also shows the waiting count (background work and agents being waited on) and the
heartbeat count, as the default sidebar does; Display preferences > Show turns each off. Workspaces
outside any project are listed under No project.

A workspace created by another workspace's agent appears indented under that workspace, as deep as
the chain goes. Hover the parent and use its chevron to collapse them. Under Manual sort, sub-agent
workspaces reorder among their siblings, and dragging a parent moves its sub-agent workspaces with it.

You can change the nesting. A row's menu offers "Remove from parent" for a nested row, "Nest
under…" with the workspaces it can go under, and "Restore original parent" once you have changed
it. You can also drag a row onto the middle of another row to nest it there (the target is outlined
while you hover it), or between the rows of another list to move it there: between top-level rows
unnests it. Dropping between rows of its own list reorders, as before. A workspace can only nest
under another of the same project on the same host (or another without a project, on that host),
never under itself or one of its own sub-workspaces, and no deeper than eight levels; a pinned
workspace can't be nested under or moved by drag. Targets outside that rule aren't highlighted.
Dragging to nest works in every sort; under Manual sort a moved row also keeps its place beside
the row it was dropped by.

Paseo records which workspace created another and doesn't let it be changed, so your choice is
stored separately, in the workspace's metadata under the key `workspace-relations.parent`
(`{ "workspaceId": "<parent id>" }`, or `{ "workspaceId": null }` for a top-level row). It syncs
to your other devices, is deleted with the workspace, and agents can read it with
`inspect_workspace`. Restoring the original parent removes the key.

Where it differs from the default sidebar: project icons show as letter avatars, the workspace menu
has no Mark as read/unread or Open in file manager, and the project menu only has Open project
settings (web), Copy path and Refresh pull requests. Reordering here doesn't change the default sidebar's order.

## Pull request details

Rows show a draft pull request as a draft, how many approvals it has (for example "1/2" when the
repository requires reviews), and merge conflicts. The hover card also says whether it can merge.
The default sidebar gets the same draft, approval and conflict details as a row item.

Approvals come from the `gh` or `glab` CLI, run in the workspace's directory on the host, so the CLI
must be installed and signed in there. The host asks once per workspace on screen, however many rows
and cards show it: every minute by default (change it under Display preferences > Pull request
refresh, or set it to only when asked), right away when Paseo sees the pull request change, and
when you choose Refresh pull requests from a project's menu. The required approval count comes from
GitHub branch protection, which only repository admins can usually read; otherwise the number of
approvals is shown on its own. It is kept for an hour per repository and base branch, and Refresh
pull requests reads it again. Gitea and Forgejo repositories show no approval count.
