import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const modules = join(root, 'node_modules');
const committedOutput = resolve(root, '..', 'PrKanban.Backend', 'wwwroot', 'assets');
const check = process.argv.includes('--check');
const temporaryOutput = check ? await mkdtemp(join(tmpdir(), 'prkanban-assets-')) : null;
const output = temporaryOutput ?? committedOutput;
const fontAwesome = join(modules, '@fortawesome', 'fontawesome-free');

try {
    await mkdir(output, { recursive: true });
    execFileSync(process.execPath, [
        join(modules, 'tailwindcss', 'lib', 'cli.js'),
        '--input', join(root, 'tailwind.css'),
        '--config', join(root, 'tailwind.config.cjs'),
        '--output', join(output, 'tailwind.css'),
        '--minify'
    ], { cwd: root, stdio: 'inherit' });

    await mkdir(join(output, 'fontawesome', 'css'), { recursive: true });
    await mkdir(join(output, 'fontawesome', 'webfonts'), { recursive: true });
    await copyFile(join(fontAwesome, 'css', 'all.min.css'), join(output, 'fontawesome', 'css', 'all.min.css'));
    for (const name of await readdir(join(fontAwesome, 'webfonts'))) {
        await copyFile(join(fontAwesome, 'webfonts', name), join(output, 'fontawesome', 'webfonts', name));
    }
    await copyFile(join(fontAwesome, 'LICENSE.txt'), join(output, 'fontawesome', 'LICENSE.txt'));

    for (const [source, target] of [
        [join(modules, 'tailwindcss', 'LICENSE'), 'tailwind.LICENSE'],
        [join(modules, 'jspdf', 'dist', 'jspdf.umd.min.js'), 'jspdf.umd.min.js'],
        [join(modules, 'jspdf', 'LICENSE'), 'jspdf.LICENSE'],
        [join(modules, 'jspdf-autotable', 'dist', 'jspdf.plugin.autotable.min.js'), 'jspdf.plugin.autotable.min.js'],
        [join(modules, 'jspdf-autotable', 'LICENSE.txt'), 'jspdf-autotable.LICENSE']
    ]) {
        await copyFile(source, join(output, target));
    }

    if (check) {
        async function filesIn(directory, prefix = '') {
            const files = [];
            for (const entry of await readdir(directory, { withFileTypes: true })) {
                const name = join(prefix, entry.name);
                if (entry.isDirectory()) files.push(...await filesIn(join(directory, entry.name), name));
                else if (entry.isFile()) files.push(name);
                else throw new Error(`Unexpected asset entry: ${name}`);
            }
            return files.sort();
        }

        const expected = await filesIn(output);
        const actual = await filesIn(committedOutput);
        if (JSON.stringify(expected) !== JSON.stringify(actual))
            throw new Error('Generated asset file list differs from wwwroot/assets. Run npm run build.');
        for (const name of expected) {
            if (!(await readFile(join(output, name))).equals(await readFile(join(committedOutput, name))))
                throw new Error(`Generated asset differs: ${name}. Run npm run build.`);
        }
        console.log(`Verified ${expected.length} reproducible frontend assets.`);
    }
} finally {
    if (temporaryOutput) await rm(temporaryOutput, { recursive: true, force: true });
}
