import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const TEST_TIMEOUT = 90000;
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const androidDir = path.join(repoRoot, 'android');
const manifestPath = path.join(androidDir, 'AndroidManifest.xml');
const sourceDir = path.join(androidDir, 'src', 'com', 'nexus', 'companion');
const mainJavaPath = path.join(sourceDir, 'MainActivity.java');
const bridgeJavaPath = path.join(sourceDir, 'NativeBridge.java');
const providerJavaPath = path.join(sourceDir, 'ApkFileProvider.java');
const pairHtmlPath = path.join(androidDir, 'assets', 'pair.html');
const manifestXmlRaw = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, 'utf8') : '';
const versionName = (manifestXmlRaw.match(/android:versionName="([^"]+)"/) || [null, '1.1.0'])[1];
const versionCode = (manifestXmlRaw.match(/android:versionCode="(\d+)"/) || [null, '2'])[1];
const apkPath = path.join(androidDir, 'dist', `NEXUS-Android-v${versionName}.apk`);
const apkMetaPath = path.join(androidDir, 'dist', 'nexus-android.json');

const buildToolsDir = path.join(process.env.ANDROID_SDK_ROOT || 'C:\\Android', 'build-tools', '35.0.0');
const aapt2 = path.join(buildToolsDir, 'aapt2.exe');
const zipalign = path.join(buildToolsDir, 'zipalign.exe');
const apksignerJar = path.join(buildToolsDir, 'lib', 'apksigner.jar');
const javaExe = 'C:\\Users\\24624\\AppData\\Local\\Programs\\PyCharm\\jbr\\bin\\java.exe';

function runChecked(exe, args) {
  const res = spawnSync(exe, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true });
  expect(
    res.status,
    `${exe} ${args.join(' ')}\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`,
  ).toBe(0);
  return (res.stdout || '') + (res.stderr || '');
}

beforeAll(() => {
  if (!fs.existsSync(apkPath)) {
    const build = spawnSync(process.execPath, ['scripts/build-android.mjs'], {
      cwd: repoRoot,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      timeout: 85000,
      windowsHide: true,
    });
    expect(build.status, `build-android.mjs 失败:\n${build.stdout}\n${build.stderr}`).toBe(0);
  }
}, TEST_TIMEOUT);

describe('Android Manifest 与源码静态契约', () => {
  it('manifest 声明包名、权限、明文 HTTP 与入口 Activity', () => {
    const xml = fs.readFileSync(manifestPath, 'utf8');
    expect(xml).toContain('package="com.nexus.companion"');
    expect(xml).toContain(`android:versionCode="${versionCode}"`);
    expect(xml).toContain(`android:versionName="${versionName}"`);
    expect(xml).toContain('android:minSdkVersion="24"');
    expect(xml).toContain('android:targetSdkVersion="35"');
    for (const perm of [
      'android.permission.INTERNET',
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.CHANGE_WIFI_MULTICAST_STATE',
      'android.permission.CAMERA',
      'android.permission.REQUEST_INSTALL_PACKAGES',
    ]) {
      expect(xml).toContain(`android:name="${perm}"`);
    }
    expect(xml).toContain('android:name=".ApkFileProvider"');
    expect(xml).toContain('android:authorities="com.nexus.companion.fileprovider"');
    expect(xml).toContain('android:grantUriPermissions="true"');
    expect(xml).toContain('android:usesCleartextTraffic="true"');
    expect(xml).toContain('android:hardwareAccelerated="true"');
    expect(xml).toContain('android:icon="@drawable/ic_launcher"');
    expect(xml).toContain('android:configChanges="orientation|screenSize|keyboardHidden"');
    expect(xml).toContain('android:name="android.intent.action.MAIN"');
    expect(xml).toContain('android:name="android.intent.category.LAUNCHER"');
    expect(fs.existsSync(path.join(androidDir, 'res', 'drawable', 'ic_launcher.png'))).toBe(true);
  });

  it('Java 源码实现原生桥接、UDP 47888 发现协议、摄像头授权与应用内自更新', () => {
    const mainJava = fs.readFileSync(mainJavaPath, 'utf8');
    const bridgeJava = fs.readFileSync(bridgeJavaPath, 'utf8');
    const providerJava = fs.readFileSync(providerJavaPath, 'utf8');
    expect(mainJava).toContain('addJavascriptInterface(nativeBridge, "AndroidBridge")');
    expect(mainJava).toContain('RESOURCE_VIDEO_CAPTURE');
    expect(mainJava).toContain('onPermissionRequest');
    expect(mainJava).toContain('setDecorFitsSystemWindows(false)');
    expect(mainJava).toContain('setOnApplyWindowInsetsListener');
    expect(mainJava).toContain('WindowInsets.Type.displayCutout()');
    expect(mainJava).toContain('WindowInsetsController');
    expect(bridgeJava).toContain('47888');
    expect(bridgeJava).toContain('255.255.255.255');
    expect(bridgeJava).toContain('NEXUS_DISCOVER_V1');
    expect(bridgeJava).toContain('window.onNexusDiscovered');
    expect(bridgeJava).toContain('http://10.69.211.228:8787');
    expect(bridgeJava).toContain('"nexus_prefs"');
    expect(bridgeJava).toContain('"server_url"');
    expect(bridgeJava).toContain('window.__nexusApkUpdate');
    expect(bridgeJava).toContain('ACTION_MANAGE_UNKNOWN_APP_SOURCES');
    expect(bridgeJava).toContain('HttpURLConnection');
    expect(bridgeJava).toContain('SHA-256');
    expect(bridgeJava).toContain('ApkFileProvider.AUTHORITY');
    expect(providerJava).toContain('extends ContentProvider');
    expect(providerJava).toContain('com.nexus.companion.fileprovider');
    expect(providerJava).toContain('openFile');
    expect(providerJava).toContain('application/vnd.android.package-archive');
    const publicMethods = [...bridgeJava.matchAll(/@JavascriptInterface\s+public\s+\w+\s+(\w+)\s*\(/g)].map((m) => m[1]);
    for (const method of [
      'getSavedUrl', 'connect', 'openGuestPage', 'showPairScreen', 'startDiscovery', 'toast',
      'getAppVersion', 'getAppVersionCode', 'downloadApkUpdate', 'installApk',
    ]) {
      expect(publicMethods).toContain(method);
    }
  });

  it('内置配对页包含自动发现、扫码 BarcodeDetector 与手动输入', () => {
    const html = fs.readFileSync(pairHtmlPath, 'utf8');
    expect(html).toContain('AndroidBridge.startDiscovery()');
    expect(html).toContain('window.onNexusDiscovered');
    expect(html).toContain('window.openScanner');
    expect(html).toContain('BarcodeDetector');
    expect(html).toContain('getUserMedia');
    expect(html).toContain('AndroidBridge.connect(origin)');
    expect(html).toContain('AndroidBridge.getSavedUrl()');
    expect(html).toContain('#4E77E0');
  });
});

describe('真实构建产物 APK 校验', () => {
  it('APK 存在、ZIP 魔数 PK\\x03\\x04 正确且大小 > 30KB', () => {
    expect(fs.existsSync(apkPath)).toBe(true);
    const buf = fs.readFileSync(apkPath);
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
    expect(buf[2]).toBe(0x03);
    expect(buf[3]).toBe(0x04);
    expect(buf.length).toBeGreaterThan(30 * 1024);
  });

  it('aapt2 badging 包含包名、版本、SDK 版本与入口 MainActivity', () => {
    const badging = runChecked(aapt2, ['dump', 'badging', apkPath]);
    expect(badging).toContain("package: name='com.nexus.companion'");
    expect(badging).toContain(`versionCode='${versionCode}'`);
    expect(badging).toContain(`versionName='${versionName}'`);
    expect(badging).toContain("minSdkVersion:'24'");
    expect(badging).toContain("targetSdkVersion:'35'");
    expect(badging).toContain("launchable-activity: name='com.nexus.companion.MainActivity'");
  });

  it('更新元数据 nexus-android.json 版本、大小与 SHA-256 与 APK 一致', () => {
    expect(fs.existsSync(apkMetaPath)).toBe(true);
    const meta = JSON.parse(fs.readFileSync(apkMetaPath, 'utf8'));
    const bytes = fs.readFileSync(apkPath);
    expect(meta.version).toBe(versionName);
    expect(meta.versionCode).toBe(Number(versionCode));
    expect(meta.filename).toBe(path.basename(apkPath));
    expect(meta.size).toBe(bytes.length);
    expect(meta.sha256).toBe(crypto.createHash('sha256').update(bytes).digest('hex'));
  });

  it('编译后的二进制 Manifest 开启 usesCleartextTraffic 并注册 ApkFileProvider', () => {
    const xmltree = runChecked(aapt2, ['dump', 'xmltree', '--file', 'AndroidManifest.xml', apkPath]);
    expect(xmltree).toMatch(/usesCleartextTraffic\(0x010104ec\)=true/);
    expect(xmltree).toContain('android:name(0x01010003)=".MainActivity"');
    expect(xmltree).toContain('com.nexus.companion.fileprovider');
    expect(xmltree).toContain('.ApkFileProvider');
  });

  it('apksigner 签名校验与 zipalign 对齐校验均 exit 0', () => {
    const verify = runChecked(javaExe, ['-jar', apksignerJar, 'verify', '--verbose', apkPath]);
    expect(verify).toContain('Verifies');
    runChecked(zipalign, ['-c', '-p', '4', apkPath]);
  });
});
