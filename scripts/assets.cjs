const fs=require('fs');
const copy=(a,b)=>fs.copyFileSync(a,'static/'+b);
copy('web/ghost.svg','ghost.svg');
copy('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2','inter.woff2');
copy('node_modules/@fontsource-variable/inter/LICENSE','inter-license.txt');
copy('node_modules/tesseract.js/dist/worker.min.js','worker.min.js');
copy('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz','eng.traineddata.gz');
for(const file of fs.readdirSync('node_modules/tesseract.js-core')){
  if(file.endsWith('-lstm.wasm.js'))copy('node_modules/tesseract.js-core/'+file,file);
}
