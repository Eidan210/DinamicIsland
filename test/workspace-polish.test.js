'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');

function load(file, mocks, extra = {}) {
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, '..', 'main', file), 'utf8');
  const wrapper = vm.runInNewContext(`(function(require,module,exports){${source}\n})`, { process, console: { warn() {} }, setTimeout, clearTimeout, URL, Buffer, ...extra });
  wrapper(name => Object.hasOwn(mocks, name) ? mocks[name] : require(name.startsWith('./') ? path.join(__dirname,'../main',name) : name), module, module.exports);
  return module.exports;
}

function setup(initial = [], packaged = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-workspace-test-'));
  const legacy = path.join(root, packaged ? 'resources/config' : 'config', 'links.json');
  fs.mkdirSync(path.dirname(legacy), { recursive: true });
  fs.writeFileSync(legacy, typeof initial === 'string' ? initial : JSON.stringify(initial));
  const userData = path.join(root, 'user-data');
  const calls = [], helper = {};
  let failWrite = false;
  const mocks = {
    electron: { app: { isPackaged: packaged, getPath: () => userData }, shell: { openExternal: async url => { calls.push(['open',url]); }, openPath: async () => '' }, clipboard: { writeText: text => calls.push(['copy',text]) } },
    './state': { ROOT_DIR: root, PAGES: ['home','music','ai','focus','clipboard','note'], state: { settings: { clipboard: true } } },
    './notices': { addNotice() {}, clearNotice() {} },
    './bridge': { sendToRenderer: (...args) => calls.push(args) },
    './link-logos': { findLogos: list => list.map(() => null) },
    './helper': { getHelperStatus: () => 'ok', onHelperMessage: (name, fn) => { helper[name]=fn; }, onHelperStatus() {}, sendToHelper() {} },
    'node:fs': { ...fs, renameSync: (...args) => { if(failWrite)throw new Error('write denied');return fs.renameSync(...args); } },
  };
  const config = load('config.js', mocks, { process: { ...process, resourcesPath: path.join(root,'resources') } });
  mocks['./config'] = config;
  const links = load('links.js', mocks); links.loadLinks();
  return { root, legacy, userData, links, calls, helper, mocks, failWrite: value => { failWrite=value; } };
}

test('añadir un enlace lo valida, lo guarda y publica metadatos para Focus y Home', () => {
  const env = setup();
  const result = env.links.saveLink('', { name:'Mi sitio', url:'example.com/trabajo', color:'#abc' });
  assert.equal(result.ok,true);
  assert.equal(result.links[0].host,'example.com');
  assert.equal(result.links[0].color,'#aabbcc');
  assert.match(result.links[0].id,/^[a-f\d]{20}$/);
  assert.equal(result.links[0].url,undefined);
  assert.equal(JSON.parse(fs.readFileSync(env.legacy,'utf8'))[0].url,'https://example.com/trabajo');
  assert.equal(env.calls.at(-1)[0],'links:changed');
  const details = env.links.getLinkDetails(result.links[0].id);
  assert.equal(details.url,'https://example.com/trabajo');
});

test('editar y quitar preserva enlaces locales, campos propios y entradas ajenas', () => {
  const initial = [{name:'Carpeta',path:'C:\\Proyectos',initial:'P',icon:false},null,{name:'Docs',url:'https://docs.example.com/',icon:'github',custom:'conservar'}];
  const env=setup(initial), id=env.links.getLinksForRenderer()[1].id;
  const edited=env.links.saveLink(id,{name:'Documentación',url:'https://docs.example.com/nuevo',color:''});
  assert.equal(edited.ok,true);
  const stored=JSON.parse(fs.readFileSync(env.legacy,'utf8'));
  assert.deepEqual(stored[0],initial[0]);assert.equal(stored[1],null);assert.equal(stored[2].custom,'conservar');assert.equal(stored[2].icon,'github');
  const localId=env.links.getLinksForRenderer()[0].id;
  assert.equal(env.links.getLinkDetails(localId).local,true);
  assert.equal(env.links.saveLink(localId,{name:'Mis proyectos',url:'C:\\Proyectos',color:''}).ok,true);
  assert.equal(env.links.removeLink(env.links.getLinksForRenderer()[0].id).ok,true);
  assert.equal(JSON.parse(fs.readFileSync(env.legacy,'utf8')).length,2);
  assert.equal(env.links.getLinksForRenderer().length,1);
});

test('rechaza protocolos no admitidos, duplicados y nombres vacíos sin escribir', () => {
  const env=setup([{name:'Sitio',url:'https://example.com/'}]);
  const original=fs.readFileSync(env.legacy,'utf8');
  for(const url of ['javascript:alert(1)','file:///C:/Windows','https://user:secret@example.com','https://']){
    assert.equal(env.links.saveLink('',{name:'Prueba',url}).error,'invalid-url');
  }
  assert.equal(env.links.saveLink('',{name:'Duplicado',url:'example.com'}).error,'duplicate');
  assert.equal(env.links.saveLink('',{name:' ',url:'https://otra.example'}).error,'invalid-name');
  assert.equal(fs.readFileSync(env.legacy,'utf8'),original);
});

test('un archivo roto, una escritura fallida o una edición obsoleta conserva los datos', () => {
  const broken=setup('{ no es JSON');
  assert.equal(broken.links.saveLink('',{name:'Nuevo',url:'https://example.com'}).error,'invalid-file');
  assert.equal(fs.readFileSync(broken.legacy,'utf8'),'{ no es JSON');
  const env=setup([{name:'Original',url:'https://example.com'}]);
  const original=fs.readFileSync(env.legacy,'utf8'), id=env.links.getLinksForRenderer()[0].id;
  env.failWrite(true);
  assert.equal(env.links.saveLink('',{name:'Nuevo',url:'https://otra.example.com'}).error,'write');
  assert.equal(fs.readFileSync(env.legacy,'utf8'),original);
  assert.equal(env.calls.length,0);
  env.failWrite(false);
  fs.writeFileSync(env.legacy,JSON.stringify([{name:'Editado desde fuera',url:'https://example.com'}]));
  assert.equal(env.links.saveLink(id,{name:'Obsoleto',url:'https://example.com'}).error,'not-found');
  assert.equal(JSON.parse(fs.readFileSync(env.legacy,'utf8'))[0].name,'Editado desde fuera');
});

test('la aplicación empaquetada guarda los enlaces en el perfil del usuario', () => {
  const env=setup([{name:'Base',url:'https://example.com/'}],true);
  const original=fs.readFileSync(env.legacy,'utf8');
  assert.equal(env.links.saveLink('',{name:'Personal',url:'https://personal.example/'}).ok,true);
  assert.equal(fs.readFileSync(env.legacy,'utf8'),original);
  assert.equal(JSON.parse(fs.readFileSync(path.join(env.userData,'links.json'),'utf8')).length,2);
  env.links.loadLinks();assert.equal(env.links.getLinksForRenderer().length,2);
});

test('la vista previa del portapapeles devuelve el texto completo solo al pedirlo', () => {
  const env=setup();
  const clipboard=load('clipboard.js',env.mocks);
  const text='Texto largo '.repeat(300);
  env.helper.clipboard({text,source:'Editor'});
  const item=clipboard.getClipboardState().items[0];
  assert.equal(item.preview.length,1500);
  assert.equal(clipboard.readClip(item.id).text,text);
  assert.equal(env.calls.filter(call=>call[0]==='copy').length,0);
  clipboard.removeClip(item.id);assert.equal(clipboard.readClip(item.id),null);
});

test('las herramientas de notas aplican formato a la selección y a líneas vacías', async () => {
  const source=fs.readFileSync(path.join(__dirname,'../renderer/modules/note-format.js'),'utf8');
  const {noteFormatEdit}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
  const bold=noteFormatEdit('Una idea',4,8,'bold');
  assert.equal(bold.replacement,'**idea**');assert.equal(bold.selectionStart,6);assert.equal(bold.selectionEnd,10);
  const list=noteFormatEdit('uno\ndos',0,7,'check');assert.equal(list.replacement,'- [ ] uno\n- [ ] dos');
  const remove=noteFormatEdit('- uno\n- dos',0,11,'list');assert.equal(remove.replacement,'uno\ndos');
  const first=noteFormatEdit('\nsegunda',0,0,'heading');assert.equal(first.start,0);assert.equal(first.replacement,'# ');
  assert.equal(noteFormatEdit('a\nb',0,3,'code').replacement,'```\na\nb\n```');
});
