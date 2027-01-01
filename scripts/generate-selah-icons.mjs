// Generate the open-book sunrise mark. Install @resvg/resvg-js in the design tools environment.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { Resvg } = createRequire(import.meta.url)('@resvg/resvg-js');
const paper = 'M12 10Q7 6 1.5 7V18Q7 17 12 21Q17 17 22.5 18V7Q17 6 12 10Z';
const spine = 'M12 10V21M4 11Q7 11 9 13M4 14Q7 14 9 16M20 11Q17 11 15 13M20 14Q17 14 15 16';
const sun = 'M7 6A5.2 5.2 0 0 1 17 6Q14 6.5 12 8Q10 6.5 7 6';
function source(background, mono = false, scale = 0.68) {
  const bg = background ? '<rect width="32" height="32" fill="#0C1020"/>' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 32 32">
 ${bg}<g transform="translate(16 16) scale(${scale}) translate(-12 -11)">
 <path fill="${mono ? 'white' : '#819CFF'}" d="${sun}"/>
 <path fill="${mono ? 'white' : '#E2EBFF'}" d="${paper}"/>
 ${mono ? '' : `<path d="${spine}" fill="none" stroke="#0C1020" stroke-width="1.1" stroke-linecap="round"/>`}
 </g></svg>`;
}
const dest = (file) => new URL('../assets/' + file, import.meta.url);
function png(file, svg, size = 1024) {
  const art = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render();
  writeFileSync(dest(file), art.asPng());
}
const mark = source(true, false, 0.94);
writeFileSync(dest('images/selah-bible-icon.svg'), mark);
png('images/icon.png', mark);
png('images/adaptive-icon.png', source(false, false, 0.82));
png('images/adaptive-icon-monochrome.png', source(false, true, 0.82));
png('images/splash-icon.png', source(false, false, 0.86));
png('favicon.png', mark, 64);
