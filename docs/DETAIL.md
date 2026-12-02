# Library

A place to shelve a session instead of deleting it, and take it back any time.

## What it does

A session is a folder in the harness store: `sessions\<workspace-key>\<session>\`.
Shelving moves that folder to `library\<workspace-key>\<session>\` beside it — the
same bytes, never rewritten, never re-compressed — and the workspace stops
accounting for the session, so its row leaves the sidebar without a restart.

Restoring is the exact reverse: the folder moves back and the workspace accounts
for the session again, with its full history and its place.

## What it writes

| Where | What |
|---|---|
| `library\<workspace-key>\<uuid>\` | the session folder, moved whole |
| `library\shelved.jsonl` | one line per move: `at`, `action`, `session`, `workspace`, `title`, `entry` |
| `<catalogue>\YYYY-MM-DD-<slug>.md` | a stub entry: `status: stub`, `shelf:`, `workspace:`, `shelved:`, and the four empty parts |
| `<catalogue>\README.md` | one row appended to the index table |
| the entry, on restore | one `restored:` line; the entry keeps its place |

The catalogue is `library\sessions` under a registered workspace, or the
`catalogueDir` the row's config names. The plugin writes markdown and never
commits.

## Where it appears

- the shelf icon on a session row — shelve it
- **Library** at the sidebar foot — what is shelved, with Restore
- `POST /api/library?action=list|shelve|restore&id=<session-id>`

## What it deliberately does not do

There is no delete path in this plugin — not disabled, absent. No file, folder,
or line is removed anywhere in the code. The words *archive* and *delete* do not
appear in the UI, the log, or the result objects.

## Surviving an upgrade

The shelf is the layer that must outlive the UI:

- `shelf.mjs` imports nothing from DSH — only `node:fs` and `node:path`. It is
  runnable on its own: `node shelf.mjs list | shelve <id> | restore <id> | doctor`.
- Every DSH service is fetched optionally. A missing `workspaceRegistry` does not
  stop the plugin from loading; it stops it from moving the row, and says so.
- The manifest declares no `engines.dsh` range and no `@deepseek-ai/*` import, so
  an upgrade neither blocks the install nor fails the module load.
- The three seats are additive slots — the row's hover action, the sidebar foot,
  and the frame overlay. If a release moves them, the buttons need a re-point; the
  shelf, the catalogue and the log do not.

Run `node shelf.mjs doctor` after a major upgrade. It checks the store layout and
reports what it cannot see, instead of guessing.

## Limits

- A live session is refused (`live-session`): its folder is still being written.
- A session that already has a folder at the destination is refused, never
  overwritten.
- Without the host half, the CLI still moves folders and writes the catalogue; the
  sidebar row leaves on the next index rebuild rather than immediately.
