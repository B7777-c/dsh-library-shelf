# Will it run on your install?

Short answer: on a DSH where plugins load and the session store looks like the one this was built against, yes. Everything below is what that sentence means, and what to change when one part does not hold.

Run this first. It reads, it does not write:

```bash
node shelf.mjs doctor
```

It prints every path it looks for and whether it found it. If a line is `false`, the section it belongs to is the one to read.

## What it needs

| # | Condition | If it is missing |
|---|---|---|
| 1 | A DSH that loads plugin bundles (`dsh.bundle` in `package.json`), 0.2.x web or Desktop | Nothing installs. The CLI half still works on its own. |
| 2 | A resolvable harness home: `home` in the row config, else `DSH_HOME`, else `%APPDATA%\dsh-desktop\harness` | The plugin reports the failure instead of guessing. See [Choosing the home](#choosing-the-home). |
| 3 | The store shape: `sessions/<workspace-key>/<session>/session*.jsonl.zstd`, `storages/workspace.json`, `storages/session_projcache/sessions/<id>.json` | `doctor` names the missing path. A resting session cannot be found; nothing is moved. |
| 4 | The `workspaceRegistry` service with `detachSession` / `attachSession` | The folder still moves and the catalogue is still written; the row leaves the sidebar on the next index rebuild instead of immediately. |
| 5 | The three UI seats: `sidebar.workspaces.session.row.action`, `sidebar.footer.action`, `shell.overlay` | No buttons. The HTTP route and the CLI still do the work. |
| 6 | Write access to the home and to the catalogue folder | The move is refused before anything is renamed. |

Nothing else. No build step, no dependencies, no network calls, no telemetry.

## Choosing the home

The default is the Windows shape, because that is where it was built. Anywhere else, say where the home is — one setting, in the row's `config`:

```yaml
config:
  home: /Users/you/.dsh-desktop/harness
```

or set `DSH_HOME` in the environment the harness runs in. `node shelf.mjs list --home=…` does the same for the CLI.

The store's *internal* spelling is never assumed: session folders are found as either `<uuid>` or `session-<uuid>`, workspace keys are whatever the directory is called, and the Windows `\` separators are built with `node:path`, so a POSIX home works.

## Choosing the catalogue (or having none)

The catalogue is markdown on disk, outside the harness store. By default the plugin uses the first registered workspace that has a `library/sessions` directory. Point it anywhere:

```yaml
config:
  catalogueDir: /Users/you/notes/library/sessions
```

What it expects of that folder:

- `README.md` with an index table. A row is appended after the last `| YYYY-MM-DD | …` line; with no table, after the header row; with neither, at the end of the file.
- Entries it writes are `<YYYY-MM-DD>-<slug>.md`, with a `shelf: session-<id>` line. On restore it adds a `restored: <date>` line to whatever entry carries that id.

Set `catalogueDir` to a folder that already exists and is writable; if the plugin cannot resolve one it still shelves, tells you in the panel, and writes no entry. To shelve with no catalogue at all, use the CLI without `--catalogue` — that path never writes entries, at the cost of the row leaving on the next index rebuild rather than immediately.

## Adapting when the harness moves

| Symptom | What to change |
|---|---|
| A release renames or moves the UI seats | `client.js`, one array at the bottom: the three slot names and their ids. The host half, the catalogue and the log are untouched. |
| `detachSession` is gone or renamed | The plugin degrades by itself: the move still happens, the row leaves on the next rebuild. Update `registryOf` in `index.js` when the new call is known. |
| The store moves | `doctor` says which path vanished; `paths()` in `shelf.mjs` is the only place that spells it. |
| Sessions stop being found | The folder naming changed. `findIn` in `shelf.mjs` tries both known spellings; add the third. |

None of these require touching the catalogue format or the log, which is the point of keeping the engine free of harness imports.

## What it refuses, on purpose

| Result | Meaning |
|---|---|
| `live-session` | The session's log is still being written. Shelving it would move a file out from under the app. |
| `destination-exists` | Something is already at the target path. It is never overwritten. |
| `no-session-folder` | No folder for that id under any workspace key — usually a session that was never written to disk, or a store it cannot read. |
| `already-on-shelf` | The session is already in `library/`. |

Every refusal names itself in the result and the panel shows it; nothing is silently skipped.

## Two things worth knowing before you shelve

1. Shelving takes a session out of workspace accounting. That is what makes the row leave. Restoring puts it back by the session's own `cwd`; if no workspace owns that directory any more, the folder still returns and the row arrives on the next index rebuild.
2. A shelved session is a session the app cannot open — that is the same trade the built-in archive makes. The difference is that the bytes are out of the live store and an entry points back at them.
