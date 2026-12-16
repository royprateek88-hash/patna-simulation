import { AVATARS, HERO } from '../src/core/avatar-roster.js';
import { packReflections } from './assets/pack-reflections.mjs';
import { packGolghar } from './assets/pack-golghar.mjs';
import { packCards } from './assets/pack-cards.mjs';
import { packBoxes } from './assets/pack-boxes.mjs';
import { execFileSync } from 'node:child_process';
import { CARS } from '../src/core/car-roster.js';
// Build the playable static site in a fresh directory. Never touches the
// maintenance site, deployment configuration or original asset files.
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { motionPack, packCast, packModels, publish } from './assets/pack-cast.mjs';

if (!process.argv[2]) throw Error('Usage: node tools/build-game.mjs <new-directory>');
const out = resolve(process.argv[2]);
mkdirSync(out);
for (const file of ['src','lib','assets','LICENSE','CREDITS.md','THIRD_PARTY_NOTICES.md','apple-touch-icon.png',
  'icon.svg','icon-192.png','icon-512.png','manifest.webmanifest','og-image.jpg']) {
  cpSync(file, join(out,file), {recursive:true, filter:p=>!p.endsWith('.DS_Store')});
}
const people = join(out,'assets/pedestrians'), animations = join(out,'assets/anims');
const models = join(out, 'assets/models'), crowd = join(models, 'crowd');
const avatarIds = [...new Set([...AVATARS, HERO.name])].sort();
const delivery = {
  traffic: publish(models,'traffic',packModels(models,['traffic'])),
  avatars: publish(crowd,'avatars',packModels(crowd,avatarIds)),
  reflections: packReflections(join(out,'assets/hdri')),
  golghar: packGolghar(join(out,'assets/models/landmarks')),
  cards: await packCards(join(out,'assets/tex')),
  boxes: packBoxes(join(out,'assets/osm/city/buildings')),
  pedestrians: packCast(people),
  adults: packCast(join(people,'adults')),
  crowd: publish(animations, 'crowd', motionPack(join(animations,'crowd-motion.bin.gz'), [...new Set([...AVATARS, HERO.body])])),
};
const cars = join(out, 'assets/models/cars');
delivery.cars = [];
for (let i = 0; i < CARS.length; i += 6) {
  const ids = CARS.slice(i, i + 6);
  delivery.cars.push({ ids, pack: publish(cars, 'fleet', packModels(cars, ids)) });
}
const src = join(out, 'src');
const convert = (folder, ext, format, convertFile) => {
  const base = join(out, 'assets', folder), manifest = {};
  for (const file of readdirSync(base).filter(name => name.endsWith(ext))) {
    const input = join(base, file);
    const temp = input + '.' + format;
    convertFile(input, temp);
    const hash = createHash('sha256').update(readFileSync(temp)).digest('hex').slice(0,20);
    const key = file.slice(0, -ext.length);
    const name = key + '-' + hash + '.' + format;
    renameSync(temp, join(base,name));
    manifest[format === 'flac' ? key : file] = name;
  }
  return manifest;
};
delivery.fonts = convert('fonts','.ttf','woff2',(file,dest) =>
  execFileSync('python3',['-m','fontTools.ttLib.woff2','compress','-q',file,'-o',dest]));
delivery.audio = convert('audio','.wav','flac',(file,dest) => {
  const pcm = path => execFileSync('ffmpeg',['-v','error','-i',path,'-f','s16le','-'],{maxBuffer:8*1024*1024});
  execFileSync('ffmpeg',['-v','error','-i',file,'-compression_level','12',dest]);
  if (!pcm(file).equals(pcm(dest))) throw Error('Audio round trip failed: ' + file);
});
writeFileSync(join(src,'core/delivery.js'), 'export const delivery = '+JSON.stringify(delivery)+';\n');
// Keep module paths at their original depth for relative asset/worker URLs.
const hash = createHash('sha256');
for (const file of readdirSync(src,{recursive:true,withFileTypes:true}).filter(f=>f.isFile())
  .map(f=>join(f.parentPath,f.name).slice(src.length+1)).sort()) {
  hash.update(file).update('\0').update(createHash('sha256').update(readFileSync(join(src,file))).digest());
}
const code = 'code-' + hash.digest('hex').slice(0,20);
renameSync(src,join(out,code));
writeFileSync(join(out,'index.html'),readFileSync('index.html','utf8').replaceAll('./src/', './'+code+'/'));
const immutable = 'public, max-age=31536000, immutable';
writeFileSync(join(out,'_headers'),readFileSync('_headers','utf8')+'\n/'+code+'/*\n  Cache-Control: '+immutable+'\n');
writeFileSync(join(out,'vercel.json'),JSON.stringify({headers:[
  {source:'/'+code+'/(.*)', headers:[{key:'Cache-Control',value:immutable}]},
  ...JSON.parse(readFileSync('vercel.json','utf8')).headers,
]},null,2));
console.log(code, 'built in', out);
