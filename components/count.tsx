import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { systemMap } from '../lib/system-map'

/*
 * Counts that change as the org grows, read from the files that already hold
 * the facts, so a page never states a number its source has moved past. A
 * hand-typed "Fifteen decision records" was four behind within a week.
 *
 * Server-only: it reads the repo at build time (the build runs from its root).
 */
const counts = {
  // A repository is a box in the map's code lane; check-links.mjs keeps that in step with content/repositories.
  repositories: () => systemMap.nodes.filter((n) => n.lane === 'code').length,
  adrs: () =>
    (readFileSync(join(process.cwd(), 'content/architecture/adrs.mdx'), 'utf8').match(/^## ADR-\d+/gm) ?? []).length
}

export function Count({ of }: { of: keyof typeof counts }) {
  return <>{counts[of]()}</>
}
