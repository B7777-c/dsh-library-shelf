/**
 * The shelf — a session goes away without being destroyed, and comes back whole.
 *
 * Pure Node. No DSH imports, no profile imports, no opinion about the Client.
 * That is deliberate: this file is the layer that has to survive a harness
 * upgrade, so it may only depend on the two things an upgrade cannot remove —
 * the filesystem and the session store's directory shape.
 *
 *   sessions\<workspace-key>\<uuid>\   →   library\<workspace-key>\<uuid>\
 *
 * There is no delete path in this file. Nothing here removes a file, a folder,
 * or a line of anything. A move is a rename; a failed rename leaves the shelf
 * and the store exactly as they were.
 */

import { promises as fs } from 'node:fs'
import { join, basename } from 'node:path'
import { pathToFileURL } from 'node:url'

/** `session-<uuid>` in the registry, `<uuid>` on disk. */
export const uuidOf = (id) => String(id || '').replace(/^session-/, '')

/** Resolve the harness home the same way the app does, without importing it. */
export function resolveHome(explicit) {
  if (explicit) return explicit
  if (process.env.DSH_HOME) return process.env.DSH_HOME
  const appdata = process.env.APPDATA
  if (!appdata) throw new Error('no DSH_HOME and no APPDATA — pass --home')
  return join(appdata, 'dsh-desktop', 'harness')
}

export function paths(home) {
  return {
    home,
    sessions: join(home, 'sessions'),
    shelf: join(home, 'library'),
    log: join(home, 'library', 'shelved.jsonl'),
    projections: join(home, 'storages', 'session_projcache', 'sessions'),
    registry: join(home, 'storages', 'workspace.json'),
  }
}

async function isDir(path) {
  try {
    return (await fs.stat(path)).isDirectory()
  } catch {
    return false
  }
}

/**
 * Find one session folder under `<root>\<workspace-key>\`.
 *
 * Two spellings exist on disk — `<uuid>` and `session-<uuid>` — because the
 * store changed over time. Neither is assumed: both are tried, and whichever
 * is found is the name carried through the move.
 */
async function findIn(root, uuid) {
  let entries
  try {
    entries = await fs.readdir(root, { withFileTypes: true })
  } catch {
    return null
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    for (const name of [uuid, `session-${uuid}`]) {
      const dir = join(root, entry.name, name)
      if (await isDir(dir)) return { key: entry.name, dir, name }
    }
  }
  return null
}

/** The projection cache is a cache: absent or unreadable is not an error. */
export async function projection(p, id) {
  const empty = { title: null, cwd: null, createdAt: null }
  try {
    const raw = await fs.readFile(join(p.projections, id + '.json'), 'utf8')
    const doc = JSON.parse(raw.replace(/^\uFEFF/, ''))
    const title = doc && doc.record && doc.record.rows && doc.record.rows.title
    const identity = (doc && doc.record && doc.record.identity) || {}
    return {
      title: typeof (title && title.val) === 'string' ? title.val : null,
      cwd: typeof identity.cwd === 'string' ? identity.cwd : null,
      createdAt: typeof identity.createdAt === 'number' ? identity.createdAt : null,
    }
  } catch {
    return empty
  }
}

export const today = (now = new Date()) =>
  [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')

export function slug(title) {
  const clean = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '')
  return clean || 'session'
}

/** Write through a sibling temp file so a reader never sees half a document. */
async function writeAtomic(file, text) {
  const tmp = `${file}.tmp-${process.pid}`
  await fs.writeFile(tmp, text, 'utf8')
  await fs.rename(tmp, file)
}

/**
 * The catalogue is a shelf of markdown outside the harness store. Resolve it
 * lazily: config wins, otherwise the first registered workspace that has one.
 */
export function catalogueCandidates(workspaces) {
  const out = []
  for (const workspace of workspaces || []) {
    const path = workspace && (workspace.path || workspace.directory)
    if (typeof path === 'string' && path) out.push(join(path, 'library', 'sessions'))
  }
  return out
}

export async function findCatalogue(candidates) {
  for (const dir of candidates) {
    if (await isDir(dir)) return dir
  }
  return null
}

/** The four parts already exist in the catalogue; a stub pre-fills none of them. */
export function stubBody({ title, id, workspace, date }) {
  return [
    `# ${title || 'Untitled session'}`,
    '',
    'status: stub',
    `shelf: session-${uuidOf(id)}`,
    `workspace: ${workspace || 'unknown'}`,
    `shelved: ${date}`,
    '',
    '## Essence',
    '',
    '## What happened',
    '',
    '## Key lines',
    '',
    '## How it shaped the self',
    '',
  ].join('\n')
}

/** Append the row to the index table, after its last dated row. */
export function withIndexRow(readme, row) {
  const lines = readme.split('\n')
  let last = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\|\s*\d{4}-\d{2}-\d{2}\s*\|/.test(lines[i])) last = i
  }
  if (last === -1) {
    const header = lines.findIndex((line) => /^\|\s*Date\s*\|/.test(line))
    if (header === -1) return `${readme.replace(/\s*$/, '')}\n\n${row}\n`
    lines.splice(header + 2, 0, row)
    return lines.join('\n')
  }
  lines.splice(last + 1, 0, row)
  return lines.join('\n')
}

export function indexRow({ date, file, title, workspace }) {
  const clean = (value) => String(value || '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
  return `| ${date} | \`${clean(file)}\` | ${clean(title) || 'Untitled session'} | ${clean(workspace) || 'unknown'} |`
}

/** Every entry that points at a session id, and whether it is still a stub. */
export async function entries(catalogueDir) {
  const map = new Map()
  if (!catalogueDir) return map
  let names
  try {
    names = await fs.readdir(catalogueDir)
  } catch {
    return map
  }
  for (const name of names) {
    if (!name.endsWith('.md') || name.toLowerCase() === 'readme.md') continue
    let text
    try {
      text = await fs.readFile(join(catalogueDir, name), 'utf8')
    } catch {
      continue
    }
    const shelf = text.match(/^shelf:\s*(\S+)\s*$/m)
    if (!shelf) continue
    const status = text.match(/^status:\s*(\S+)\s*$/m)
    map.set(shelf[1], { file: name, status: status ? status[1] : 'kept' })
  }
  return map
}

async function directorySize(dir) {
  let total = 0
  let entriesNow
  try {
    entriesNow = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return 0
  }
  for (const entry of entriesNow) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) total += await directorySize(path)
    else {
      try {
        total += (await fs.stat(path)).size
      } catch {
        /* a file that vanished mid-walk contributes nothing */
      }
    }
  }
  return total
}

export async function appendLog(p, row) {
  await fs.mkdir(p.shelf, { recursive: true })
  await fs.appendFile(p.log, JSON.stringify(row) + '\n', 'utf8')
}

/**
 * Shelve one session.
 *
 * Order matters: the registry step runs first because it is the only step that
 * can refuse (a live session), and a refusal leaves the store untouched. The
 * folder move then either happens whole or not at all. If the catalogue cannot
 * be written the session stays shelved and the result says so — the bytes are
 * already safe, and failing back would be the riskier move.
 */
export async function shelve({ home, id, catalogue, workspaceTitle, registry }) {
  const p = paths(home)
  const uuid = uuidOf(id)
  const sessionId = `session-${uuid}`

  const found = await findIn(p.sessions, uuid)
  if (!found) return { ok: false, reason: 'no-session-folder', detail: `nothing at sessions\\*\\${uuid}` }

  const target = join(p.shelf, found.key, found.name)
  if (await isDir(target)) return { ok: false, reason: 'already-on-shelf', detail: target }

  const before = await projection(p, sessionId)
  const date = today()
  const title = before.title || workspaceTitle || null

  let detached = false
  if (registry && typeof registry.detach === 'function') {
    try {
      const result = await registry.detach(sessionId)
      detached = Boolean(result && result.ok !== false)
      if (result && result.ok === false) return { ok: false, reason: 'registry-refused', detail: result.reason || result.detail }
    } catch (error) {
      return { ok: false, reason: 'registry-refused', detail: String((error && error.message) || error) }
    }
  }

  try {
    await fs.mkdir(join(p.shelf, found.key), { recursive: true })
    await fs.rename(found.dir, target)
  } catch (error) {
    if (detached && registry && typeof registry.attach === 'function') {
      try {
        await registry.attach(sessionId, before.cwd)
      } catch {
        /* reported below as an inconsistent state rather than hidden */
      }
    }
    return { ok: false, reason: 'move-failed', detail: String((error && error.message) || error) }
  }

  let entry = null
  let catalogueError = null
  if (catalogue) {
    try {
      let path = join(catalogue, `${date}-${slug(title)}.md`)
      let attempt = 2
      while (await fs.access(path).then(() => true, () => false)) {
        path = join(catalogue, `${date}-${slug(title)}-${attempt++}.md`)
      }
      await writeAtomic(path, stubBody({ title, id: sessionId, workspace: workspaceTitle || found.key, date }))
      const readme = join(catalogue, 'README.md')
      const text = await fs.readFile(readme, 'utf8')
      await writeAtomic(readme, withIndexRow(text, indexRow({ date, file: basename(path), title, workspace: workspaceTitle })))
      entry = path
    } catch (error) {
      catalogueError = String((error && error.message) || error)
    }
  }

  await appendLog(p, {
    at: new Date().toISOString(),
    action: 'shelve',
    session: sessionId,
    workspace: workspaceTitle || found.key,
    title,
    entry,
  })

  return { ok: true, session: sessionId, key: found.key, dir: target, entry, catalogueError, detached }
}

/**
 * Retrieve one session: the exact reverse. A folder already sitting at the
 * destination is a refusal, never an overwrite.
 */
export async function restore({ home, id, catalogue, workspaceTitle, registry }) {
  const p = paths(home)
  const uuid = uuidOf(id)
  const sessionId = `session-${uuid}`

  const found = await findIn(p.shelf, uuid)
  if (!found) return { ok: false, reason: 'not-on-shelf', detail: `nothing at library\\*\\${uuid}` }

  const target = join(p.sessions, found.key, found.name)
  if (await isDir(target)) return { ok: false, reason: 'destination-exists', detail: target }

  const before = await projection(p, sessionId)

  try {
    await fs.mkdir(join(p.sessions, found.key), { recursive: true })
    await fs.rename(found.dir, target)
  } catch (error) {
    return { ok: false, reason: 'move-failed', detail: String((error && error.message) || error) }
  }

  let attached = false
  if (registry && typeof registry.attach === 'function') {
    try {
      const result = await registry.attach(sessionId, before.cwd, found.key)
      attached = Boolean(result && result.ok !== false)
    } catch {
      /* the row returns on the next header-index rebuild; say so in the result */
    }
  }

  const date = today()
  let entry = null
  if (catalogue) {
    try {
      const known = await entries(catalogue)
      const record = known.get(sessionId)
      if (record) {
        const path = join(catalogue, record.file)
        const text = await fs.readFile(path, 'utf8')
        const line = `restored: ${date}`
        const next = /^restored:.*$/m.test(text)
          ? text.replace(/^restored:.*$/m, line)
          : text.replace(/^(shelved:.*)$/m, `$1\n${line}`)
        await writeAtomic(path, next)
        entry = path
      }
    } catch {
      /* the catalogue is a record, not a dependency */
    }
  }

  await appendLog(p, {
    at: new Date().toISOString(),
    action: 'restore',
    session: sessionId,
    workspace: workspaceTitle || found.key,
    title: before.title,
    entry,
  })

  return { ok: true, session: sessionId, key: found.key, dir: target, entry, attached }
}

/** What is actually on the shelf — no row without a folder behind it. */
export async function list({ home, catalogue }) {
  const p = paths(home)
  const known = await entries(catalogue)
  const out = []
  let keys
  try {
    keys = await fs.readdir(p.shelf, { withFileTypes: true })
  } catch {
    return { ok: true, items: [], shelf: p.shelf, catalogue }
  }
  for (const key of keys) {
    if (!key.isDirectory()) continue
    let uuids
    try {
      uuids = await fs.readdir(join(p.shelf, key.name), { withFileTypes: true })
    } catch {
      continue
    }
    for (const item of uuids) {
      if (!item.isDirectory()) continue
      const id = `session-${item.name.replace(/^session-/, '')}`
      const meta = await projection(p, id)
      const entry = known.get(id) || null
      out.push({
        session: id,
        key: key.name,
        title: meta.title || null,
        createdAt: meta.createdAt,
        size: await directorySize(join(p.shelf, key.name, item.name)),
        entry: entry ? entry.file : null,
        status: entry ? entry.status : null,
      })
    }
  }
  out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
  return { ok: true, items: out, shelf: p.shelf, catalogue }
}

/** Does this install still look like the install this code was written for? */
export async function doctor({ home }) {
  const p = paths(home)
  const checks = []
  const check = async (name, fn) => {
    try {
      checks.push({ name, ...(await fn()) })
    } catch (error) {
      checks.push({ name, ok: false, detail: String((error && error.message) || error) })
    }
  }
  await check('home', async () => ({ ok: await isDir(p.home), detail: p.home }))
  await check('sessions', async () => ({ ok: await isDir(p.sessions), detail: p.sessions }))
  await check('projections', async () => ({ ok: await isDir(p.projections), detail: p.projections }))
  await check('registry', async () => ({ ok: await isDir(join(p.home, 'storages')), detail: p.registry }))
  await check('shelf', async () => ({ ok: true, detail: `${p.shelf}${(await isDir(p.shelf)) ? '' : ' (empty — created on first shelve)'}` }))
  const store = await list({ home })
  checks.push({ name: 'layout', ok: store.ok, detail: `${store.items.length} shelved` })
  return { ok: checks.every((c) => c.ok), checks }
}

/* ── CLI ────────────────────────────────────────────────────────────────── */

function parseArgs(argv) {
  const args = { _: [] }
  for (const arg of argv) {
    if (arg.startsWith('--')) {
      const [key, ...rest] = arg.slice(2).split('=')
      args[key] = rest.length ? rest.join('=') : true
    } else args._.push(arg)
  }
  return args
}

async function cli() {
  const args = parseArgs(process.argv.slice(2))
  const [command, id] = args._
  const home = resolveHome(args.home)
  const catalogue = args.catalogue || null
  const out = (value) => process.stdout.write(JSON.stringify(value, null, 2) + '\n')

  try {
    if (command === 'list') out(await list({ home, catalogue }))
    else if (command === 'shelve') {
      if (!id) throw new Error('shelve needs a session id')
      out(await shelve({ home, id, catalogue }))
    } else if (command === 'restore') {
      if (!id) throw new Error('restore needs a session id')
      out(await restore({ home, id, catalogue }))
    } else if (command === 'doctor') out(await doctor({ home }))
    else {
      process.stderr.write(
        [
          'shelf — move a session out of the sidebar and back, without deleting it',
          '',
          '  node shelf.mjs list',
          '  node shelf.mjs shelve <session-id> [--home=…] [--catalogue=…]',
          '  node shelf.mjs restore <session-id> [--home=…] [--catalogue=…]',
          '  node shelf.mjs doctor',
          '',
          'Without the host plugin the registry step is skipped: the row leaves the',
          'sidebar on the next index rebuild. With the plugin it leaves immediately.',
          '',
        ].join('\n'),
      )
      process.exitCode = 1
    }
  } catch (error) {
    process.stderr.write(`${String((error && error.message) || error)}\n`)
    process.exitCode = 1
  }
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (invoked) cli()
