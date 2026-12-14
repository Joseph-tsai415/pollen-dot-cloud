// Joins the three source files into one page: index.html
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
const core = read('core.js'), app = read('app.js');
if (core.includes('</script') || app.includes('</script')) throw new Error('A source file contains a closing script tag');
const html = read('page.src.html').replace('/*__CORE__*/', () => core).replace('/*__APP__*/', () => app);
fs.writeFileSync(path.join(__dirname, 'index.html'), html);
console.log('Built index.html,', html.length, 'bytes');
