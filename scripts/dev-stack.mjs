/**
 * Runs `scripts/dev-stack.sh` from an npm script on every platform.
 *
 * On macOS and Linux `./scripts/dev-stack.sh` is enough. On Windows it is not,
 * twice over: npm runs scripts through cmd.exe, which cannot execute a shell
 * script, and a bare `bash` there is as often WSL's launcher in System32 as it
 * is Git Bash — and WSL sees neither this checkout's Docker context nor the
 * Supabase CLI on the Windows PATH. So on Windows this finds Git's own bash
 * and nothing else.
 */
import { spawnSync, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dev-stack.sh')

function gitBash() {
  const roots = []
  try {
    // `…/Git/mingw64/libexec/git-core` → `…/Git`
    const execPath = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim()
    roots.push(path.resolve(execPath, '..', '..', '..'))
  } catch {
    /* git is not on PATH — fall through to the usual install locations */
  }
  for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')]) {
    if (base) roots.push(path.join(base, 'Git'))
  }
  for (const root of roots) {
    const bash = path.join(root, 'bin', 'bash.exe')
    if (existsSync(bash)) return bash
  }
  console.error('Git Bash was not found. Install Git for Windows — https://git-scm.com/download/win')
  process.exit(1)
}

const bash = process.platform === 'win32' ? gitBash() : 'bash'
const result = spawnSync(bash, [script, ...process.argv.slice(2)], { stdio: 'inherit' })
if (result.error) {
  console.error(result.error.message)
  process.exit(1)
}
process.exit(result.status ?? 1)
