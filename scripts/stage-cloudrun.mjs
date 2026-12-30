import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.resolve(rootDir, process.argv[2] ?? 'deploy-cloudrun')

function run(cmd, args) {
  execFileSync(cmd, args, {
    cwd: rootDir,
    stdio: 'inherit',
  })
}

/**
 * Flatten pnpm symlinked node_modules into plain real directories (zero symlinks)
 * so zip/tar uploaders such as Cloud Run Starter Tier (--no-build --run-upload)
 * never break workspace or .pnpm relative symlinks.
 */
function dereferenceNodeModules(nodeModulesDir) {
  const flatDir = `${nodeModulesDir}.__flat__`
  fs.rmSync(flatDir, { recursive: true, force: true })
  fs.mkdirSync(flatDir, { recursive: true })

  for (const entry of fs.readdirSync(nodeModulesDir, { withFileTypes: true })) {
    if (entry.name === '.pnpm' || entry.name === '.modules.yaml' || entry.name === '.bin') {
      continue
    }
    const srcPath = path.join(nodeModulesDir, entry.name)
    const dstPath = path.join(flatDir, entry.name)

    if (entry.name.startsWith('@') && entry.isDirectory()) {
      fs.mkdirSync(dstPath, { recursive: true })
      for (const scoped of fs.readdirSync(srcPath, { withFileTypes: true })) {
        const scopedSrc = fs.realpathSync(path.join(srcPath, scoped.name))
        const scopedDst = path.join(dstPath, scoped.name)
        fs.cpSync(scopedSrc, scopedDst, { recursive: true, dereference: true })
      }
    } else {
      const resolvedSrc = fs.realpathSync(srcPath)
      fs.cpSync(resolvedSrc, dstPath, { recursive: true, dereference: true })
    }
  }

  fs.rmSync(nodeModulesDir, { recursive: true, force: true })
  fs.renameSync(flatDir, nodeModulesDir)
}

console.log(`[stage:cloudrun] Building workspace packages in ${rootDir}...`)
run('pnpm', ['build'])

fs.rmSync(outDir, { recursive: true, force: true })
console.log(`[stage:cloudrun] Deploying production @ireport/server bundle to ${outDir}...`)
run('pnpm', ['--filter', '@ireport/server', '--prod', 'deploy', '--legacy', outDir])

dereferenceNodeModules(path.join(outDir, 'node_modules'))

const webDistSrc = path.join(rootDir, 'apps', 'web', 'dist')
const webDistDest = path.join(outDir, 'web-dist')
if (!fs.existsSync(path.join(webDistSrc, 'index.html'))) {
  throw new Error(`Missing built web bundle at ${webDistSrc}`)
}
fs.cpSync(webDistSrc, webDistDest, { recursive: true })

// Ensure self-contained startup files for Cloud Run Starter Tier (--no-build --base-image=nodejs24)
fs.writeFileSync(path.join(outDir, 'Procfile'), 'web: node dist/index.js\n', 'utf8')
fs.writeFileSync(
  path.join(outDir, '.gcloudignore'),
  [
    '.git/',
    '.env',
    '.env.*',
    '.local-ledger/',
    '.local-ledger-*/',
    '*.log',
    '.DS_Store',
    'src/',
    'tsconfig*.json',
    'vitest.config.ts',
    '',
  ].join('\n'),
  'utf8',
)

console.log(`[stage:cloudrun] Ready (zero-symlink bundle)! Deploy from: ${outDir}`)
