// One Quest on a USB cable: serves the built app on this computer and opens it in the headset's browser.
// "adb reverse" makes the headset see this computer as localhost, which browsers trust for WebXR, so there is no certificate warning and no Wi-Fi needed.
import { execFileSync } from 'node:child_process';
import { startServer } from '../server/index.js';
const ADB = process.env.ADB || 'adb', PORT = +(process.env.PORT || 8080), URL_ = `http://localhost:${PORT}/`;
const adb = (...a) => execFileSync(ADB, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const stop = (m) => { console.error(`\n  ${m}\n`); process.exit(1); };

let list; try { list = adb('devices'); } catch (e) { stop(e.code === 'ENOENT' ? 'adb was not found. Install Android platform-tools, or set ADB to its full path.' : `adb failed: ${e.message}`); }
const rows = list.split('\n').slice(1).map((l) => l.trim().split(/\s+/)).filter((r) => r.length >= 2), ready = rows.filter((r) => r[1] === 'device');
if (!ready.length) stop(rows.some((r) => r[1] === 'unauthorized') ? 'The headset is connected but has not allowed this computer. Put it on and accept "Allow USB debugging".' : 'No headset found. Turn on Developer Mode for the headset in the Meta Horizon phone app, then reconnect the cable.');
if (ready.length > 1 && !process.env.SERIAL) stop(`More than one device: ${ready.map((r) => r[0]).join(', ')}. Set SERIAL to the headset.`);
const id = process.env.SERIAL || ready[0][0], s = await startServer({ port: PORT, tls: false, host: '127.0.0.1' });
try { adb('-s', id, 'reverse', `tcp:${PORT}`, `tcp:${PORT}`); } catch (e) { s.close(); stop(`Could not link the headset: ${e.stderr || e.message}`); }
let opened = true; try { adb('-s', id, 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', URL_, 'com.oculus.browser'); } catch { opened = false; }
console.log(`\n  Headset ${id} linked\n\n  ${opened ? 'The page is opening in the headset. Press "Enter VR".' : `Open ${URL_} in the headset browser, then press "Enter VR".`}\n  Instructor  ${URL_}console\n  PIN         ${s.pin}\n\n  Keep this window open. Ctrl+C stops.\n`);
process.on('SIGINT', () => { try { adb('-s', id, 'reverse', '--remove', `tcp:${PORT}`); } catch { /* cable already out */ } s.close(); process.exit(0); });
