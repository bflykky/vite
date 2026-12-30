import fs from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { handleHMRUpdate } from '../hmr'
import { type ServerOptions, createServer } from '../index'

async function testRestartDuringHotUpdate(serverOptions: ServerOptions = {}) {
  let hookCalls = 0
  const server = await createServer({
    configFile: false,
    root: import.meta.dirname,
    logLevel: 'silent',
    server: {
      middlewareMode: true,
      ws: false,
      ...serverOptions,
    },
    plugins: [
      {
        name: 'restart-during-hot-update',
        async hotUpdate() {
          if (hookCalls++ === 0) {
            await server.restart()
            throw new Error('hot update interrupted by restart')
          }
        },
      },
    ],
  })
  onTestFinished(async () => {
    await server.close()
  })

  await expect(
    handleHMRUpdate(
      'update',
      path.join(import.meta.dirname, 'fixture.js'),
      server,
    ),
  ).resolves.toBeUndefined()
}

test('cancels HMR when the server restarts during a hot update', async () => {
  await testRestartDuringHotUpdate()
})

test('does not schedule stale HMR with a custom environment handler', async () => {
  let hotUpdateEnvironmentsCalls = 0
  await testRestartDuringHotUpdate({
    async hotUpdateEnvironments(server, hmr) {
      hotUpdateEnvironmentsCalls++
      await Promise.all(Object.values(server.environments).map(hmr))
    },
  })
  expect(hotUpdateEnvironmentsCalls).toBe(0)
})

describe('html entry in an import cycle', () => {
  const root = path.join(import.meta.dirname, 'fixtures/html-entry-cycle')

  async function getHmrPayloadTypes(changedFile: string) {
    const server = await createServer({
      configFile: false,
      root,
      logLevel: 'silent',
      server: { middlewareMode: true, ws: false },
    })
    onTestFinished(() => server.close())

    const html = await fs.readFile(path.join(root, 'index.html'), 'utf-8')
    await server.transformIndexHtml('/index.html', html)
    const { client } = server.environments
    for (const file of await fs.readdir(root)) {
      if (file.endsWith('.js')) await client.transformRequest(`/${file}`)
    }

    const send = vi.spyOn(client.hot, 'send')
    await handleHMRUpdate('update', path.join(root, changedFile), server)
    return send.mock.calls.map(([payload]) =>
      typeof payload === 'string' ? payload : payload.type,
    )
  }

  test('reloads the page when no module accepts the update', async () => {
    expect(await getHmrPayloadTypes('dep.js')).toStrictEqual(['full-reload'])
  })

  test('reloads the page when the update passes through the entry', async () => {
    expect(await getHmrPayloadTypes('entry-with-view.js')).toStrictEqual([
      'full-reload',
    ])
  })

  test('hot updates when a module accepts it before reaching the entry', async () => {
    expect(await getHmrPayloadTypes('label.js')).toStrictEqual(['update'])
  })
})
