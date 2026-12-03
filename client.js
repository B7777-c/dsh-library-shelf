/**
 * Client half of the Library.
 *
 * Three seats, all additive: a hover action on a session row (shelve), a
 * button at the sidebar foot, and one panel in the frame overlay. No shipped
 * UI is replaced, and nothing here assumes a prop this version does not pass —
 * a seat that changes shape costs a re-point, not the shelf.
 */
window.__ModuleLoader__.load({
  id: '@local/library-shelf',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect } = React

    const ENDPOINT = '/api/library'

    /* One module-level flag, so the foot button and the panel agree. */
    const flags = { open: false }
    const listeners = new Set()
    const notify = () => listeners.forEach((fn) => fn())
    function useFlags() {
      const [, bump] = useState(0)
      useEffect(() => {
        const fn = () => bump((n) => n + 1)
        listeners.add(fn)
        return () => listeners.delete(fn)
      }, [])
      return flags
    }

    async function call(action, id) {
      const query = new URLSearchParams({ action })
      if (id) query.set('id', id)
      const response = await fetch(`${ENDPOINT}?${query}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      })
      const body = await response.json().catch(() => ({ ok: false, reason: `http ${response.status}` }))
      if (!response.ok || body.ok === false) {
        const error = new Error(body.reason || body.detail || `http ${response.status}`)
        error.detail = body.detail || null
        throw error
      }
      return body
    }

    const bytes = (n) => {
      if (!n) return '—'
      if (n < 1024) return `${n} B`
      if (n < 1024 * 1024) return `${Math.round(n / 102.4) / 10} KB`
      return `${Math.round(n / 104857.6) / 10} MB`
    }
    const day = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : '—')

    function Icon({ size }) {
      return h(
        'svg',
        {
          width: size || 14,
          height: size || 14,
          viewBox: '0 0 16 16',
          fill: 'none',
          'aria-hidden': true,
          style: { display: 'block' },
        },
        h('path', {
          d: 'M3 2.5h7.5A1.5 1.5 0 0 1 12 4v9.5H4.5A1.5 1.5 0 0 1 3 12V2.5Z',
          stroke: 'currentColor',
          strokeWidth: 1.3,
          strokeLinejoin: 'round',
        }),
        h('path', { d: 'M5 5.5h4M5 8h4', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }),
      )
    }

    const CSS = `
.ls-row-action{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;
  border:0;background:transparent;border-radius:5px;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:0}
.ls-row-action:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.ls-row-action[disabled]{opacity:.45;cursor:default}
.ls-row-action[data-failed]{color:var(--dsw-alias-state-error-primary)}
.ls-foot{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:28px;padding:0 12px;
  border:0;border-radius:999px;cursor:pointer;flex:0 0 auto;white-space:nowrap;max-width:none;
  font:inherit;font-size:12.5px;font-weight:600;letter-spacing:.01em;
  color:#fffaf0;background:linear-gradient(180deg,#eab75f 0%,#e8b45c 62%,#e2ab51 100%);
  box-shadow:0 0 0 1px rgba(255,214,150,.22),0 2px 10px rgba(232,180,92,.3),0 0 20px rgba(232,180,92,.25);
  transition:filter .12s ease,box-shadow .12s ease}
.ls-foot:hover{filter:brightness(1.06);color:#fffaf0;
  box-shadow:0 0 0 1px rgba(255,222,168,.36),0 3px 14px rgba(232,180,92,.42),0 0 24px rgba(232,180,92,.34)}
.ls-foot:active{filter:brightness(.97)}
.ls-foot[data-open]{background:linear-gradient(180deg,#f0c06c 0%,#eebc63 62%,#e7b157 100%);color:#fffaf0}
.ls-scrim{position:fixed;inset:0;background:rgba(0,0,0,.28);z-index:2147483000}
.ls-panel{position:fixed;top:14px;right:14px;bottom:14px;width:min(420px,calc(100vw - 28px));z-index:2147483001;
  display:flex;flex-direction:column;background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);
  border:1px solid var(--dsw-alias-border-l1);border-radius:12px;
  box-shadow:0 18px 48px rgba(0,0,0,.32);overflow:hidden;font-size:13px}
.ls-head{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.ls-head h2{margin:0;font-size:13px;font-weight:600;letter-spacing:.01em}
.ls-count{margin-left:auto;color:var(--dsw-alias-label-secondary);font-size:12px;font-variant-numeric:tabular-nums}
.ls-close{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font-size:17px;line-height:1;
  cursor:pointer;padding:2px 4px;border-radius:5px}
.ls-close:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.ls-body{flex:1;overflow:auto;padding:6px}
.ls-empty{padding:26px 14px;color:var(--dsw-alias-label-secondary);text-align:center;line-height:1.5}
.ls-item{display:flex;gap:10px;align-items:flex-start;padding:9px 8px;border-radius:8px}
.ls-item:hover{background:var(--dsw-alias-bg-layer-2)}
.ls-main{min-width:0;flex:1}
.ls-title{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ls-meta{color:var(--dsw-alias-label-secondary);font-size:11.5px;margin-top:3px;
  font-variant-numeric:tabular-nums;display:flex;gap:8px;flex-wrap:wrap}
.ls-tag{border:1px solid var(--dsw-alias-border-l1);border-radius:999px;padding:0 6px;font-size:10.5px}
.ls-tag[data-stub]{border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-state-warn-primary)}
.ls-restore{border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-primary);
  border-radius:6px;padding:3px 9px;font:inherit;font-size:11.5px;cursor:pointer;white-space:nowrap}
.ls-restore:hover{background:var(--dsw-alias-bg-layer-2)}
.ls-restore[disabled]{opacity:.45;cursor:default}
.ls-error{margin:6px 8px;padding:8px 10px;border-radius:8px;font-size:12px;line-height:1.45;
  color:var(--dsw-alias-state-error-primary);border:1px solid var(--dsw-alias-state-error-primary)}
.ls-note{padding:0 14px 12px;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.45}
`

    /** Hover strip action: shelve this row. Kept, never deleted. */
    function ShelveButton(props) {
      const sessionId = props && props.sessionId
      const title = (props && props.displayTitle) || ''
      const [busy, setBusy] = useState(false)
      const [failed, setFailed] = useState(null)
      if (!sessionId) return null
      const shelve = async (event) => {
        if (event && event.preventDefault) event.preventDefault()
        setBusy(true)
        setFailed(null)
        try {
          await call('shelve', sessionId)
          notify()
        } catch (error) {
          setFailed(String((error && error.message) || error))
        } finally {
          setBusy(false)
        }
      }
      return h(
        'button',
        {
          type: 'button',
          className: 'ls-row-action',
          'data-failed': failed ? '' : undefined,
          disabled: busy,
          title: failed
            ? `Shelf refused it: ${failed}`
            : `Shelve${title ? ` “${title}”` : ''} — kept, not deleted`,
          'aria-label': 'Shelve session',
          onClick: shelve,
        },
        h(Icon, { size: 13 }),
      )
    }

    function FootButton() {
      const flagsNow = useFlags()
      return h(
        'button',
        {
          type: 'button',
          className: 'ls-foot',
          'data-open': flagsNow.open ? '' : undefined,
          title: 'Library — shelved sessions, kept',
          onClick: () => {
            flags.open = !flags.open
            notify()
          },
        },
        h(Icon, { size: 14 }),
        h('span', null, 'Library'),
      )
    }

    function Panel() {
      const flagsNow = useFlags()
      const [data, setData] = useState(null)
      const [error, setError] = useState(null)
      const [busyId, setBusyId] = useState(null)

      const load = async () => {
        try {
          const body = await call('list')
          setData(body)
          setError(body.catalogue ? null : 'no catalogue resolved — shelving still works, entries will not')
        } catch (failure) {
          setError(String((failure && failure.message) || failure))
        }
      }

      useEffect(() => {
        if (!flagsNow.open) return undefined
        let alive = true
        const run = async () => {
          try {
            const body = await call('list')
            if (!alive) return
            setData(body)
            setError(body.catalogue ? null : 'no catalogue resolved — shelving still works, entries will not')
          } catch (failure) {
            if (alive) setError(String((failure && failure.message) || failure))
          }
        }
        run()
        const onKey = (event) => {
          if (event.key === 'Escape') {
            flags.open = false
            notify()
          }
        }
        document.addEventListener('keydown', onKey)
        return () => {
          alive = false
          document.removeEventListener('keydown', onKey)
        }
      }, [flagsNow.open])

      if (!flagsNow.open) return null

      const close = () => {
        flags.open = false
        notify()
      }

      const restore = async (session) => {
        setBusyId(session)
        setError(null)
        try {
          await call('restore', session)
          await load()
        } catch (failure) {
          setError(String((failure && failure.message) || failure))
        } finally {
          setBusyId(null)
        }
      }

      const items = (data && data.items) || []

      return h(
        React.Fragment,
        null,
        h('div', { className: 'ls-scrim', onClick: close }),
        h(
          'div',
          { className: 'ls-panel', role: 'dialog', 'aria-label': 'Library' },
          h(
            'div',
            { className: 'ls-head' },
            h(Icon, { size: 15 }),
            h('h2', null, 'Library'),
            h('span', { className: 'ls-count' }, `${items.length} shelved`),
            h('button', { type: 'button', className: 'ls-close', onClick: close, title: 'Close' }, '\u00d7'),
          ),
          h(
            'div',
            { className: 'ls-body' },
            error ? h('div', { className: 'ls-error' }, error) : null,
            !error && data && items.length === 0
              ? h(
                  'div',
                  { className: 'ls-empty' },
                  'Nothing on the shelf.',
                  h('br'),
                  'Use the shelf icon on any session row.',
                )
              : null,
            items.map((item) =>
              h(
                'div',
                { className: 'ls-item', key: item.session },
                h(
                  'div',
                  { className: 'ls-main' },
                  h('div', { className: 'ls-title', title: item.title || item.session }, item.title || 'Untitled session'),
                  h(
                    'div',
                    { className: 'ls-meta' },
                    h('span', null, day(item.createdAt)),
                    h('span', null, bytes(item.size)),
                    item.status
                      ? h('span', { className: 'ls-tag', 'data-stub': item.status === 'stub' ? '' : undefined }, item.status)
                      : h('span', { className: 'ls-tag' }, 'no entry'),
                  ),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'ls-restore',
                    disabled: busyId === item.session,
                    onClick: () => restore(item.session),
                  },
                  busyId === item.session ? 'Restoring…' : 'Restore',
                ),
              ),
            ),
          ),
          h(
            'div',
            { className: 'ls-note' },
            data && data.shelf ? `Store ${data.shelf}` : '',
            data && data.catalogue ? ` · catalogue ${data.catalogue}` : '',
          ),
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        // One stylesheet for the whole plugin, mounted while the plugin is
        // loaded. Rendering it inside the panel was a bug: the foot button and
        // the row action then fell back to the browser's default button chrome
        // whenever the panel was closed.
        if (typeof ctx.effect === 'function') {
          ctx.effect(() => {
            const sheet = document.createElement('style')
            sheet.setAttribute('data-library-shelf', '')
            sheet.textContent = CSS
            document.head.appendChild(sheet)
            return () => sheet.remove()
          })
        } else {
          // Older client contexts: mount for the page's lifetime rather than
          // render an unstyled default button.
          const sheet = document.createElement('style')
          sheet.setAttribute('data-library-shelf', '')
          sheet.textContent = CSS
          document.head.appendChild(sheet)
        }
        const seats = [
          ['shell.overlay', { name: 'shell.overlay', id: 'library-panel', order: 900 }, Panel],
          ['sidebar.footer.action', { name: 'sidebar.footer.action', id: 'library-open', order: 10 }, FootButton],
          [
            'sidebar.workspaces.session.row.action',
            { name: 'sidebar.workspaces.session.row.action', id: 'library-shelve', order: 150 },
            ShelveButton,
          ],
        ]
        for (const [slot, options, component] of seats) {
          ctx.slots.inject(slot, () => ctx.slots.register(options, component))
        }
      },
    }
  },
})
