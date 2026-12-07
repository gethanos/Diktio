/**
 * MIT License
 * 
 * Copyright (c) 2025 Georgalas Athanasios-Antonios (Thanos), CITEd.gr VLE
 * 
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * 
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * 
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import { isValidIP, isValidHostname } from './network-core.js';

// Διαχείριση DNS
class DNSManager {
    constructor() {
        this.globalDnsRecords = {};
        // Canonical domain -> { device, assignedIP, previousExists, previousIP, domain }
        this.deviceDomainOwners = new Map();
        this.initialDnsRecords = {
            'google.com': '8.8.8.8',
            'facebook.com': '31.13.71.36',
            'github.com': '140.82.121.4',
            'example.com': '93.184.216.34'
        };
        
        this.loadDNSRecords();
    }
    
    // Φόρτωση DNS records
    loadDNSRecords() {
        this.deviceDomainOwners.clear();
        this.globalDnsRecords = { ...this.initialDnsRecords };
        
        // Προσθήκη προκαθορισμένων records
        this.globalDnsRecords['cloud.example.com'] = '8.8.8.8';
        this.globalDnsRecords['fileserver.local'] = '192.168.1.100';
        this.globalDnsRecords['webserver.local'] = '192.168.1.100';
        this.globalDnsRecords['myserver.local'] = '192.168.1.100';
        
        // Προσθήκη περισσότερων παραδειγματικών records
        this.globalDnsRecords['router.local'] = '192.168.1.1';
        this.globalDnsRecords['dns.local'] = '192.168.1.53';
        this.globalDnsRecords['printer.local'] = '192.168.1.50';
        this.globalDnsRecords['nas.local'] = '192.168.1.200';
        this.globalDnsRecords['camera.local'] = '192.168.1.55';
    }
    
    // Βρίσκει τον ρυθμισμένο DNS server μιας συσκευής
    getConfiguredDNSServer(device, deviceManager) {
        // Αν η συσκευή δεν έχει DNS server, ΔΕΝ μπορεί να κάνει DNS query
        if (!device.dns || device.dns.length === 0 || !device.dns[0] || device.dns[0] === '0.0.0.0') {
            this.addLog(`DNS WARNING: Η συσκευή ${device.name} δεν έχει ρυθμισμένο DNS server`, 'warning');
            return null;
        }
        
        const dnsIP = device.dns[0];
        const dnsDevice = deviceManager.getDeviceByIP(dnsIP);
        
        if (dnsDevice) {
            // Έλεγχος αν η συσκευή που βρέθηκε ΜΠΟΡΕΙ να λύσει DNS
            if (this.canResolveDNS(dnsDevice)) {
                return dnsDevice;
            } else {
                this.addLog(`DNS ERROR: Η συσκευή ${dnsDevice.name} (${dnsIP}) δεν είναι DNS server`, 'error');
                return null;
            }
        }
        
        // Αν δεν βρέθηκε συσκευή με αυτό το IP, είναι εξωτερικός DNS (π.χ. 8.8.8.8)
        // Για εξωτερικούς DNS servers, απαιτείται ΧΕΙΡΟΚΙΝΗΤΗ επιλογή
        this.addLog(`DNS INFO: Δεν βρέθηκε συσκευή με IP ${dnsIP} (εξωτερικός DNS)`, 'info');
        return null;
    }
    
    // Έλεγχος αν μια συσκευή μπορεί να λύσει DNS queries
    canResolveDNS(device) {
        return device.type === 'dns' || device.type === 'router';
    }
    
    // Απάντηση του DNS server (DNS server ή router που προωθεί DNS): μόνο από τα records του
    answer(dnsServerDevice, domain) {
        const recordDomain = this.findDomain(domain);
        return this.canResolveDNS(dnsServerDevice) && recordDomain ? this.globalDnsRecords[recordDomain] : null;
    }
    
    // Η συσκευή κρατά την απάντηση στην τοπική cache της
    remember(device, domain, ip) {
        device.dnsCache ??= {};
        device.dnsCache[this.domainKey(domain)] = ip;
    }
    
    // Απάντηση από την τοπική cache της συσκευής, χωρίς query στο δίκτυο
    cachedAnswer(device, domain) {
        const ip = device.dnsCache?.[this.domainKey(domain)];
        return ip ? { ip, source: 'cache', dnsServer: null } : null;
    }
    
    // Όταν ένα record αλλάζει ή διαγράφεται, οι συσκευές ξεχνούν την παλιά απάντηση.
    // Στο πραγματικό δίκτυο αυτό γίνεται όταν λήξει το TTL· η προσομοίωση δεν έχει χρόνο.
    forgetCachedName(domain) {
        (window.deviceManager?.devices ?? []).forEach(device => {
            if (device.dnsCache) {
                const key = this.domainKey(domain);
                Object.keys(device.dnsCache).forEach(name => {
                    if (this.domainKey(name) === key) delete device.dnsCache[name];
                });
            }
        });
    }
    
    // DNS names are case-insensitive; retain the original spelling for display.
    domainKey(domain) {
        return String(domain).toLowerCase();
    }

    findDomain(domain) {
        const key = this.domainKey(domain);
        return Object.keys(this.globalDnsRecords).find(name => this.domainKey(name) === key) ?? null;
    }

    ownedDomains(device) {
        return [...this.deviceDomainOwners.entries()]
            .filter(([, ownership]) => ownership.device === device);
    }

    releaseDeviceDomain(device, { restorePrevious = true } = {}) {
        for (const [key, ownership] of this.ownedDomains(device)) {
            this.deviceDomainOwners.delete(key);
            const currentDomain = this.findDomain(ownership.domain);
            if (currentDomain && this.globalDnsRecords[currentDomain] === ownership.assignedIP) {
                delete this.globalDnsRecords[currentDomain];
            }
            if (restorePrevious && ownership.previousExists) {
                this.globalDnsRecords[ownership.domain] = ownership.previousIP;
            }
            this.forgetCachedName(ownership.domain);
        }
        device.domainName = null;
    }

    // Atomically assign, rename, or clear a device-owned DNS record.
    setDeviceDomain(device, domainName) {
        if (!device) throw new Error('Δεν έχει επιλεγεί συσκευή');
        const domain = String(domainName ?? '').trim();
        if (domain && !isValidHostname(domain)) {
            throw new Error(`Μη έγκυρο όνομα domain: ${domain} (γράμματα, ψηφία, '-' και '.', π.χ. www.lab.local)`);
        }
        if (domain && !isValidIP(device.ip)) {
            throw new Error('Η συσκευή πρέπει να έχει έγκυρη διεύθυνση IP');
        }

        const key = domain ? this.domainKey(domain) : null;
        const owner = key ? this.deviceDomainOwners.get(key) : null;
        if (owner && owner.device !== device) {
            throw new Error(`Το domain ${domain} ανήκει ήδη σε άλλη συσκευή`);
        }

        const existingDomain = domain ? this.findDomain(domain) : null;
        const existingIP = existingDomain ? this.globalDnsRecords[existingDomain] : undefined;
        const currentOwnership = key ? this.deviceDomainOwners.get(key) : null;
        if (existingDomain && !currentOwnership && existingIP !== device.ip) {
            throw new Error(`Το domain ${domain} υπάρχει ήδη με διαφορετική IP (${existingIP})`);
        }

        // Validation is complete. Release old ownership only after the new value is safe.
        const previousExists = currentOwnership?.previousExists ?? (Boolean(existingDomain) && !currentOwnership);
        const previousIP = currentOwnership?.previousIP ?? (previousExists ? existingIP : undefined);
        this.releaseDeviceDomain(device);
        if (!domain) return null;
        this.globalDnsRecords[existingDomain ?? domain] = device.ip;
        this.deviceDomainOwners.set(key, {
            device,
            domain: existingDomain ?? domain,
            previousExists,
            previousIP,
            assignedIP: device.ip
        });
        device.domainName = existingDomain ?? domain;
        this.forgetCachedName(domain);
        return { domain: device.domainName, ip: device.ip };
    }

    // Remove only records owned by this device; restore any pre-existing manual record.
    removeDeviceRecords(device) {
        if (!device) return false;
        const hadDomain = this.ownedDomains(device).length > 0 || Boolean(device.domainName);
        this.releaseDeviceDomain(device);
        return hadDomain;
    }

    // Rebuild ownership when loading both current and legacy workspace files.
    restoreDeviceDomainOwnership(devices) {
        this.deviceDomainOwners.clear();
        const seen = new Set();
        for (const device of devices) {
            const domain = String(device.domainName ?? '').trim();
            if (!domain) continue;
            const key = this.domainKey(domain);
            if (seen.has(key)) throw new Error(`Το domain ${domain} έχει ανατεθεί σε περισσότερες από μία συσκευές`);
            seen.add(key);
            if (!isValidHostname(domain) || !isValidIP(device.ip)) {
                throw new Error(`Μη έγκυρη ανάθεση domain στη συσκευή ${device.name}`);
            }
            const existingDomain = this.findDomain(domain);
            if (existingDomain && this.globalDnsRecords[existingDomain] !== device.ip) {
                throw new Error(`Το domain ${domain} έχει διαφορετική IP από τη συσκευή ${device.name}`);
            }
            this.globalDnsRecords[existingDomain ?? domain] = device.ip;
            this.deviceDomainOwners.set(key, {
                device,
                domain: existingDomain ?? domain,
                assignedIP: device.ip
            });
            device.domainName = existingDomain ?? domain;
        }
    }

    // Προσθήκη DNS record
    addDNSRecord(domain, ip, device = null) {
        if (!isValidIP(ip)) {
            throw new Error('Μη έγκυρη διεύθυνση IP');
        }
        
        if (!domain || domain.trim() === '') {
            throw new Error('Το όνομα domain δεν μπορεί να είναι κενό');
        }
        if (!isValidHostname(domain)) {
            throw new Error(`Μη έγκυρο όνομα domain: ${domain} (γράμματα, ψηφία, '-' και '.', π.χ. www.lab.local)`);
        }
        
        const key = this.domainKey(domain);
        if (this.deviceDomainOwners.has(key)) {
            throw new Error(`Το domain ${domain} έχει ανατεθεί σε συσκευή και δεν μπορεί να τροποποιηθεί ως χειροκίνητο record`);
        }
        const existingDomain = this.findDomain(domain);
        this.globalDnsRecords[existingDomain ?? domain] = ip;
        this.forgetCachedName(domain);
        
        // Αν δόθηκε συγκεκριμένη συσκευή DNS, προσθήκη και στα τοπικά records
        if (device && device.type === 'dns') {
            if (!device.dnsRecords) device.dnsRecords = {};
            device.dnsRecords[domain] = ip;
        }
        
        return { domain, ip };
    }
    
    // DNS records από αρχείο workspace: { domain: ip }. Επιστρέφει μήνυμα σφάλματος ή null.
    validateRecords(records) {
        if (records === undefined) return null;
        if (!records || typeof records !== 'object' || Array.isArray(records)) return 'τα DNS records πρέπει να είναι αντικείμενο';
        const invalid = Object.entries(records).find(([domain, ip]) => !isValidHostname(domain) || !isValidIP(ip));
        return invalid ? `μη έγκυρο DNS record: ${String(invalid[0]).slice(0, 60)}` : null;
    }

    // Αφαίρεση DNS record. Manual deletion also clears any device association.
    removeDNSRecord(domain, device = null) {
        const existingDomain = this.findDomain(domain);
        if (!existingDomain) return false;

        const key = this.domainKey(existingDomain);
        const ownership = this.deviceDomainOwners.get(key);
        delete this.globalDnsRecords[existingDomain];
        this.deviceDomainOwners.delete(key);
        this.forgetCachedName(existingDomain);

        if (ownership?.device) ownership.device.domainName = null;
        if (device && device.type === 'dns' && device.dnsRecords) {
            delete device.dnsRecords[existingDomain];
        }
        return true;
    }

    // Εύρεση όλων των DNS records
    getAllDNSRecords() {
        return { ...this.globalDnsRecords };
    }
    
    // Εύρεση όλων των DNS records για display στο UI
    getAllDNSRecordsForDisplay() {
        const records = this.getAllDNSRecords();
        const displayRecords = [];
        
        for (const [domain, ip] of Object.entries(records)) {
            // Προσδιορισμός τύπου record
            let type = 'Custom';
            if (domain.endsWith('.local')) {
                type = 'Local';
            } else if (domain.endsWith('.com') || domain.endsWith('.net') || domain.endsWith('.org') || domain.endsWith('.gr')) {
                type = 'External';
            }
            
            displayRecords.push({
                domain,
                ip,
                type
            });
        }
        
        // Ταξινόμηση για ευανάγνωστο display
        displayRecords.sort((a, b) => {
            if (a.type !== b.type) {
                return a.type.localeCompare(b.type);
            }
            return a.domain.localeCompare(b.domain);
        });
        
        return displayRecords;
    }
    
    // Καθαρισμός όλων των DNS records
    clearAllDNSRecords() {
        Object.keys(this.globalDnsRecords).forEach(domain => this.forgetCachedName(domain));
        (window.deviceManager?.devices ?? []).forEach(device => { device.domainName = null; });
        this.deviceDomainOwners.clear();
        this.globalDnsRecords = {};
        return true;
    }
    
    // Προσθήκη DNS record από UI
    addDNSRecordFromUI(dnsDevice, hostInput, ipInput) {
        const host = hostInput.value.trim();
        const ip = ipInput.value.trim();
        
        if (!host || !ip) {
            throw new Error('Παρακαλώ συμπληρώστε και τα δύο πεδία');
        }
        
        const result = this.addDNSRecord(host, ip, dnsDevice);
        
        hostInput.value = '';
        ipInput.value = '';
        
        return result;
    }
    
    // Αφαίρεση DNS record από UI
    removeDNSRecordFromUI(dnsDevice, domain) {
        return this.removeDNSRecord(domain, dnsDevice);
    }
    
    // Ορισμός domain name για συσκευή
    assignDomainName(device, domainNameInput) {
        const domain = domainNameInput.value.trim();
        
        if (!domain) {
            throw new Error('Παρακαλώ εισάγετε ένα domain name');
        }
        
        if (!device.ip || device.ip === 'N/A' || device.ip === '0.0.0.0') {
            throw new Error('Η συσκευή πρέπει να έχει έγκυρη διεύθυνση IP');
        }
        
        return this.setDeviceDomain(device, domain);
    }
    
    // Βοηθητική συνάρτηση για logging
    addLog(message, type = 'info') {
        if (typeof window.addLog === 'function') {
         window.addLog(message, type);
        } else {
            console.log(`[DNS ${type.toUpperCase()}] ${message}`);
        }
    // Αυτόματο άνοιγμα κονσόλας μόνο για DNS logs success/error
        if (type === 'success' || type === 'error') {
            if (typeof window.toggleConsole === 'function') {
                const consoleElement = document.getElementById('console');
                if (consoleElement && consoleElement.style.display === 'none') {
                    window.toggleConsole();
                }
            }
        }
    }
    
    // DNS query animation
    visualizeDNSQuery(path, fromDevice, toDevice, domain, type) {
        if (!path || path.length < 2) return;
        
        const workspace = document.getElementById('workspace');
        if (!workspace) return;
        
        const packetId = `dns-${type}-${Date.now()}`;
        const packetEl = document.createElement('div');
        packetEl.className = 'packet-trace';
        packetEl.id = packetId;
        
        if (type === 'query') {
            packetEl.style.backgroundColor = '#ff9800';
            packetEl.style.boxShadow = '0 0 10px #ff9800';
        } else {
            packetEl.style.backgroundColor = '#4caf50';
            packetEl.style.boxShadow = '0 0 10px #4caf50';
        }
        
        workspace.appendChild(packetEl);
        
        this.animatePathSegment(packetEl, path, 0, type === 'query' ? 'DNS Query' : 'DNS Response');
    }
    
    animatePathSegment(packetEl, path, segmentIndex, label) {
        if (!packetEl || !packetEl.parentNode || segmentIndex >= path.length - 1) {
            if (packetEl && packetEl.parentNode) {
                setTimeout(() => {
                    packetEl.remove();
                }, 500);
            }
            return;
        }
        
        const currentDevice = path[segmentIndex];
        const nextDevice = path[segmentIndex + 1];
        
        const startX = currentDevice.x + 60;
        const startY = currentDevice.y + 60;
        const endX = nextDevice.x + 60;
        const endY = nextDevice.y + 60;
        
        packetEl.style.left = `${startX - 9}px`;
        packetEl.style.top = `${startY - 9}px`;
        
        const startTime = Date.now();
        const duration = 800;
        
        const animate = () => {
            const now = Date.now();
            const elapsed = now - startTime;
            const progress = Math.min(elapsed / duration, 1);
            
            const currentX = startX + (endX - startX) * progress;
            const currentY = startY + (endY - startY) * progress;
            
            packetEl.style.left = `${currentX - 9}px`;
            packetEl.style.top = `${currentY - 9}px`;
            
            if (progress < 1) {
                requestAnimationFrame(animate);
            } else {
                setTimeout(() => {
                    this.animatePathSegment(packetEl, path, segmentIndex + 1, label);
                }, 100);
            }
        };
        
        requestAnimationFrame(animate);
    }
}

// Εξαγωγή της κλάσης
export default DNSManager;
