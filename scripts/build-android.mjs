import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, '..');
const androidDir = path.join(projectRoot, 'android');
const resDir = path.join(androidDir, 'res');
const assetsDir = path.join(androidDir, 'assets');
const srcDir = path.join(androidDir, 'src');
const manifestPath = path.join(androidDir, 'AndroidManifest.xml');
const buildDir = path.join(androidDir, 'build');
const distDir = path.join(androidDir, 'dist');
const compiledDir = path.join(buildDir, 'compiled');
const genDir = path.join(buildDir, 'gen');
const classesDir = path.join(buildDir, 'classes');
const dexDir = path.join(buildDir, 'dex');
const keystorePath = path.join(androidDir, 'debug.keystore');

const manifestXml = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, 'utf8') : '';
const versionName = (manifestXml.match(/android:versionName="([^"]+)"/) || [null, '1.1.0'])[1];
const versionCode = Number((manifestXml.match(/android:versionCode="(\d+)"/) || [null, '2'])[1]);
const outputApk = path.join(distDir, `NEXUS-Android-v${versionName}.apk`);

function exeIn(dir, name) {
  const win = path.join(dir, name + '.exe');
  if (fs.existsSync(win)) return win;
  const unix = path.join(dir, name);
  if (fs.existsSync(unix)) return unix;
  return process.platform === 'win32' ? win : unix;
}

const sdkRoot = process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME || 'C:\\Android';
function pickBuildToolsDir(sdk) {
  const preferred = path.join(sdk, 'build-tools', '35.0.0');
  if (fs.existsSync(preferred)) return preferred;
  const parent = path.join(sdk, 'build-tools');
  if (fs.existsSync(parent)) {
    const versions = fs.readdirSync(parent)
      .filter((v) => fs.existsSync(exeIn(path.join(parent, v), 'aapt2')))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    if (versions[0]) return path.join(parent, versions[0]);
  }
  return preferred;
}
function pickAndroidJar(sdk) {
  const preferred = path.join(sdk, 'platforms', 'android-36', 'android.jar');
  if (fs.existsSync(preferred)) return preferred;
  const parent = path.join(sdk, 'platforms');
  if (fs.existsSync(parent)) {
    const platforms = fs.readdirSync(parent)
      .filter((p) => fs.existsSync(path.join(parent, p, 'android.jar')))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    if (platforms[0]) return path.join(parent, platforms[0], 'android.jar');
  }
  return preferred;
}
function findJdkBin() {
  const candidates = [];
  if (process.env.JAVA_HOME) candidates.push(path.join(process.env.JAVA_HOME, 'bin'));
  candidates.push('C:\\Users\\24624\\AppData\\Local\\Programs\\PyCharm\\jbr\\bin');
  for (const dir of candidates) {
    if (fs.existsSync(exeIn(dir, 'javac'))) return dir;
  }
  const lookup = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', ['javac'], { encoding: 'utf8', windowsHide: true });
  if (lookup.status === 0 && lookup.stdout) {
    const first = lookup.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
    if (first) return path.dirname(first);
  }
  return candidates[0];
}

const buildToolsDir = pickBuildToolsDir(sdkRoot);
const androidJar = pickAndroidJar(sdkRoot);
const aapt2 = exeIn(buildToolsDir, 'aapt2');
const zipalign = exeIn(buildToolsDir, 'zipalign');
const d8Jar = path.join(buildToolsDir, 'lib', 'd8.jar');
const apksignerJar = path.join(buildToolsDir, 'lib', 'apksigner.jar');

const jdkBin = findJdkBin();
const javaExe = exeIn(jdkBin, 'java');
const javacExe = exeIn(jdkBin, 'javac');
const keytoolExe = exeIn(jdkBin, 'keytool');

function findJarExe() {
  const candidates = [exeIn(jdkBin, 'jar')];
  if (process.env.JAVA_HOME) {
    candidates.push(exeIn(path.join(process.env.JAVA_HOME, 'bin'), 'jar'));
  }
  if (process.platform === 'win32' && fs.existsSync('C:\\Java')) {
    for (const entry of fs.readdirSync('C:\\Java')) {
      candidates.push(exeIn(path.join('C:\\Java', entry, 'bin'), 'jar'));
    }
  }
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  const lookup = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', ['jar'], { encoding: 'utf8', windowsHide: true });
  if (lookup.status === 0 && lookup.stdout) {
    const first = lookup.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
    if (first && fs.existsSync(first)) return first;
  }
  throw new Error('找不到 jar（已检查 JAVA_HOME、PyCharm JBR、C:\\Java 及 PATH）');
}

function assertExists(filePath, label) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`${label} 不存在: ${filePath}`);
  }
}

function run(exe, args, label, cwd) {
  console.log(`\n>>> [${label}] ${exe} ${args.join(' ')}`);
  const result = spawnSync(exe, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error || result.status !== 0) {
    const code = result.status === null ? 1 : result.status;
    console.error(`[失败] ${label} exit=${result.status} ${result.error ? result.error.message : ''}`);
    process.exit(code);
  }
  return (result.stdout || '') + (result.stderr || '');
}

function collectFilesByExt(dir, ext) {
  const found = [];
  if (!fs.existsSync(dir)) return found;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile() && entry.name.endsWith(ext)) {
        found.push(full);
      }
    }
  }
  return found.sort();
}

function main() {
  for (const [file, label] of [
    [aapt2, 'aapt2'],
    [zipalign, 'zipalign'],
    [d8Jar, 'd8.jar'],
    [apksignerJar, 'apksigner.jar'],
    [androidJar, 'android.jar'],
    [javaExe, 'java.exe'],
    [javacExe, 'javac.exe'],
    [keytoolExe, 'keytool.exe'],
    [manifestPath, 'AndroidManifest.xml'],
    [path.join(assetsDir, 'pair.html'), 'pair.html'],
  ]) {
    assertExists(file, label);
  }
  const jarExe = findJarExe();

  // 1. Clean & prepare directories, launcher icon and strings.xml
  fs.rmSync(buildDir, { recursive: true, force: true });
  for (const dir of [compiledDir, genDir, classesDir, dexDir, distDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  for (const file of fs.readdirSync(distDir)) {
    if (file.startsWith('NEXUS-Android-') || file === 'nexus-android.json') {
      fs.rmSync(path.join(distDir, file), { force: true });
    }
  }
  fs.mkdirSync(path.join(resDir, 'drawable'), { recursive: true });
  fs.mkdirSync(path.join(resDir, 'drawable-xxhdpi'), { recursive: true });
  fs.mkdirSync(path.join(resDir, 'values'), { recursive: true });

  const sourceIcon = path.join(projectRoot, 'public', 'icons', 'icon-192.png');
  assertExists(sourceIcon, '源图标 public/icons/icon-192.png');
  fs.copyFileSync(sourceIcon, path.join(resDir, 'drawable', 'ic_launcher.png'));
  const hiResIcon = path.join(projectRoot, 'public', 'icons', 'icon-512.png');
  if (fs.existsSync(hiResIcon)) {
    fs.copyFileSync(hiResIcon, path.join(resDir, 'drawable-xxhdpi', 'ic_launcher.png'));
  }
  fs.writeFileSync(
    path.join(resDir, 'values', 'strings.xml'),
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <string name="app_name">NEXUS 群聊</string>\n</resources>\n',
    'utf8',
  );

  // 2. aapt2 compile
  const resZip = path.join(compiledDir, 'res.zip');
  run(aapt2, ['compile', '--dir', resDir, '-o', resZip], 'aapt2 compile');

  // 3. aapt2 link
  const unsignedBaseApk = path.join(buildDir, 'app-unsigned-base.apk');
  run(aapt2, [
    'link',
    '-o', unsignedBaseApk,
    '-I', androidJar,
    '--manifest', manifestPath,
    '-R', resZip,
    '-A', assetsDir,
    '--java', genDir,
    '--min-sdk-version', '24',
    '--target-sdk-version', '35',
    '--auto-add-overlay',
  ], 'aapt2 link');

  // 4. javac (--release 11, UTF-8, @argfile with quoted absolute paths)
  const javaSources = [...collectFilesByExt(srcDir, '.java'), ...collectFilesByExt(genDir, '.java')];
  if (javaSources.length === 0) {
    throw new Error('未找到任何 Java 源文件');
  }
  const javacArgFile = path.join(buildDir, 'javac-sources.txt');
  const argFileContent = javaSources
    .map((file) => `"${path.resolve(file).replace(/\\/g, '/')}"`)
    .join('\r\n') + '\r\n';
  fs.writeFileSync(javacArgFile, argFileContent, 'utf8');
  run(javacExe, [
    '--release', '11',
    '-encoding', 'UTF-8',
    '-cp', androidJar,
    '-d', classesDir,
    '@' + javacArgFile.replace(/\\/g, '/'),
  ], 'javac');

  // 5. D8 dex
  const classFiles = collectFilesByExt(classesDir, '.class');
  if (classFiles.length === 0) {
    throw new Error('javac 未产出任何 .class 文件');
  }
  run(javaExe, [
    '-cp', d8Jar,
    'com.android.tools.r8.D8',
    '--min-api', '24',
    '--lib', androidJar,
    '--output', dexDir,
    ...classFiles,
  ], 'D8 dex');

  assertExists(path.join(dexDir, 'classes.dex'), 'classes.dex');

  // 6. Put classes.dex into unsigned APK zip and verify entry exists.
  // JDK 17 jar.exe fails on non-ASCII paths (项目路径含中文), so stage inside an ASCII temp dir.
  const asciiStageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-apk-'));
  try {
    fs.copyFileSync(unsignedBaseApk, path.join(asciiStageDir, 'base.apk'));
    fs.mkdirSync(path.join(asciiStageDir, 'dex'), { recursive: true });
    fs.copyFileSync(path.join(dexDir, 'classes.dex'), path.join(asciiStageDir, 'dex', 'classes.dex'));
    run(jarExe, ['uf', 'base.apk', '-C', 'dex', 'classes.dex'], 'jar 写入 classes.dex', asciiStageDir);
    const zipEntries = run(jarExe, ['tf', 'base.apk'], '检查 APK zip 条目', asciiStageDir);
    if (!zipEntries.split(/\r?\n/).some((line) => line.trim() === 'classes.dex')) {
      throw new Error('APK zip 中缺少 classes.dex');
    }
    fs.copyFileSync(path.join(asciiStageDir, 'base.apk'), unsignedBaseApk);
  } finally {
    fs.rmSync(asciiStageDir, { recursive: true, force: true });
  }

  // 7. zipalign
  const alignedApk = path.join(buildDir, 'app-aligned.apk');
  run(zipalign, ['-f', '-p', '4', unsignedBaseApk, alignedApk], 'zipalign');

  // 8. debug keystore
  if (!fs.existsSync(keystorePath)) {
    run(keytoolExe, [
      '-genkeypair',
      '-v',
      '-keystore', keystorePath,
      '-alias', 'androiddebugkey',
      '-keyalg', 'RSA',
      '-keysize', '2048',
      '-validity', '10000',
      '-storepass', 'android',
      '-keypass', 'android',
      '-dname', 'CN=NEXUS Debug,O=NEXUS,C=CN',
    ], '生成 debug.keystore');
  }

  // 9. apksigner sign -> dist
  fs.rmSync(outputApk, { force: true });
  run(javaExe, [
    '-jar', apksignerJar,
    'sign',
    '--ks', keystorePath,
    '--ks-pass', 'pass:android',
    '--key-pass', 'pass:android',
    '--ks-key-alias', 'androiddebugkey',
    '--out', outputApk,
    alignedApk,
  ], 'apksigner sign');

  // 10. Verification
  console.log('\n================ APK 构建后自动验证 ================');
  run(javaExe, ['-jar', apksignerJar, 'verify', '--verbose', outputApk], 'apksigner verify');
  run(zipalign, ['-c', '-p', '4', outputApk], 'zipalign -c 对齐校验');
  const badging = run(aapt2, ['dump', 'badging', outputApk], 'aapt2 dump badging');
  console.log('\n--- badging 关键字段 ---');
  for (const line of badging.split(/\r?\n/)) {
    if (
      line.startsWith('package: name=')
      || line.startsWith('sdkVersion:')
      || line.startsWith('minSdkVersion:')
      || line.startsWith('targetSdkVersion:')
      || line.startsWith('launchable-activity:')
      || line.startsWith('application-label:')
    ) {
      console.log(line);
    }
  }

  assertExists(outputApk, '最终签名 APK');
  const apkBytes = fs.readFileSync(outputApk);
  const sha256 = crypto.createHash('sha256').update(apkBytes).digest('hex');
  const meta = {
    version: versionName,
    versionCode,
    filename: path.basename(outputApk),
    size: apkBytes.length,
    sha256,
  };
  fs.writeFileSync(path.join(distDir, 'nexus-android.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8');
  console.log(`\n构建并验证成功！APK 路径: ${outputApk}`);
  console.log(`APK 版本: v${versionName} (versionCode ${versionCode})`);
  console.log(`APK 大小: ${(apkBytes.length / 1024).toFixed(2)} KB (${apkBytes.length} bytes)`);
  console.log(`APK SHA-256: ${sha256}`);
  console.log(`更新元数据: ${path.join(distDir, 'nexus-android.json')}`);
}

main();
