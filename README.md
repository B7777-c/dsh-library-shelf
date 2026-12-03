# Library — shelve a session, don't delete it

A plugin for **DeepSeek Harness**: put a session away and take it back any time. The session leaves the sidebar, its bytes leave the live store, and a record of it stays behind.

Sessions accumulate and the list only grows. The harness ships *archive*, which hides a row — but an archived session cannot be opened until it is unarchived, and nothing outside the app records that it exists. This plugin takes the other route:

- **the folder moves** out of `sessions\` into `library\`, whole and untouched,
- **the row leaves** the sidebar because the workspace stops accounting for the session,
- **a catalogue entry** is filed pointing back at the session id,
- **a log line** records the move.

Nothing is deleted. There is no delete path in the code — not disabled, absent.

## Before and after

A session list only grows. Shelving is the way back out that keeps everything.

| Before | After |
|---|---|
| ![A sidebar with two visible sessions above a "Show 63 more sessions" line](docs/shot-before.png) | ![The same sidebar with three recent sessions and the Library button at its foot](docs/shot-after.png) |
| *Sixty-three sessions below the fold.* | *Three left, and the rest on the shelf.* |

What is on the shelf — date, size, and a `stub` tag for every entry:

![The Library panel listing shelved sessions, each with a Restore button](docs/shot-shelf.png)

*Screenshots use sample session names. The interface, dates, sizes and tags are real.*

## Install

No build step, no dependencies.

```bash
git clone https://github.com/B7777-c/dsh-library-shelf.git
```

Then in DeepSeek Harness: **Plugins → Add plugin**, and point it at the cloned folder. The plugin row appears as **Library**. The sidebar gains a **Library** button at its foot, and every session row gains a shelf icon in its hover strip, beside the shipped archive and pin buttons.

## Use

| Where | What |
|---|---|
| Session row → hover strip → shelf icon | shelve that session |
| Sidebar foot → **Library** | everything on the shelf, with **Restore** |
| `POST /api/library?action=list\|shelve\|restore&id=<session-id>` | the same operations over HTTP |

Restoring puts the folder back where it was, returns the session to its workspace, and adds a `restored:` line to the entry. The entry keeps its place — restoring is another thing that happened, not a retraction.

## Where things go

Everything under the harness home (`%APPDATA%\dsh-desktop\harness` on Windows, `$DSH_HOME` elsewhere):

| Path | What |
|---|---|
| `library/<workspace-key>/<session>/` | the session folder, moved whole. Bytes are never rewritten or re-compressed. |
| `library/shelved.jsonl` | one line per move: `at`, `action`, `session`, `workspace`, `title`, `entry` |
| `<catalogue>/YYYY-MM-DD-<slug>.md` | a stub entry with `status: stub`, `shelf:`, `workspace:`, `shelved:`, and the four empty parts |
| `<catalogue>/README.md` | one row appended to the index table |

The catalogue is markdown. The plugin writes it and **never commits**.

## Configuration

| Option | Default |
|---|---|
| `catalogueDir` | the first registered workspace that has a `library/sessions` directory |

```yaml
config:
  catalogueDir: 'D:\notes\library\sessions'
```

With no catalogue the shelf still works — it just writes no entry, and the panel says so instead of pretending.

## Command line

The engine is a plain ES module with no harness imports, so it runs on its own:

```bash
node shelf.mjs list
node shelf.mjs shelve session-<id>   [--home=…] [--catalogue=…]
node shelf.mjs restore session-<id>  [--home=…] [--catalogue=…]
node shelf.mjs doctor
```

Without the plugin the registry step is skipped: the folder still moves and the catalogue still gets written, and the row leaves the sidebar on the next index rebuild rather than immediately. `doctor` reports the store layout it can see and what it cannot.

## Guarantees

- **No delete.** No `unlink`, `rmdir`, or `rm` anywhere in the engine. Restoring is the only way out of the shelf.
- **Refusal over overwrite.** A folder already at the destination stops the operation; nothing is clobbered.
- **Live sessions are refused.** A session whose log is still being written is not moved.
- **Atomic catalogue writes.** Temp file plus rename, so a reader never sees half an index.
- **Degrades, doesn't break.** Every harness service is fetched optionally. A renamed service costs the sidebar update, not the plugin's load.

## Compatibility

Built and verified against DeepSeek Harness **0.2 preview** on Windows.

The manifest declares no `engines.dsh` range and imports nothing from `@deepseek-ai/*`. The shelf, the catalogue and the log depend only on `node:fs` and the store's directory shape, so a breaking UI change costs a re-point of the three slot seats — `sidebar.workspaces.session.row.action`, `sidebar.footer.action`, `shell.overlay` — and a store change is reported by `doctor`.

Every condition it needs, and what to change when your install differs — a different harness home, no catalogue, another OS, a store that moved — is in **[docs/ADAPTING.md](docs/ADAPTING.md)**. Start with:

```bash
node shelf.mjs doctor
```

## Licence

MIT. See [LICENSE](LICENSE).
