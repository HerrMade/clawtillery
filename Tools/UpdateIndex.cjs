'use strict';
// Maintainer tool. Run after publishing the signed Win64 asset.
// Generates only the fallback list for the game. It never authenticates, uploads or commits.
const fs = require('node:fs'), path = require('node:path');
const {createHash} = require('node:crypto');
const root = path.join(__dirname, '..');
const R = require('../runtime/Release.cjs');
async function releaseIndex(directory, digest) {
  const id = path.basename(directory);
  const local = R.readLocal(path.join(directory, 'Clawtillery'));
  if (!local || local.release !== id) throw Error('A signed package matching the build folder is required.');
  const version = fs.readFileSync(path.join(root, 'Config', 'DefaultGame.ini'),'utf8').match(/^ProjectVersion=(\d+\.\d+\.\d+)\s*$/m)?.[1];
  if (!version) throw Error('Missing version');
  const name = 'Clawtillery-Win64.zip', zip = path.join(directory, name);
  const size = fs.statSync(zip).size;
  if (!size || size > 2147483648) throw Error('File size outside of the supported range.');
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(zip)) hash.update(chunk);
  const checked = 'sha256:' + hash.digest('hex');
  if (checked !== String(digest).toLowerCase()) throw Error('The published digest and the local package must match.');
  const tag = 'v' + version + '-' + id;
  return [{tag_name:tag, draft:false, assets:[{name, state:'uploaded', size, digest:checked}]}];
}
if (require.main === module) (async()=>{
  if(process.argv.length!==4) throw Error('Usage: node Tools/UpdateIndex.cjs Dist/YYYYMMDD-hhmmss sha256:<GitHub asset digest>');
  const data = await releaseIndex(path.resolve(process.argv[2]),process.argv[3]);
  const folder = path.join(root,'updates'), file = path.join(folder, 'windows.json');
  if (fs.existsSync(file)) {
    const prev = JSON.parse(fs.readFileSync(file, 'utf8'))[0]?.tag_name;
    if (!prev || prev.slice(-15) > data[0].tag_name.slice(-15)) throw Error('Refusing to replace a newer release.');
  }
  fs.mkdirSync(folder,{recursive:true});
  fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');
  console.log(data[0].tag_name);
})().catch(err=>{console.error(err.message);process.exitCode=1;});
module.exports = {releaseIndex};
