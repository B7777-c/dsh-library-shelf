/**
 * Host half of the Library.
 *
 * Two jobs: keep the shelf honest against the registry (the sidebar's row
 * disappears because the workspace stops accounting for the session, not
 * because anything was deleted), and answer one JSON route the Client half
 * calls. Every DSH service is optional on purpose — when a service is missing
 * this plugin degrades to the filesystem, it does not fail to load.
 */
import * as shelf from './shelf.mjs'

export const inject = ['webServer']

const ROUTE = '/api/library'

function registryOf(ctx) {
  let registry
  try {
    registry = ctx.get('workspaceRegistry')
  } catch {
    return null
  }
  if (!registry || typeof registry.list !== 'function') return null

  const workspaces = () => {
    try {
      return registry.list() || []
    } catch {
      return []
    }
  }

  return {
    workspaces,
    async detach(sessionId) {
      const owner = workspaces().find((workspace) => (workspace.sessionIds || []).includes(sessionId))
      if (!owner) return { ok: true, note: 'not-accounted' }
      if (typeof owner.detachSession !== 'function') return { ok: false, reason: 'detach-unavailable' }
      await owner.detachSession(sessionId)
      return { ok: true }
    },
    async attach(sessionId, cwd) {
      let owner = null
      if (cwd && typeof registry.resolveByPath === 'function') {
        try {
          owner = await registry.resolveByPath(cwd)
        } catch {
          owner = null
        }
      }
      if (!owner && cwd) owner = workspaces().find((workspace) => workspace.path === cwd) || null
      if (!owner) return { ok: true, note: 'no-workspace' }
      if (typeof owner.attachSession !== 'function') return { ok: false, reason: 'attach-unavailable' }
      await owner.attachSession(sessionId)
      return { ok: true }
    },
  }
}

function workspaceTitleOf(registry, sessionId) {
  if (!registry) return null
  for (const workspace of registry.workspaces()) {
    if ((workspace.sessionIds || []).includes(sessionId)) return workspace.title || null
  }
  return null
}

async function catalogueFor(ctx, registry, config) {
  if (config && config.catalogueDir) return config.catalogueDir
  try {
    return await shelf.findCatalogue(shelf.catalogueCandidates(registry ? registry.workspaces() : []))
  } catch {
    return null
  }
}

function json(response, status, body) {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  })
  response.end(payload)
}

export function apply(ctx, config = {}) {
  const home = shelf.resolveHome(config.home || null)

  const serve = async (request, response) => {
    let url
    try {
      url = new URL(request.url, 'http://127.0.0.1')
    } catch {
      return json(response, 400, { ok: false, reason: 'bad-request' })
    }
    const action = url.searchParams.get('action') || 'list'
    const id = url.searchParams.get('id') || ''

    try {
      const registry = registryOf(ctx)

      if (action === 'list') {
        const catalogue = await catalogueFor(ctx, registry, config)
        return json(response, 200, await shelf.list({ home, catalogue }))
      }

      if (!id) return json(response, 400, { ok: false, reason: 'missing-id' })

      if (action === 'shelve') {
        const agents = (() => {
          try {
            return ctx.get('agents')
          } catch {
            return null
          }
        })()
        if (agents && typeof agents.get === 'function' && agents.get(id)) {
          return json(response, 409, { ok: false, reason: 'live-session' })
        }
        const catalogue = await catalogueFor(ctx, registry, config)
        const result = await shelf.shelve({
          home,
          id,
          catalogue,
          workspaceTitle: workspaceTitleOf(registry, id),
          registry,
        })
        return json(response, result.ok ? 200 : 409, result)
      }

      if (action === 'restore') {
        const catalogue = await catalogueFor(ctx, registry, config)
        const result = await shelf.restore({
          home,
          id,
          catalogue,
          workspaceTitle: workspaceTitleOf(registry, id),
          registry,
        })
        return json(response, result.ok ? 200 : 409, result)
      }

      return json(response, 400, { ok: false, reason: 'unknown-action' })
    } catch (error) {
      return json(response, 500, {
        ok: false,
        reason: 'unexpected',
        detail: String((error && error.message) || error),
      })
    }
  }

  ctx.effect(() => {
    const dispose = ctx.webServer.register({ kind: 'exact', path: ROUTE, handler: serve })
    return () => dispose()
  })
}
