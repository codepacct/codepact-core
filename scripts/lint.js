import { readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { spawnSync } from "node:child_process"

const roots = ["bin", "src", "test", "scripts"]

function javascriptFiles(directory) {
	const files = []
	for (const entry of readdirSync(directory)) {
		const path = join(directory, entry)
		if (statSync(path).isDirectory()) {
			files.push(...javascriptFiles(path))
		} else if (entry.endsWith(".js")) {
			files.push(path)
		}
	}
	return files
}

const files = roots.flatMap(javascriptFiles)
let failed = false

for (const file of files.sort()) {
	const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" })
	if (result.status !== 0) {
		failed = true
		process.stderr.write(result.stdout)
		process.stderr.write(result.stderr)
	}
}

if (failed) process.exit(1)
console.log(`Lint passed (${files.length} JavaScript files checked).`)
