import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

test('抽獎器更新後離線重開使用未轉址的頁面，保留其他快取', async () => {
  const origin = 'https://example.test'
  const handlers = {}
  const entries = new Map()
  const names = new Set(['dasheng-lottery-old', 'other'])
  const lifecycle = []
  const self = {
    location: { origin },
    addEventListener: (name, handler) => { handlers[name] = handler },
    skipWaiting: () => lifecycle.push('skip'),
    clients: { claim: () => lifecycle.push('claim') },
  }
  const caches = {
    keys: async () => [...names],
    delete: async (name) => names.delete(name),
    async open(name) {
      names.add(name)
      return {
        async addAll([entry, ...assets]) {
          assert.equal(entry.url, origin + '/lottery')
          assert.equal(entry.redirect, 'error')
          assert.ok(assets.includes('assets/app.js'))
          entries.set(new URL(entry.url).pathname, 'offline html')
          lifecycle.push('cached')
        },
        match: async (key) => entries.get(key),
      }
    },
  }
  runInNewContext(readFileSync('src/lottery-sw.js', 'utf8'), {
    self, caches, files: ['assets/app.js'], URL, Request,
    fetch: () => assert.fail('離線時不應連線'),
  })
  let pending
  const waitUntil = (promise) => { pending = promise }
  handlers.install({ waitUntil })
  await pending
  handlers.activate({ waitUntil })
  await pending
  assert.deepEqual(lifecycle, ['cached', 'skip', 'claim'])
  assert.deepEqual([...names], ['other', 'dasheng-lottery-v2-assets/app.js,lottery-example.csv'])
  for (const path of ['/lottery', '/lottery?from=home']) {
    pending = undefined
    handlers.fetch({ request: new Request(origin + path), respondWith: waitUntil })
    assert.equal(await pending, 'offline html')
  }
})
