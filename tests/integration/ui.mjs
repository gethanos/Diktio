// Δοκιμές UI σε jsdom: όλη η εφαρμογή, κλικ σε όλα τα βασικά στοιχεία και έλεγχος αποτελεσμάτων.
// Εκτέλεση: node tests/integration/ui.mjs [repo-dir]   (απαιτεί: npm install)
import fs from 'node:fs';
import path from 'node:path';
import { bootApp } from './app.mjs';

const dir = process.argv[2] ?? '.';
const { w, errors, tick } = await bootApp(dir);
const d = w.document;
const dm = w.deviceManager;
const ui = w.uiManager;
const results = [];
const check = (name, expected, actual) => results.push({ name, ok: expected === actual, expected, actual });
const click = id => d.getElementById(id).click();
const setValue = (id, value) => { d.getElementById(id).value = value; };
const byType = type => dm.devices.filter(x => x.type === type).at(-1);
const open = async device => { device.element.click(); await tick(100); };
const escape = () => d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));

// 0. DNS στο δίκτυο επίδειξης
{
  const pc = byType('computer'), router = byType('router'), dnsServer = byType('dns');
  const query = name => w.simulator.testDNSQuery(pc, dnsServer, name);
  const deleteRecord = async name => {
    await open(dnsServer); await tick(150);
    d.querySelector(`.dns-record-delete-btn[data-domain="${name}"]`).click(); await tick(100);
  };
  check('demo: PC reaches its router', true, w.simulator.simulationManager.testPing(pc, router)?.success);
  check('DNS: first query is answered by the DNS server', 'dns-server', query('fileserver.local')?.source);
  check('DNS: repeated query is answered from the local cache', 'cache', query('fileserver.local')?.source);
  await deleteRecord('fileserver.local');
  check('DNS: deleted record is not resolved (cache is forgotten)', null, query('fileserver.local'));
  await deleteRecord('myserver.local');
  check('DNS: a device domain name without a record is not resolved', null, query('myserver.local'));
  pc.dns = [router.interfaces.lan.ip];
  check('DNS: router as DNS resolver answers', '8.8.8.8', w.simulator.testDNSQuery(pc, router, 'google.com')?.ip);
}

// 1. Click-through: κάθε συσκευή της παλέτας, κάθε panel, γρήγορη δοκιμή και κουμπί
d.querySelectorAll('.device-card').forEach(card => card.click());
for (const type of ['router', 'switch', 'computer', 'server', 'cloud', 'printer', 'dns', 'firewall']) {
  const device = byType(type);
  await open(device);
  check(`${type}: panel shows its type`, true, (d.querySelector('.device-type-value')?.textContent.trim() ?? '') !== '');
  for (const id of ['updateRouterBtn', 'updateSwitchBtn', 'updateDnsBtn', 'updateDeviceBtn', 'quickPingBtn', 'quickServiceBtn', 'quickDNSBtn']) {
    if (d.getElementById(id)) { d.getElementById(id).click(); await tick(50); escape(); }
  }
  await open(device); click('testDeviceBtn'); await tick(50); click('menuCancelBtn');
}
for (const id of ['testPingBtn', 'testDNSBtn', 'autoRouteBtn', 'simulateBtn', 'simulateBtn', 'debugBtn', 'saveWorkspaceBtn']) { click(id); await tick(100); escape(); }
check('simulate button keeps the compact label', 'Έναρξη', d.getElementById('simulateBtn').textContent.trim());

// 2. Μετακίνηση προβολής με σύρσιμο στο κενό
const view = ui.workspace.parentElement;
view.scrollLeft = 0; view.scrollTop = 0;
ui.workspace.dispatchEvent(new w.MouseEvent('mousedown', { button: 0, clientX: 300, clientY: 300, bubbles: true }));
d.dispatchEvent(new w.MouseEvent('mousemove', { clientX: 200, clientY: 250, bubbles: true }));
d.dispatchEvent(new w.MouseEvent('mouseup', { bubbles: true }));
check('panning scrolls the view horizontally', 100, view.scrollLeft);
check('panning scrolls the view vertically', 50, view.scrollTop);
const selected = byType('computer'); await open(selected);
ui.workspace.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
check('click right after a pan keeps the selection', selected, dm.selectedDevice);

// 3. Ping με πληκτρολόγηση IP (συγκεκριμένη διεπαφή router)
w.simulator.clearWorkspace?.();
await tick(100);
const router = dm.addDevice('router', '#3498db', 300, 200, ui.workspace);
const pc = dm.addDevice('computer', '#e74c3c', 100, 200, ui.workspace);
w.connectionManager.createRouterToDeviceConnectionWithInterface(router, pc, 'lan');
Object.assign(pc, { ip: '192.168.1.10', subnetMask: '255.255.255.0', gateway: '192.168.1.1' });
w.prompt = globalThis.prompt = () => '192.168.2.1';
const typed = w.simulator.simulationManager.testPingFromDeviceWithPrompt(pc, dm);
check('ping to a typed router LAN2 IP', true, typed?.success);
w.prompt = globalThis.prompt = () => '1';
const listed = w.simulator.simulationManager.testPingFromDeviceWithPrompt(pc, dm);
check('router is offered in the ping list', true, listed?.success);

// 4. Router: συνδέσεις ανά διεπαφή και πίνακας δρομολόγησης
await open(router);
check('router panel groups the PC under LAN', true, d.getElementById('deviceConfigContent').textContent.includes('LAN Interface'));
setValue('routeNetwork', '10.20.0.0'); setValue('routeMask', '255.255.0.0'); setValue('routeGateway', '192.168.1.254'); setValue('routeInterface', 'lan');
click('addRouteBtn'); await tick(100);
check('route added from the panel', 1, router.routingTable.length);
d.querySelector('[data-route-index="0"]').click(); await tick(100);
check('route deleted from the panel', 0, router.routingTable.length);
setValue('routeNetwork', '10.20.0.0'); setValue('routeGateway', '172.16.0.1'); setValue('routeInterface', 'lan');
click('addRouteBtn'); await tick(100);
check('gateway outside the interface subnet is rejected', 0, router.routingTable.length);

// 5. Καθαρισμός gateway από τη φόρμα
await open(pc);
setValue('deviceGateway', ''); click('updateDeviceBtn'); await tick(100);
check('empty gateway field clears the gateway', '0.0.0.0', pc.gateway);

// 6. Firewall: θύρες, κανόνες, πολιτική
w.prompt = globalThis.prompt = () => '2';
const fw = dm.addDevice('firewall', '#e74c3c', 500, 200, ui.workspace);
w.connectionManager.createRouterToDeviceConnectionWithInterface(router, fw, 'lan2');
check('firewall port chosen when connecting', 'outside', Object.values(fw.connectionInterfaces)[0]);
await open(fw);
setValue('fwRuleAction', 'allow'); setValue('fwRuleDirection', 'inbound'); setValue('fwRuleProtocol', 'tcp');
setValue('fwRulePort', '443'); setValue('fwRuleDestination', '192.168.2.0/24');
click('addFirewallRuleBtn'); await tick(100);
check('firewall rule added from the panel', 1, fw.firewall.rules.length);
setValue('fwRulePort', '70000'); click('addFirewallRuleBtn'); await tick(100);
check('invalid firewall rule rejected', 1, fw.firewall.rules.length);
const policy = d.getElementById('fwPolicyOutbound'); policy.value = 'deny'; policy.dispatchEvent(new w.Event('change'));
check('firewall policy changed from the panel', 'deny', fw.firewall.policy.outbound);

// 7. Διαγραφή DNS record από το panel
const dns = dm.addDevice('dns', '#9b59b6', 700, 200, ui.workspace);
w.dnsManager.globalDnsRecords['test.local'] = '192.168.1.99';
await open(dns); await tick(150);
d.querySelector('.dns-record-delete-btn[data-domain="test.local"]').click(); await tick(100);
check('DNS record delete button removes the record', undefined, w.dnsManager.globalDnsRecords['test.local']);

// 8. DNS ownership follows device configuration, workspace restore and deletion.
{
  const dnsManager = w.dnsManager;
  const cacheClient = dm.devices.find(device => device.type === 'computer');
  const createServer = ip => {
    const device = dm.addDevice('server', '#3498db', 800, 300, ui.workspace);
    Object.assign(device, { ip, subnetMask: '255.255.255.0', gateway: '0.0.0.0', dns: [] });
    return device;
  };

  const removed = createServer('192.168.1.40');
  dnsManager.setDeviceDomain(removed, 'owned-delete.lab.local');
  dnsManager.remember(cacheClient, 'owned-delete.lab.local', removed.ip);
  check('DNS ownership: device deletion removes its record', true, Boolean(dm.removeDevice(removed)) &&
    !Object.hasOwn(dnsManager.globalDnsRecords, 'owned-delete.lab.local'));
  check('DNS ownership: deletion clears device domain and cached answers', null, removed.domainName);
  check('DNS ownership: deletion invalidates cached name', null, dnsManager.cachedAnswer(cacheClient, 'owned-delete.lab.local'));

  dnsManager.addDNSRecord('manual-preserve.lab.local', '192.168.1.50');
  const manual = createServer('192.168.1.50');
  dnsManager.setDeviceDomain(manual, 'manual-preserve.lab.local');
  dm.removeDevice(manual);
  check('DNS ownership: removing a device preserves a pre-existing manual record', '192.168.1.50',
    dnsManager.globalDnsRecords['manual-preserve.lab.local']);

  const renamed = createServer('192.168.1.60');
  dnsManager.setDeviceDomain(renamed, 'old-name.lab.local');
  dnsManager.remember(cacheClient, 'old-name.lab.local', '192.168.1.60');
  const update = dm.updateDeviceConfig(renamed, {
    ip: '192.168.1.61', subnet: '255.255.255.0', gateway: '0.0.0.0', dns: '0.0.0.0',
    domainName: 'new-name.lab.local'
  });
  check('DNS ownership: config update renames domain and updates IP', true, update.success &&
    !Object.hasOwn(dnsManager.globalDnsRecords, 'old-name.lab.local') &&
    dnsManager.globalDnsRecords['new-name.lab.local'] === '192.168.1.61');
  check('DNS ownership: rename invalidates previous cache', null, dnsManager.cachedAnswer(cacheClient, 'old-name.lab.local'));
  dm.removeDevice(renamed);
  check('DNS ownership: renamed record is removed with its device', false,
    Object.hasOwn(dnsManager.globalDnsRecords, 'new-name.lab.local'));

  dnsManager.addDNSRecord('collision.lab.local', '192.168.1.70');
  const collision = createServer('192.168.1.71');
  let collisionRejected = false;
  try { dnsManager.setDeviceDomain(collision, 'collision.lab.local'); } catch { collisionRejected = true; }
  check('DNS ownership: conflicting manual record is not overwritten', true, collisionRejected &&
    dnsManager.globalDnsRecords['collision.lab.local'] === '192.168.1.70' && collision.domainName === null);
  dm.removeDevice(collision);

  const restored = createServer('192.168.1.80');
  restored.domainName = 'restored.lab.local';
  dnsManager.globalDnsRecords['restored.lab.local'] = restored.ip;
  dnsManager.restoreDeviceDomainOwnership(dm.devices);
  dm.removeDevice(restored);
  check('DNS ownership: legacy workspace domain is owned after restore', false,
    Object.hasOwn(dnsManager.globalDnsRecords, 'restored.lab.local'));

  const manuallyDeleted = createServer('192.168.1.90');
  dnsManager.setDeviceDomain(manuallyDeleted, 'manual-delete.lab.local');
  dnsManager.removeDNSRecord('manual-delete.lab.local');
  check('DNS ownership: manual DNS deletion clears device association', null, manuallyDeleted.domainName);
  dm.removeDevice(manuallyDeleted);

  const validationA = createServer('192.168.1.91');
  const validationB = createServer('192.168.1.92');
  validationA.domainName = validationB.domainName = 'duplicate-owner.lab.local';
  const duplicateWorkspace = w.workspaceManager.exportWorkspace();
  duplicateWorkspace.dnsRecords['duplicate-owner.lab.local'] = validationA.ip;
  let duplicateRejected = false;
  try { w.workspaceManager.validateWorkspace(duplicateWorkspace); } catch { duplicateRejected = true; }
  check('Workspace validation: duplicate device domain ownership is rejected', true, duplicateRejected);
  validationB.domainName = null;
  const mismatchedWorkspace = w.workspaceManager.exportWorkspace();
  mismatchedWorkspace.dnsRecords['duplicate-owner.lab.local'] = '192.168.1.99';
  let mismatchRejected = false;
  try { w.workspaceManager.validateWorkspace(mismatchedWorkspace); } catch { mismatchRejected = true; }
  check('Workspace validation: device/DNS IP mismatch is rejected', true, mismatchRejected);
  dnsManager.removeDNSRecord('duplicate-owner.lab.local');
  dm.removeDevice(validationA);
  dm.removeDevice(validationB);
}

// 9. Μοντέλα από το μενού
click('loadModelBtn'); await tick(300);
const models = new Set([...d.querySelectorAll('.model-item[data-file]')].map(item => item.dataset.file));
const catalogue = JSON.parse(fs.readFileSync(path.join(dir, 'data/models/list.json'), 'utf8'));
check('models menu lists every entry of list.json', catalogue.length, models.size);
check('models menu shows descriptions', catalogue.length, d.querySelectorAll('.model-description').length);

check('no uncaught errors or console.error', '', errors.join('\n'));

const failed = results.filter(r => !r.ok);
process.stdout.write(`\n=== UI: ${results.length - failed.length}/${results.length} pass\n`);
for (const r of results) process.stdout.write(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `  (expected ${JSON.stringify(r.expected)}, got ${JSON.stringify(r.actual)})`}\n`);
process.exit(failed.length ? 1 : 0);
