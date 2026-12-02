import { join } from 'node:path';

const major = (version) => version.replace(/^v/, '').trim().split('.')[0];
const pass = (name) => ({ name, ok: true });
const fail = (name, hint) => ({ name, ok: false, hint });

const installedDriverVersion = (probe) => {
  const result = probe.run('node', ['node_modules/appium/index.js', 'driver', 'list', '--installed', '--json']);
  if (result.status !== 0) return undefined;
  try {
    return JSON.parse(result.stdout).uiautomator2?.version;
  } catch {
    return undefined;
  }
};

const installedAppCheck = (probe, deviceReady) => {
  const appPackage = probe.env.APP_PACKAGE?.trim() ?? '';
  if (appPackage === '') return fail('app-installed', 'Set APP_PATH or APP_PACKAGE; neither is set.');
  if (!deviceReady) return fail('app-installed', `Cannot check that ${appPackage} is installed: no device is ready.`);
  const udid = probe.env.UDID?.trim() ?? '';
  const target = udid === '' ? [] : ['-s', udid];
  const listed = probe.run('adb', [...target, 'shell', 'pm', 'list', 'packages', appPackage]).stdout.split('\n');
  return listed.some((line) => line.trim() === `package:${appPackage}`)
    ? pass('app-installed')
    : fail('app-installed', `${appPackage} is not installed on the device; install it or set APP_PATH to its APK.`);
};

export function evaluateChecks(probe) {
  const checks = [];
  const wanted = major(probe.nvmrc);

  checks.push(
    major(probe.nodeVersion) === wanted
      ? pass('node')
      : fail('node', `Node ${probe.nodeVersion} does not match .nvmrc (${wanted}); run "nvm use".`),
  );

  checks.push(
    probe.run('java', ['-version']).status === 0
      ? pass('java')
      : fail('java', 'Java not found; install a JDK and set JAVA_HOME (see docs/SETUP-ANDROID.md).'),
  );

  const androidHome = probe.env.ANDROID_HOME;
  checks.push(
    androidHome !== undefined && androidHome !== '' && probe.fileExists(androidHome)
      ? pass('android-home')
      : fail('android-home', 'ANDROID_HOME is not set or does not exist; point it at the Android SDK (see docs/SETUP-ANDROID.md).'),
  );

  const hasApksigner =
    androidHome !== undefined &&
    androidHome !== '' &&
    probe.listDir(join(androidHome, 'build-tools')).some((version) =>
      probe.fileExists(join(androidHome, 'build-tools', version, 'lib', 'apksigner.jar')),
    );
  checks.push(
    hasApksigner
      ? pass('build-tools')
      : fail('build-tools', 'No build-tools with lib/apksigner.jar in ANDROID_HOME; UiAutomator2 needs it. Run: sdkmanager "build-tools;36.0.0".'),
  );

  const adbFound = probe.run('adb', ['version']).status === 0;
  checks.push(adbFound ? pass('adb') : fail('adb', 'adb not found; add $ANDROID_HOME/platform-tools to PATH.'));

  const devices = adbFound ? probe.run('adb', ['devices']).stdout.split('\n').slice(1) : [];
  const deviceReady = devices.some((line) => /\tdevice\s*$/.test(line));
  if (deviceReady) {
    checks.push(pass('device'));
  } else if (devices.some((line) => /\tunauthorized\s*$/.test(line))) {
    checks.push(fail('device', 'The device is unauthorized; unlock it and allow USB debugging for this computer.'));
  } else {
    checks.push(
      fail('device', 'No device in "adb devices"; start the emulator (emulator -avd <name>) or connect a device with USB debugging on.'),
    );
  }

  const driver = installedDriverVersion(probe);
  checks.push(
    driver === probe.driverPin
      ? pass('appium-driver')
      : fail('appium-driver', `uiautomator2 driver is ${driver ?? 'not installed'}; package.json pins ${probe.driverPin}; run "npm ci".`),
  );

  const appPath = probe.env.APP_PATH?.trim() ?? '';
  if (appPath === '') {
    checks.push(installedAppCheck(probe, deviceReady));
  } else {
    checks.push(
      probe.fileExists(appPath)
        ? pass('app-path')
        : fail('app-path', `APP_PATH ${appPath} not found; run "npm run fetch:demo-app" or fix the path in .env.`),
    );
  }

  return checks;
}
