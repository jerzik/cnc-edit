// nastaví ikonu a informace o verzi v CNC Edit.exe (bez wine) – použití: node setexe.js exe ico verze
const fs = require('fs'); const ResEdit = require('resedit');
const [exePath, icoPath, ver] = process.argv.slice(2);
const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exe);
const ico = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const gid = groups.length ? groups[0].id : 1, glang = groups.length ? groups[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, gid, glang, ico.icons.map(i => i.data));
const vis = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
const vi = vis[0] || ResEdit.Resource.VersionInfo.createEmpty();
const [a, b, c] = ver.split('.').map(Number);
vi.setFileVersion(a, b, c, 0, 1033); vi.setProductVersion(a, b, c, 0, 1033);
const langs = vi.getAllLanguagesForStringValues(); const lang = langs[0] || { lang: 1033, codepage: 1200 };
vi.setStringValues(lang, { ProductName: 'CNC Edit', FileDescription: 'CNC Edit', CompanyName: 'jerzik.cz', LegalCopyright: 'jerzik.cz', OriginalFilename: 'CNC Edit.exe', InternalName: 'CNC Edit', FileVersion: ver, ProductVersion: ver });
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('exe: ikona a verze ' + ver + ' nastaveny');
