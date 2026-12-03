import './prepare-extensions.mjs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const assets = resolve('build/android-assets');
await rm(assets, { recursive: true, force: true });
await mkdir(assets, { recursive: true });
await cp('public', assets, { recursive: true });
await rm(resolve(assets, 'sw.js'));
await cp('src', resolve(assets, 'src'), { recursive: true });
await mkdir(resolve(assets, 'reader'), { recursive: true });
await cp('reader/source-contract.mjs', resolve(assets, 'reader/source-contract.mjs'));
await cp('build/extension-packages', resolve(assets, 'extensions'), { recursive: true });
await cp('android/extensions.lock.json', resolve(assets, 'extensions/lock.json'));

const html = (await readFile('index.html', 'utf8')).replace('<head>', '<head>\n  <script>globalThis.ZukiMangaAndroid = true;</script>');
await writeFile(resolve(assets, 'index.html'), html);
await cp('public/icons/maskable-512.png', 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png');
console.log('Bundled Android UI, source adapters and sky-blue launcher icon. No reader server configured.');
