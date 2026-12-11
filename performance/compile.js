import {createHash} from 'node:crypto';
import {copyFile, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join, resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {rollup} from 'rollup';

const frontend = fileURLToPath(new URL('../desk/', import.meta.url));
export const destination = fileURLToPath(new URL('../dist/', import.meta.url));
const signature = bytes => createHash('sha256').update(bytes).digest('hex');

export async function compile(target = destination) {
  const bundle = await rollup({input: join(frontend, 'main.js')});
  const manifest = {};
  try {
    for (const mode of ['single', 'split']) {
      const dir = join(target, mode);
      await rm(dir, {recursive: true, force: true});
      await mkdir(dir, {recursive: true});
      const result = await bundle.write({
        format: 'es', dir, inlineDynamicImports: mode === 'single',
        entryFileNames: 'main.js', chunkFileNames: 'parts/[name]-[hash].js',
      });
      for (const item of ['index.html', 'sheet.css']) await copyFile(join(frontend, item), join(dir, item));
      manifest[mode] = result.output.filter(item => item.type === 'chunk').map(item => ({
        file: item.fileName, source: item.facadeModuleId?.split('/').at(-1),
        actual: Buffer.byteLength(item.code), compressed: gzipSync(item.code).length,
        signature: signature(item.code), entry: item.isEntry, lazy: item.isDynamicEntry,
        direct: item.imports, dynamic: item.dynamicImports,
      }));
    }
  } finally {
    await bundle.close();
  }
  await writeFile(join(target, 'profile.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

export async function verifyBundle(target = destination) {
  const profile = JSON.parse(await readFile(join(target, 'profile.json'), 'utf8'));
  for (const mode of ['single', 'split']) {
    for (const chunk of profile[mode]) {
      if (!/^(?:parts\/)?[\w-]+\.js$/u.test(chunk.file)) throw new Error('构建文件名无效');
      const data = await readFile(join(target, mode, chunk.file));
      if (data.length !== chunk.actual || signature(data) !== chunk.signature) {
        throw new Error('构建字节与清单不符 ' + chunk.file);
      }
    }
  }
  return profile;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const [mode, chunks] of Object.entries(await compile())) {
    console.log(JSON.stringify({
      mode, scripts: chunks.length, actual: chunks.reduce((n, c) => n + c.actual, 0),
      compressed: chunks.reduce((n, c) => n + c.compressed, 0),
    }));
  }
}
