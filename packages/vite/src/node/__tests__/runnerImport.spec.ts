import { resolve } from 'node:path'
import { loadConfigFromFile } from 'vite'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { slash } from '../../shared/utils'
import { runnerImport } from '../ssr/runnerImport'

// eslint-disable-next-line n/no-unsupported-features/node-builtins
const isTypeStrippingSupported = !!process.features.typescript

describe('importing files using inlined environment', () => {
  const fixture = (name: string) =>
    resolve(import.meta.dirname, './fixtures/runner-import', name)

  test('importing a basic file works', async () => {
    const { module } = await runnerImport<
      typeof import('./fixtures/runner-import/basic')
    >(fixture('basic'))
    expect(module.test).toStrictEqual({
      field: true,
    })
  })

  test("cannot import cjs, 'runnerImport' doesn't support CJS syntax at all", async () => {
    await expect(() =>
      runnerImport<typeof import('./fixtures/runner-import/basic')>(
        fixture('cjs.js'),
      ),
    ).rejects.toThrow('module is not defined')
  })

  test('can import vite config', async () => {
    const { module, dependencies } = await runnerImport<
      typeof import('./fixtures/runner-import/vite.config')
    >(fixture('vite.config'))
    expect(module.default).toStrictEqual({
      root: './test',
      plugins: [
        {
          name: 'test',
        },
      ],
    })
    expect(dependencies).toStrictEqual([slash(fixture('plugin.ts'))])
  })

  test('can import vite config that imports a TS external module', async () => {
    const { module, dependencies } = await runnerImport<
      typeof import('./fixtures/runner-import/vite.config.outside-pkg-import.mjs')
    >(fixture('vite.config.outside-pkg-import.mts'))

    expect(module.default.__injected).toBe(true)
    expect(dependencies).toStrictEqual([
      slash(resolve(import.meta.dirname, './packages/parent/index.ts')),
    ])

    // confirm that it fails with a bundle approach
    if (!isTypeStrippingSupported) {
      await expect(async () => {
        const root = resolve(import.meta.dirname, './fixtures/runner-import')
        await loadConfigFromFile(
          { mode: 'production', command: 'serve' },
          resolve(root, './vite.config.outside-pkg-import.mts'),
          root,
          'silent',
        )
      }).rejects.toThrow('Unknown file extension ".ts"')
    }
  })

  test('dynamic import', async () => {
    const { module } = await runnerImport<any>(fixture('dynamic-import.ts'))
    await expect(() => module.default()).rejects.toMatchInlineSnapshot(
      `[Error: Vite module runner has been closed.]`,
    )
    // const dep = await module.default();
    // expect(dep.default).toMatchInlineSnapshot(`"ok"`)
  })

  describe('process.env.NODE_ENV', () => {
    afterEach(() => {
      vi.unstubAllEnvs()
    })

    for (const nodeEnv of [undefined, '', 'production']) {
      test(`keeps ${JSON.stringify(nodeEnv)} after importing`, async () => {
        vi.stubEnv('NODE_ENV', nodeEnv)
        await runnerImport(fixture('basic'))
        expect(process.env.NODE_ENV).toBe(nodeEnv)
      })
    }

    test('stays unset when the import fails', async () => {
      vi.stubEnv('NODE_ENV', undefined)
      await expect(runnerImport(fixture('cjs.js'))).rejects.toThrow(
        'module is not defined',
      )
      expect(process.env.NODE_ENV).toBeUndefined()
    })

    test('is "development" while the module is evaluated', async () => {
      vi.stubEnv('NODE_ENV', undefined)
      const { module } = await runnerImport<
        typeof import('./fixtures/runner-import/node-env')
      >(fixture('node-env'))
      expect(module.nodeEnv).toBe('development')
    })

    test('keeps the value set by the imported module', async () => {
      vi.stubEnv('NODE_ENV', undefined)
      await runnerImport(fixture('set-node-env'))
      expect(process.env.NODE_ENV).toBe('production')
    })
  })
})
