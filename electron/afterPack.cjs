const fs = require('node:fs');
const path = require('node:path');

function parseVersionParts(versionStr) {
  const nums = String(versionStr || '1.0.10')
    .replace(/[^0-9.]/g, '')
    .split('.')
    .map((n) => Math.max(0, Math.min(65535, Number.parseInt(n, 10) || 0)));
  while (nums.length < 4) nums.push(0);
  return nums.slice(0, 4);
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') {
    return;
  }

  const appOutDir = context.appOutDir;
  const exeBase =
    (context.packager &&
      context.packager.appInfo &&
      (context.packager.appInfo.productFilename || context.packager.appInfo.productName)) ||
    'URC-WESM-Suite';

  let exePath = path.join(appOutDir, `${exeBase}.exe`);
  if (!fs.existsSync(exePath)) {
    const exeFiles = fs
      .readdirSync(appOutDir)
      .filter((f) => /\.exe$/i.test(f) && !/^unins/i.test(f));
    if (exeFiles.length === 0) {
      throw new Error(`[afterPack] Could not find target .exe in ${appOutDir}`);
    }
    exePath = path.join(appOutDir, exeFiles[0]);
  }

  const iconPath = path.join(__dirname, 'icon.ico');
  if (!fs.existsSync(iconPath)) {
    throw new Error(`[afterPack] Missing icon file at ${iconPath}`);
  }

  const pkgJson = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
  const verParts = parseVersionParts(pkgJson.version || '1.0.10');
  const verTupleStr = verParts.join('.');

  const ResEdit = await import('resedit');
  const exeBuffer = fs.readFileSync(exePath);
  const exe = ResEdit.NtExecutable.from(exeBuffer, { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(exe);

  // Replace every existing RT_ICON_GROUP (fallback to ID 1, lang 1033 if none)
  const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(iconPath));
  const iconPayloads = iconFile.icons.map((item) => item.data);
  const existingGroups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);

  if (existingGroups.length > 0) {
    for (const group of existingGroups) {
      ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
        res.entries,
        group.id,
        group.lang,
        iconPayloads
      );
    }
  } else {
    ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
      res.entries,
      1,
      1033,
      iconPayloads
    );
  }

  // Stamp Windows VersionInfo so Task Manager, File Properties, and Taskbar show URC-WESM Suite instead of Electron
  const viList = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const vi = viList.length > 0 ? viList[0] : ResEdit.Resource.VersionInfo.createEmpty();
  vi.setFileVersion(verParts[0], verParts[1], verParts[2], verParts[3], 1033);
  vi.setProductVersion(verParts[0], verParts[1], verParts[2], verParts[3], 1033);

  const langs = vi.getAvailableLanguages();
  const targetLang = langs.length > 0 ? langs[0] : { lang: 1033, codepage: 1200 };
  vi.setStringValues(targetLang, {
    CompanyName: 'URC KBFPP WESM Operations',
    FileDescription: 'URC-WESM Suite',
    FileVersion: verTupleStr,
    InternalName: 'URC-WESM Suite',
    LegalCopyright: 'Copyright © 2026 URC KBFPP WESM Operations',
    OriginalFilename: path.basename(exePath),
    ProductName: 'URC-WESM Suite',
    ProductVersion: verTupleStr,
  });
  vi.outputToResourceEntries(res.entries);

  res.outputResource(exe);
  const outBytes = Buffer.from(exe.generate());
  fs.writeFileSync(exePath, outBytes);

  console.log(`[afterPack] Embedded URC-WESM Suite icon & metadata into ${exePath}`);
};
