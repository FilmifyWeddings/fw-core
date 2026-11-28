const fs = require('fs');
const path = require('path');

const mode = process.argv[2]; // 'save' or 'restore'
const staticDir = path.join(__dirname, '..', '.next', 'static');
const backupRoot = path.join(__dirname, '..', '.next-chunks-backup');
const subDirs = ['chunks', 'css', 'media'];

function copyDir(src, dest, overwrite = true) {
  if (!fs.existsSync(src)) return;
  if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });

  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath, overwrite);
    } else {
      if (overwrite || !fs.existsSync(destPath)) {
        try {
          fs.copyFileSync(srcPath, destPath);
        } catch (_) {}
      }
    }
  }
}

if (mode === 'save') {
  for (const sub of subDirs) {
    const src = path.join(staticDir, sub);
    const dest = path.join(backupRoot, sub);
    if (fs.existsSync(src)) {
      try {
        copyDir(src, dest, true);
      } catch (e) {
        console.warn(`⚠️ [Static] Could not backup ${sub}:`, e.message);
      }
    }
  }
  console.log('✅ [Static] Preserved existing chunks, css & media for zero-downtime client transitions.');
} else if (mode === 'restore') {
  for (const sub of subDirs) {
    const src = path.join(backupRoot, sub);
    const dest = path.join(staticDir, sub);
    if (fs.existsSync(src)) {
      try {
        copyDir(src, dest, false); // false = do NOT overwrite newer files!
      } catch (e) {
        console.warn(`⚠️ [Static] Could not restore ${sub}:`, e.message);
      }
    }
  }
  // Backward compatibility: if old flat backupRoot has .js files directly, restore them into chunks
  if (fs.existsSync(backupRoot)) {
    try {
      const entries = fs.readdirSync(backupRoot, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) {
          const destPath = path.join(staticDir, 'chunks', entry.name);
          if (!fs.existsSync(destPath)) {
            fs.copyFileSync(path.join(backupRoot, entry.name), destPath);
          }
        }
      }
    } catch (_) {}
  }
  console.log('✅ [Static] Restored historical chunks, css & media into active deployment directory.');
}
