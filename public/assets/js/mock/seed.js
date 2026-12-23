/*
 * Deterministic demo seed. Same seed => same dataset. Fictional data only.
 * Collections are added page by page; every relationship references records generated here.
 */
import { buildPortalData } from './portalSeed.js';

export const TODAY = '2026-12-19';
export const SEED_REVISION = 8;
/** Department name -> the floor its equipment normally sits on (also used when an asset is assigned in the app). */
export const DEPT_FLOOR = { 'Information Technology': 'LOC-03', 'Human Resources': 'LOC-04', Finance: 'LOC-04', Accounting: 'LOC-04', Marketing: 'LOC-03', Operations: 'LOC-08', Administration: 'LOC-03', 'Customer Support': 'LOC-11' };

function rng(seed) {
    return function () {
        seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const pad = (n, w = 6) => String(n).padStart(w, '0');
export function addDays(iso, days) {
    const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10);
}
function addMonths(iso, months) {
    const d = new Date(iso + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + months); return d.toISOString().slice(0, 10);
}

export function generateSeed() {
    const rand = rng(20261219);
    const int = (a, b) => a + Math.floor(rand() * (b - a + 1));
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];
    const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

    const departments = ['Information Technology', 'Human Resources', 'Finance', 'Accounting', 'Marketing', 'Operations', 'Administration', 'Customer Support']
        .map((name, i) => ({ id: 'DEP-' + pad(i + 1, 2), name, active: true }));
    const dep = (name) => departments.find((d) => d.name === name).id;

    const locations = [
        ['Makati Head Office', 'Site', null], ['HO · IT Storage Room', 'Storage area', 1], ['HO · 5th Floor', 'Floor', 1], ['HO · 6th Floor', 'Floor', 1],
        ['HO · Server Room', 'Room', 1], ['HO · Supply Cabinet', 'Storage area', 1], ['Cebu Branch Office', 'Site', null], ['Cebu · Operations Floor', 'Floor', 7],
        ['Cebu · Storage Room', 'Storage area', 7], ['Davao Support Center', 'Site', null], ['Davao · Support Floor', 'Floor', 10],
    ].map(([name, type, parent], i) => ({ id: 'LOC-' + pad(i + 1, 2), name, type, parentId: parent ? 'LOC-' + pad(parent, 2) : null }));
    const deptFloor = DEPT_FLOOR;
    const storage = ['LOC-02', 'LOC-02', 'LOC-02', 'LOC-09'];

    // ---- Employees (40) ----
    const fixed = [
        ['Adrian', 'Mendoza', 'Information Technology', 'IT Manager'], ['Joshua', 'Garcia', 'Information Technology', 'IT Support Specialist'],
        ['Camille', 'Reyes', 'Human Resources', 'HR Officer'], ['Hannah', 'Villanueva', 'Finance', 'Finance Analyst'],
        ['Patrick', 'Santos', 'Accounting', 'Senior Accountant'], ['Angela', 'Bautista', 'Marketing', 'Marketing Coordinator'],
        ['Miguel', 'Navarro', 'Operations', 'Operations Supervisor'], ['Nicole', 'Ramos', 'Administration', 'Administrative Officer'],
        ['Christian', 'Rivera', 'Customer Support', 'Support Team Lead'], ['Andrea', 'Flores', 'Information Technology', 'Network Administrator'],
    ];
    const firsts = ['Mark', 'Jasmine', 'Paolo', 'Katrina', 'Rafael', 'Bianca', 'Dennis', 'Maricel', 'Carlo', 'Trisha', 'Eduardo', 'Liza', 'Jerome', 'Patricia', 'Kevin', 'Sheila', 'Ronald', 'Mary Grace', 'Vincent', 'Joanna', 'Ariel', 'Cherry', 'Lorenzo', 'Dianne', 'Francis', 'Irene', 'Noel', 'Rhea', 'Victor', 'Beatrice'];
    const lasts = ['Dela Cruz', 'Aquino', 'Castillo', 'Domingo', 'Fernandez', 'Gutierrez', 'Herrera', 'Ignacio', 'Lim', 'Manalo', 'Ocampo', 'Pascual', 'Quizon', 'Salazar', 'Tolentino', 'Uy', 'Valdez', 'Zamora', 'Cruz', 'Del Rosario', 'Estrada', 'Francisco', 'Guevarra', 'Javier', 'Lacson', 'Mercado', 'Nolasco', 'Padilla', 'Robles', 'Sison'];
    const positions = {
        'Information Technology': ['IT Support Specialist', 'Systems Administrator'], 'Human Resources': ['HR Assistant', 'Recruitment Specialist'],
        Finance: ['Finance Associate', 'Budget Analyst'], Accounting: ['Accounting Clerk', 'Payroll Specialist'], Marketing: ['Content Specialist', 'Graphic Designer'],
        Operations: ['Operations Associate', 'Logistics Coordinator'], Administration: ['Office Assistant', 'Facilities Coordinator'],
        'Customer Support': ['Support Agent', 'Customer Care Representative'],
    };
    const slug = (s) => s.toLowerCase().replace(/[^a-z]/g, '');
    const raw = fixed.map(([f, l, d, p]) => ({ f, l, d, p }));
    const used = new Set(fixed.map(([f, l]) => f + l));
    while (raw.length < 40) {
        const f = pick(firsts), l = pick(lasts); if (used.has(f + l)) continue; used.add(f + l);
        const d = pick(departments).name; raw.push({ f, l, d, p: pick(positions[d]) });
    }
    const employees = raw.map((e, i) => ({
        id: 'EMP-' + pad(i + 1), name: e.f + ' ' + e.l, departmentId: dep(e.d), position: e.p, email: slug(e.f) + '.' + slug(e.l) + '@example.com',
        status: i === 37 || i === 38 ? 'inactive' : 'active', hireDate: addDays('2019-01-07', int(0, 2400)),
    }));

    // ---- Catalog ----
    const categories = [
        ['Laptops', 'individual'], ['Desktop Computers', 'individual'], ['Monitors', 'individual'], ['Printers', 'individual'], ['Network Devices', 'individual'],
        ['Mice', 'individual'], ['Keyboards', 'individual'], ['Ink & Toner', 'quantity'], ['Paper', 'quantity'], ['Cables', 'quantity'], ['Cleaning Supplies', 'quantity'], ['Storage Media', 'quantity'],
    ].map(([name, tracking], i) => ({ id: 'CAT-' + pad(i + 1, 2), name, tracking, active: true }));
    const cat = (n) => categories.find((c) => c.name === n).id;
    const suppliers = ['Luzon Tech Supply Co.', 'Kapitolyo Computer Hub', 'Visayas Office Essentials', 'Mindanao Network Solutions', 'BGC Digital Wholesale', 'Orion Printing Supplies', 'Sampaguita Cabling Corp.', 'Pacific Rim Electronics PH']
        .map((name, i) => ({
            id: 'SUP-' + pad(i + 1, 2), name, active: true,
            contactPerson: ['Ramon Villaflor', 'Teresita Abad', 'Gerardo Mabini', 'Lourdes Tan', 'Efren Calderon', 'Marites Soriano', 'Benjie Alcantara', 'Corazon Lopez'][i],
            email: 'sales@' + name.toLowerCase().replace(/[^a-z]+/g, '').slice(0, 14) + '.example.com',
            phone: '+63 2 8' + String(5550100 + i * 137).padStart(7, '0'),
        }));

    // [name, brand, category, units, unitCost, warrantyMonths, specs]
    const individual = [
        ['ASUS VivoBook 15', 'ASUS', 'Laptops', 10, 36500, 24, { Processor: 'Intel Core i5-1235U', RAM: '16 GB', Storage: '512 GB SSD', Display: '15.6" FHD', 'Operating system': 'Windows 11 Pro' }],
        ['Lenovo ThinkPad E14', 'Lenovo', 'Laptops', 14, 52900, 36, { Processor: 'Intel Core i7-1355U', RAM: '16 GB', Storage: '512 GB SSD', Display: '14" FHD', 'Operating system': 'Windows 11 Pro' }],
        ['Dell Latitude 5440', 'Dell', 'Laptops', 12, 61800, 36, { Processor: 'Intel Core i7-1365U', RAM: '16 GB', Storage: '512 GB SSD', Display: '14" FHD', 'Operating system': 'Windows 11 Pro' }],
        ['HP ProBook 440 G10', 'HP', 'Laptops', 8, 47500, 36, { Processor: 'Intel Core i5-1335U', RAM: '8 GB', Storage: '256 GB SSD', Display: '14" FHD', 'Operating system': 'Windows 11 Pro' }],
        ['Acer Aspire 5', 'Acer', 'Laptops', 7, 33900, 12, { Processor: 'AMD Ryzen 5 7530U', RAM: '8 GB', Storage: '512 GB SSD', Display: '15.6" FHD', 'Operating system': 'Windows 11 Home' }],
        ['Lenovo IdeaPad Slim 3', 'Lenovo', 'Laptops', 6, 29500, 12, { Processor: 'Intel Core i3-1315U', RAM: '8 GB', Storage: '256 GB SSD', Display: '15.6" FHD', 'Operating system': 'Windows 11 Home' }],
        ['Dell OptiPlex 3000', 'Dell', 'Desktop Computers', 5, 38200, 36, { Processor: 'Intel Core i5-12500T', RAM: '16 GB', Storage: '512 GB SSD', 'Operating system': 'Windows 11 Pro' }],
        ['HP ProDesk 400 G9', 'HP', 'Desktop Computers', 4, 41500, 36, { Processor: 'Intel Core i5-12500', RAM: '16 GB', Storage: '512 GB SSD', 'Operating system': 'Windows 11 Pro' }],
        ['Lenovo ThinkCentre M70s', 'Lenovo', 'Desktop Computers', 3, 36800, 36, { Processor: 'Intel Core i5-12400', RAM: '8 GB', Storage: '256 GB SSD', 'Operating system': 'Windows 11 Pro' }],
        ['Dell P2422H Monitor', 'Dell', 'Monitors', 12, 9800, 36, { 'Screen size': '23.8"', Resolution: '1920 x 1080', 'Refresh rate': '60 Hz', 'Panel type': 'IPS' }],
        ['LG 24MK430H Monitor', 'LG', 'Monitors', 5, 7200, 36, { 'Screen size': '23.8"', Resolution: '1920 x 1080', 'Refresh rate': '75 Hz', 'Panel type': 'IPS' }],
        ['AOC 22B2H Monitor', 'AOC', 'Monitors', 4, 5400, 36, { 'Screen size': '21.5"', Resolution: '1920 x 1080', 'Refresh rate': '60 Hz', 'Panel type': 'IPS' }],
        ['Epson EcoTank L3250', 'Epson', 'Printers', 4, 11500, 12, { 'Print type': 'Ink tank', 'Color capability': 'Color', 'Supported paper sizes': 'A4, A5, B5, Letter' }],
        ['Brother HL-L2370DN', 'Brother', 'Printers', 3, 13900, 12, { 'Print type': 'Laser', 'Color capability': 'Monochrome', 'Supported paper sizes': 'A4, A5, Letter, Legal' }],
        ['Canon PIXMA G3010', 'Canon', 'Printers', 2, 9900, 12, { 'Print type': 'Ink tank', 'Color capability': 'Color', 'Supported paper sizes': 'A4, A5, Letter' }],
        ['TP-Link Archer AX23', 'TP-Link', 'Network Devices', 3, 3800, 36, { 'Device type': 'Wi-Fi router', 'Port count': '5', Connectivity: 'Wi-Fi 6 AX1800', 'Supported standards': '802.11ax' }],
        ['Cisco Business CBS250-24T', 'Cisco', 'Network Devices', 3, 24500, 36, { 'Device type': 'Managed switch', 'Port count': '24', Connectivity: 'Gigabit Ethernet', 'Supported standards': '802.3ab' }],
        ['Ubiquiti UniFi 6 Lite', 'Ubiquiti', 'Network Devices', 3, 7900, 12, { 'Device type': 'Access point', 'Port count': '1', Connectivity: 'Wi-Fi 6', 'Supported standards': '802.11ax' }],
        ['MikroTik hEX RB750Gr3', 'MikroTik', 'Network Devices', 2, 4300, 12, { 'Device type': 'Router', 'Port count': '5', Connectivity: 'Gigabit Ethernet', 'Supported standards': '802.3ab' }],
        ['Logitech M185 Wireless Mouse', 'Logitech', 'Mice', 6, 520, 12, {}],
        ['Logitech K120 Keyboard', 'Logitech', 'Keyboards', 4, 650, 12, {}],
    ];
    // [name, brand, category, unit, minimum, unitCost]
    const supplyDefs = [
        ['Epson 003 Black Ink', 'Epson', 'Ink & Toner', 'Bottle', 10, 280], ['Epson 003 Cyan Ink', 'Epson', 'Ink & Toner', 'Bottle', 6, 280],
        ['HP 85A Toner', 'HP', 'Ink & Toner', 'Cartridge', 4, 3200], ['Brother TN-2380 Toner', 'Brother', 'Ink & Toner', 'Cartridge', 3, 3600],
        ['A4 Bond Paper 80gsm', 'Paperline', 'Paper', 'Ream', 50, 245], ['Legal Bond Paper 80gsm', 'Paperline', 'Paper', 'Ream', 20, 290],
        ['CAT6 Ethernet Cable 2m', 'Linkpro', 'Cables', 'Piece', 25, 85], ['CAT6 Ethernet Cable 305m Box', 'Linkpro', 'Cables', 'Box', 2, 6800],
        ['HDMI Cable 1.8m', 'Ugreen', 'Cables', 'Piece', 15, 160], ['Microfiber Cleaning Cloth', 'Generic', 'Cleaning Supplies', 'Pack', 10, 95],
        ['Screen Cleaning Spray 250ml', 'Generic', 'Cleaning Supplies', 'Bottle', 8, 140], ['USB Flash Drive 32GB', 'Kingston', 'Storage Media', 'Piece', 12, 260],
    ];

    const products = [];
    const unitCounts = new Map();
    individual.forEach(([name, brand, category, count, unitCost, warrantyMonths, specs]) => {
        const id = 'PRD-' + pad(products.length + 1, 3);
        unitCounts.set(id, count);
        products.push({
            id, name, brand, modelNumber: name.replace(brand + ' ', ''), categoryId: cat(category), tracking: 'individual', unit: 'Unit',
            unitCost, warrantyMonths, specs, dataBearing: category === 'Laptops' || category === 'Desktop Computers', active: true,
        });
    });
    supplyDefs.forEach(([name, brand, category, unit, minStock, unitCost]) => products.push({
        id: 'PRD-' + pad(products.length + 1, 3), name, brand, modelNumber: '', categoryId: cat(category), tracking: 'quantity', unit, minStock, unitCost,
        warrantyMonths: 0, specs: {}, dataBearing: false, active: true,
    }));

    // ---- Individual assets (120) ----
    const units = [];
    products.filter((p) => p.tracking === 'individual').forEach((p) => { for (let i = 0; i < unitCounts.get(p.id); i++) units.push(p); });
    const order = shuffle(units.map((_, i) => i));
    const statusFor = new Map();
    let cursor = 0;
    [['Retired', 5], ['Lost', 2], ['Under Repair', 6], ['On Hold', 4], ['Available', 40]].forEach(([status, n]) => {
        for (let k = 0; k < n; k++) statusFor.set(order[cursor++], status);
    });
    const warrantyHot = new Set(order.slice(cursor, cursor + 8)); // warranties ending within the next 30 days
    const brandCode = { ASUS: 'AS', Lenovo: 'LN', Dell: 'DL', HP: 'HP', Acer: 'AC', LG: 'LG', AOC: 'AO', Epson: 'EP', Brother: 'BR', Canon: 'CN', 'TP-Link': 'TL', Cisco: 'CS', Ubiquiti: 'UB', MikroTik: 'MK', Logitech: 'LT' };
    const serials = new Set();
    const alnum = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
    const serial = (brand) => {
        let s;
        do { s = (brandCode[brand] || 'XX') + Array.from({ length: 9 }, () => alnum[int(0, alnum.length - 1)]).join(''); } while (serials.has(s));
        serials.add(s); return s;
    };

    const assets = units.map((p, i) => {
        const status = statusFor.get(i) || 'Assigned';
        const purchaseDate = warrantyHot.has(i) ? addMonths(addDays(TODAY, int(5, 28)), -p.warrantyMonths) : addDays('2022-02-01', int(0, 1700));
        return {
            id: 'AST-' + pad(i + 1), productId: p.id, serial: serial(p.brand), departmentId: rand() < 0.45 ? departments[0].id : pick(departments).id, status, purchaseDate,
            unitCost: p.unitCost + int(-4, 4) * Math.round(p.unitCost * 0.005), supplierId: pick(suppliers).id, warrantyEnd: addMonths(purchaseDate, p.warrantyMonths),
            locationId: status === 'Assigned' || status === 'Lost' ? null : pick(storage),
            condition: status === 'Retired' ? 'Poor' : status === 'Under Repair' || status === 'On Hold' ? 'Fair' : pick(['New', 'Good', 'Good', 'Good', 'Fair']),
        };
    });

    // ---- Assignments: one active assignment per assigned asset (never two holders) ----
    const activeEmp = employees.filter((e) => e.status === 'active');
    const inactiveEmp = employees.filter((e) => e.status === 'inactive');
    const assignments = [];
    assets.filter((a) => a.status === 'Assigned').forEach((a, i) => {
        const shared = i % 9 === 4;
        let holderType = 'employee', holderId, contactId = null;
        if (i < 2) { holderId = inactiveEmp[i].id; } // inactive employees still holding equipment
        else if (shared) {
            holderType = 'department'; holderId = a.departmentId;
            contactId = pick(activeEmp.filter((e) => e.departmentId === a.departmentId).concat(activeEmp[0])).id;
        } else { holderId = pick(activeEmp).id; }
        const loan = !shared && i % 6 === 1;
        const overdue = loan && i % 12 === 1;
        const holderDept = holderType === 'employee' ? employees.find((e) => e.id === holderId).departmentId : holderId;
        a.locationId = deptFloor[departments.find((d) => d.id === holderDept).name];
        assignments.push({
            id: 'ASN-' + pad(assignments.length + 1), assetId: a.id, holderType, holderId, contactId, kind: loan ? 'loan' : 'permanent',
            startDate: addDays(TODAY, -int(20, 700)), expectedReturn: loan ? (overdue ? addDays(TODAY, -int(3, 40)) : addDays(TODAY, int(5, 60))) : null,
            acknowledged: i % 7 !== 3, status: 'active',
        });
    });
    assets.filter((a) => a.status === 'Lost').forEach((a) => assignments.push({
        id: 'ASN-' + pad(assignments.length + 1), assetId: a.id, holderType: 'employee', holderId: pick(activeEmp).id, contactId: null, kind: 'permanent',
        startDate: addDays(TODAY, -400), expectedReturn: null, acknowledged: true, status: 'closed', endDate: addDays(TODAY, -35),
    }));

    // ---- Supply balances and stock movements (balances are the running result of the movements) ----
    const targets = {
        'Epson 003 Black Ink': 14, 'Epson 003 Cyan Ink': 4, 'HP 85A Toner': 6, 'Brother TN-2380 Toner': 0, 'A4 Bond Paper 80gsm': 42, 'Legal Bond Paper 80gsm': 35,
        'CAT6 Ethernet Cable 2m': 60, 'CAT6 Ethernet Cable 305m Box': 3, 'HDMI Cable 1.8m': 22, 'Microfiber Cleaning Cloth': 18, 'Screen Cleaning Spray 250ml': 7, 'USB Flash Drive 32GB': 9,
    };
    const supplyLocs = ['LOC-06', 'LOC-02', 'LOC-09'];
    const supplyBalances = [], rawMoves = [];
    let rcvN = 0, issN = 0, seq = 0;
    products.filter((p) => p.tracking === 'quantity').forEach((p) => {
        const total = targets[p.name];
        const spread = total < 10 ? 1 : 2;
        const locs = shuffle(supplyLocs).slice(0, spread);
        const parts = spread === 1 ? [total] : [Math.round(total * 0.65), total - Math.round(total * 0.65)];
        locs.forEach((locationId, k) => {
            const T = parts[k];
            const issues = Array.from({ length: int(2, 4) }, () => int(1, Math.max(1, Math.ceil(Math.max(T, p.minStock) / 3))));
            const opening = T + issues.reduce((a, b) => a + b, 0);
            const start = addDays(TODAY, -int(150, 300));
            let running = opening;
            rawMoves.push({ seq: seq++, productId: p.id, locationId, type: 'Received', qty: opening, before: 0, after: opening, date: start, reference: 'RCV-' + pad(++rcvN), note: 'Delivery received and stored' });
            const days = issues.map(() => int(6, 140)).sort((a, b) => a - b);
            issues.forEach((x, n) => {
                const issuedTo = pick(departments);
                rawMoves.push({ seq: seq++, deptId: issuedTo.id, productId: p.id, locationId, type: 'Issued', qty: -x, before: running, after: running - x, date: addDays(start, Math.min(days[n], 149)), reference: 'ISS-' + pad(++issN), note: 'Issued to ' + issuedTo.name });
                running -= x;
            });
            supplyBalances.push({ productId: p.id, locationId, qty: running });
        });
    });
    const issuedDept = new Map();
    const stockMovements = rawMoves.sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq).map((m, i) => { const { seq: _s, deptId, ...rest } = m; if (deptId) { issuedDept.set(m.reference, deptId); } return { id: 'MOV-' + pad(i + 1), ...rest }; });

    // ---- Delivery receipts for the supply stock above (receipt id = the movement's reference) ----
    const receipts = stockMovements.filter((m) => m.type === 'Received').map((m, i) => {
        const prod = products.find((p) => p.id === m.productId);
        const rejected = i % 4 === 3 ? 1 : 0;
        const received = m.qty + rejected;
        const ordered = received + (i % 5 === 0 ? 2 : 0);
        return {
            id: m.reference, supplierId: suppliers[(parseInt(prod.id.slice(4), 10) + i) % suppliers.length].id, poRef: 'PO-2026-' + pad(100 + i, 4), deliveryNo: 'DR-' + (40000 + i * 7),
            deliveryDate: m.date, locationId: m.locationId, receivedBy: i % 3 === 0 ? 'EMP-000001' : 'EMP-000002', notes: '', status: 'Completed', createdAt: m.date,
            lines: [{ productId: prod.id, tracking: 'quantity', ordered, received, accepted: m.qty, rejected, rejectReason: rejected ? 'Damaged packaging' : '', unitCost: prod.unitCost, locationId: m.locationId }],
        };
    });

    // ---- Physical counts: two completed sessions of history; new sessions are created in the app ----
    const physicalCounts = [
        { id: 'CNT-000001', locationId: 'LOC-02', status: 'Completed', startedBy: 'EMP-000002', startedAt: addDays(TODAY, -62) + 'T01:30:00.000Z', completedAt: addDays(TODAY, -62) + 'T07:10:00.000Z', approvedBy: 'EMP-000001', summary: { expectedAssets: 31, observedAssets: 31, supplyLines: 4 }, snapshot: { assets: [], supplies: [] }, observedAssets: [], observedSupplies: {}, events: [], proposals: [] },
        { id: 'CNT-000002', locationId: 'LOC-09', status: 'Completed', startedBy: 'EMP-000002', startedAt: addDays(TODAY, -27) + 'T02:00:00.000Z', completedAt: addDays(TODAY, -27) + 'T06:45:00.000Z', approvedBy: 'EMP-000001', summary: { expectedAssets: 9, observedAssets: 8, supplyLines: 5 }, snapshot: { assets: [], supplies: [] }, observedAssets: [], observedSupplies: {}, events: [],
            proposals: [{ id: 'CNT-000002-P1', type: 'Missing asset', ref: 'Unit not found during count', detail: 'One expected unit was not found; it was located in the next count cycle.', status: 'Rejected', decidedBy: 'EMP-000001', decidedAt: addDays(TODAY, -26) + 'T03:00:00.000Z' }] },
    ];

    // ---- Transactions (deterministic: no further random draws, so everything above stays unchanged) ----
    const asnNo = () => 'ASN-' + pad(assignments.length + 1);
    const empFor = (i) => activeEmp[(i * 4 + 3) % activeEmp.length];
    const ev = (date, status, by, note = '') => ({ date, status, by, note });
    const nameOf = (id) => (employees.find((e) => e.id === id) || {}).name || id;

    // Assignment history: equipment that was issued, used and handed back (the asset is Available again).
    const history = assets.filter((a) => a.status === 'Available' && a.purchaseDate <= addDays(TODAY, -150)).slice(0, 8);
    const returns = [];
    const reasons = ['End of loan period', 'Equipment upgrade', 'No longer needed', 'Employee left the company', 'Replaced after repair', 'Project ended', 'End of loan period', 'Equipment upgrade'];
    history.forEach((a, i) => {
        const holder = empFor(i), loan = i % 2 === 1, portal = i % 3 === 0;
        const startDate = addDays(a.purchaseDate, 10);
        const endDate = [addDays(startDate, 45 + i * 20), addDays(TODAY, -5 - i * 3)].sort()[0];
        const id = asnNo();
        assignments.push({ id, assetId: a.id, holderType: 'employee', holderId: holder.id, contactId: null, kind: loan ? 'loan' : 'permanent', startDate, expectedReturn: loan ? addDays(startDate, 60) : null, acknowledged: true, status: 'closed', endDate, endReason: 'Returned' });
        returns.push({
            id: 'RET-' + pad(returns.length + 1), assignmentId: id, assetId: a.id, holderType: 'employee', holderId: holder.id, reason: reasons[i], notes: '', source: portal ? 'Employee portal' : 'IT staff',
            requestedAt: addDays(endDate, -2), requestedBy: portal ? holder.id : 'EMP-000002', status: 'Completed', receivedAt: endDate, receivedBy: 'EMP-000002',
            inspection: { condition: i % 4 === 3 ? 'Fair' : 'Good', accessoriesComplete: true, dataWiped: null, notes: i % 4 === 3 ? 'Light scratches on the lid.' : '' }, outcome: 'Return to stock', locationId: a.locationId || 'LOC-02',
            events: [ev(addDays(endDate, -2), 'Requested', portal ? holder.name : 'Joshua Garcia', reasons[i]), ev(endDate, 'Completed', 'Joshua Garcia', 'Received and returned to stock')],
        });
    });

    // Open return requests against equipment that is still assigned.
    const activeAsn = assignments.filter((x) => x.status === 'active');
    [[0, 'Employee left the company', 'IT staff', 'Pending'], [4, 'Equipment upgrade', 'Employee portal', 'Pending'], [7, 'No longer needed', 'Employee portal', 'Pending'], [10, 'End of loan period', 'IT staff', 'Pending'], [12, 'Equipment upgrade', 'Employee portal', 'Cancelled']].forEach(([idx, reason, source, status], k) => {
        const x = activeAsn[idx]; if (!x) { return; }
        const requestedAt = addDays(TODAY, -(2 + k * 2));
        const by = source === 'Employee portal' && x.holderType === 'employee' ? x.holderId : 'EMP-000002';
        returns.push({
            id: 'RET-' + pad(returns.length + 1), assignmentId: x.id, assetId: x.assetId, holderType: x.holderType, holderId: x.holderId, reason, notes: '', source, requestedAt, requestedBy: by, status,
            receivedAt: null, receivedBy: null, inspection: null, outcome: '', locationId: null,
            events: [ev(requestedAt, 'Requested', nameOf(by), reason)].concat(status === 'Cancelled' ? [ev(addDays(requestedAt, 1), 'Cancelled', nameOf(by), 'Request withdrawn. The equipment is still needed.')] : []),
        });
    });

    // Transfers: between locations (equipment not assigned) and between holders (equipment in use).
    const transfers = [];
    const free = assets.filter((a) => a.status === 'Available' && a.locationId && !history.includes(a));
    const otherStore = (loc) => (loc === 'LOC-02' ? 'LOC-09' : 'LOC-02');
    const trfNo = () => 'TRF-' + pad(transfers.length + 1);
    free.slice(0, 3).forEach((a, i) => { // completed historical moves; the asset now sits at the destination
        const date = addDays(TODAY, -(40 + i * 17));
        transfers.push({ id: trfNo(), type: 'Location', assetId: a.id, fromLocationId: otherStore(a.locationId), toLocationId: a.locationId, reason: ['Rebalance stock between branches', 'Support the Cebu branch rollout', 'Consolidate storage'][i], requestedBy: 'EMP-000002', requestedAt: date, expectedDate: addDays(date, 5), status: 'Completed', completedAt: addDays(date, 3), events: [ev(date, 'Requested', 'Joshua Garcia'), ev(addDays(date, 1), 'Approved', 'Adrian Mendoza'), ev(addDays(date, 3), 'Completed', 'Joshua Garcia', 'Received at destination')] });
    });
    free.slice(3, 6).forEach((a, i) => { // waiting for approval, or approved and on the way
        const date = addDays(TODAY, -(1 + i * 2)), status = i === 2 ? 'Approved' : 'Pending';
        transfers.push({ id: trfNo(), type: 'Location', assetId: a.id, fromLocationId: a.locationId, toLocationId: otherStore(a.locationId), reason: ['Needed at the Cebu branch', 'Stock level rebalancing', 'Prepare for the Davao office opening'][i], requestedBy: 'EMP-000002', requestedAt: date, expectedDate: addDays(date, 7), status, completedAt: null, events: [ev(date, 'Requested', 'Joshua Garcia')].concat(status === 'Approved' ? [ev(addDays(date, 1), 'Approved', 'Adrian Mendoza', 'Dispatched to destination')] : []) });
    });
    [[activeAsn[2], 'Pending', 'Handover to a new team member', 1], [activeAsn[6], 'Rejected', 'Requested by the previous owner', 5], [activeAsn[9], 'Cancelled', 'Team reshuffle was postponed', 8]].forEach(([x, status, reason, ago]) => {
        if (!x) { return; }
        const to = activeEmp.find((e) => !(x.holderType === 'employee' && e.id === x.holderId)) || activeEmp[0];
        const date = addDays(TODAY, -ago);
        const tail = status === 'Rejected' ? [ev(addDays(date, 1), 'Rejected', 'Adrian Mendoza', 'The current holder still needs the equipment.')] : status === 'Cancelled' ? [ev(addDays(date, 1), 'Cancelled', 'Joshua Garcia', 'Plan postponed')] : [];
        transfers.push({ id: trfNo(), type: 'Holder', assetId: x.assetId, assignmentId: x.id, fromHolderType: x.holderType, fromHolderId: x.holderId, toHolderType: 'employee', toHolderId: to.id, toContactId: null, reason, requestedBy: 'EMP-000002', requestedAt: date, expectedDate: addDays(date, 3), status, completedAt: null, events: [ev(date, 'Requested', 'Joshua Garcia')].concat(tail) });
    });

    // Supply issuances: one per recorded issue movement (id = the movement reference), plus requests still waiting to be issued.
    const empInDept = (depId) => activeEmp.find((e) => e.departmentId === depId) || activeEmp[0];
    const issuances = stockMovements.filter((m) => m.type === 'Issued').map((m) => {
        const depId = issuedDept.get(m.reference), who = empInDept(depId);
        return {
            id: m.reference, departmentId: depId, recipientId: who.id, requestedBy: who.id, requestedAt: m.date, issuedBy: 'EMP-000002', issuedAt: m.date, purpose: 'Regular office use', notes: '', status: 'Completed',
            lines: [{ productId: m.productId, qty: -m.qty, allocations: [{ locationId: m.locationId, qty: -m.qty, movementId: m.id }] }],
            events: [ev(m.date, 'Requested', who.name), ev(m.date, 'Completed', 'Joshua Garcia', 'Issued from stock')],
        };
    });
    const prodId = (name) => products.find((p) => p.name === name).id;
    let issNext = issN;
    [
        ['Information Technology', 'Epson 003 Black Ink', 2, 'Refill the IT print station', 1, 'Pending'], ['Human Resources', 'A4 Bond Paper 80gsm', 10, 'Onboarding packets', 2, 'Pending'],
        ['Marketing', 'HDMI Cable 1.8m', 3, 'Conference room displays', 3, 'Pending'], ['Operations', 'Brother TN-2380 Toner', 2, 'Operations floor printer is out of toner', 4, 'Pending'],
        ['Finance', 'Microfiber Cleaning Cloth', 4, 'Monthly cleaning supplies', 12, 'Cancelled'],
    ].forEach(([dep, prod, qty, purpose, ago, status]) => {
        const d = departments.find((x) => x.name === dep), who = empInDept(d.id), date = addDays(TODAY, -ago);
        issuances.push({
            id: 'ISS-' + pad(++issNext), departmentId: d.id, recipientId: who.id, requestedBy: who.id, requestedAt: date, issuedBy: null, issuedAt: null, purpose, notes: '', status,
            lines: [{ productId: prodId(prod), qty, allocations: [] }],
            events: [ev(date, 'Requested', who.name)].concat(status === 'Cancelled' ? [ev(addDays(date, 1), 'Cancelled', who.name, 'No longer needed')] : []),
        });
    });

    // ---- Maintenance: incidents, repairs and retirements (deterministic; consistent with the asset statuses above) ----
    const incidents = [], repairs = [], retirements = [];
    const incNo = () => 'INC-' + pad(incidents.length + 1), repNo = () => 'REP-' + pad(repairs.length + 1), rtrNo = () => 'RTR-' + pad(retirements.length + 1);
    const techs = ['EMP-000002', 'EMP-000010'];
    const prodOf = (a) => products.find((p) => p.id === a.productId);
    const bookValue = (a) => Math.max(0, Math.round(a.unitCost * (1 - Math.max(0, (new Date(TODAY) - new Date(a.purchaseDate)) / 86400000 / 365) / 5)));
    const faults = ['Battery swelling; will not hold a charge', 'Screen flickers and shows vertical lines', 'Does not power on after a power surge', 'Keyboard keys unresponsive', 'Overheats and shuts down under load', 'Paper jams and streaky prints'];

    // Open repairs for the equipment that is "Under Repair"
    const underRepair = assets.filter((a) => a.status === 'Under Repair');
    const repairPlan = [['Vendor', 'In Progress', 12, 6, 4800], ['Internal', 'Awaiting Parts', 20, 10, 1500], ['Vendor', 'Requested', 2, 14, 6200], ['Internal', 'In Progress', 7, -2, 900], ['Vendor', 'Awaiting Parts', 33, -5, 8800], ['Warranty claim', 'In Progress', 5, 3, 0]];
    underRepair.forEach((a, i) => {
        const [type0, status, ago, expectedIn, estimate] = repairPlan[i];
        const type = type0 === 'Warranty claim' && a.warrantyEnd < TODAY ? 'Vendor' : type0;
        const openedAt = addDays(TODAY, -ago), reporter = empFor(i + 10), fault = faults[i % faults.length], tech = techs[i % 2];
        const iid = incNo(), rid = repNo();
        const vendor = type === 'Internal' ? null : suppliers[(i * 3 + 1) % suppliers.length].id;
        incidents.push({ id: iid, assetId: a.id, reportedBy: reporter.id, reportedAt: addDays(openedAt, -1), type: 'Fault', severity: ['High', 'Medium', 'Medium', 'Low', 'High', 'Medium'][i], description: fault, status: 'In Progress', assignedTo: tech, resolution: '', resolvedAt: null, repairId: rid,
            events: [ev(addDays(openedAt, -1), 'Reported', reporter.name, fault), ev(openedAt, 'In Progress', nameOf(tech), 'Repair ' + rid + ' opened')] });
        repairs.push({ id: rid, assetId: a.id, incidentId: iid, type, vendorId: vendor, fault, status, openedAt, openedBy: tech, expectedDate: addDays(TODAY, expectedIn), estimate, finalCost: null, completedAt: null, outcome: '', conditionAfter: '', notes: '',
            events: [ev(openedAt, 'Requested', nameOf(tech), fault)].concat(status === 'Requested' ? [] : [ev(addDays(openedAt, 1), 'In Progress', nameOf(tech), type === 'Internal' ? 'Diagnosis started' : 'Sent to vendor')]).concat(status === 'Awaiting Parts' ? [ev(addDays(openedAt, 4), 'Awaiting Parts', nameOf(tech), 'Replacement part on order')] : []) });
    });

    // Completed repairs on equipment that is back in use
    assets.filter((a) => a.status === 'Available').slice(10, 14).forEach((a, i) => {
        const ago = 120 - i * 22, openedAt = addDays(TODAY, -ago), completedAt = addDays(openedAt, 9 + i * 3);
        const type = i < 2 && a.warrantyEnd >= addDays(TODAY, -ago) ? 'Warranty claim' : i % 2 ? 'Internal' : 'Vendor', tech = techs[i % 2], rid = repNo(), iid = incNo(), reporter = empFor(i + 3);
        incidents.push({ id: iid, assetId: a.id, reportedBy: reporter.id, reportedAt: addDays(openedAt, -2), type: 'Fault', severity: 'Medium', description: faults[(i + 2) % faults.length], status: 'Resolved', assignedTo: tech, resolution: 'Repaired and tested', resolvedAt: completedAt, repairId: rid,
            events: [ev(addDays(openedAt, -2), 'Reported', reporter.name, faults[(i + 2) % faults.length]), ev(openedAt, 'In Progress', nameOf(tech), 'Repair ' + rid + ' opened'), ev(completedAt, 'Resolved', nameOf(tech), 'Repaired and tested')] });
        repairs.push({ id: rid, assetId: a.id, incidentId: iid, type, vendorId: type === 'Internal' ? null : suppliers[(i + 2) % suppliers.length].id, fault: faults[(i + 2) % faults.length], status: 'Completed', openedAt, openedBy: tech, expectedDate: addDays(openedAt, 14), estimate: 2000 + i * 700, finalCost: type === 'Warranty claim' ? 0 : 1800 + i * 650, completedAt, outcome: 'Repaired', conditionAfter: 'Good', notes: 'Tested for 24 hours before release.',
            events: [ev(openedAt, 'Requested', nameOf(tech), faults[(i + 2) % faults.length]), ev(addDays(openedAt, 1), 'In Progress', nameOf(tech)), ev(completedAt, 'Completed', nameOf(tech), 'Repaired')] });
    });

    // Retired equipment: completed retirements (the first two were beyond repair)
    const retiredAssets = assets.filter((a) => a.status === 'Retired');
    const methods = ['Recycle', 'Disposal', 'Donation', 'Recycle', 'Sale'], rReasons = ['Beyond economic repair', 'End of life', 'Obsolete', 'End of life', 'Obsolete'];
    retiredAssets.forEach((a, i) => {
        const proposedAt = addDays(TODAY, -(70 + i * 24)), completedAt = addDays(proposedAt, 8), dataBearing = prodOf(a).dataBearing;
        if (i < 2) {
            const rid = repNo();
            repairs.push({ id: rid, assetId: a.id, incidentId: null, type: 'Vendor', vendorId: suppliers[i + 4].id, fault: faults[(i + 4) % faults.length], status: 'Unrepairable', openedAt: addDays(proposedAt, -20), openedBy: 'EMP-000002', expectedDate: addDays(proposedAt, -8), estimate: 6500, finalCost: 500, completedAt: addDays(proposedAt, -6), outcome: 'Unrepairable', conditionAfter: 'Poor', notes: 'Repair cost exceeds the remaining value.',
                events: [ev(addDays(proposedAt, -20), 'Requested', 'Joshua Garcia', faults[(i + 4) % faults.length]), ev(addDays(proposedAt, -6), 'Unrepairable', 'Joshua Garcia', 'Repair cost exceeds the remaining value.')] });
        }
        retirements.push({ id: rtrNo(), assetId: a.id, reason: rReasons[i], method: methods[i], proposedBy: 'EMP-000002', proposedAt, status: 'Completed', approvedBy: 'EMP-000001', approvedAt: addDays(proposedAt, 2), completedAt, dataWiped: dataBearing ? true : null, certificateRef: dataBearing ? 'DW-2026-' + pad(40 + i, 4) : '', notes: '', bookValue: Math.round(a.unitCost * 0.05),
            events: [ev(proposedAt, 'Proposed', 'Joshua Garcia', rReasons[i]), ev(addDays(proposedAt, 2), 'Approved', 'Adrian Mendoza'), ev(completedAt, 'Completed', 'Joshua Garcia', methods[i])] });
    });
    // Open retirement proposals for equipment on hold
    const onHold = assets.filter((a) => a.status === 'On Hold');
    [['Proposed', 'End of life', 'Recycle', 3], ['Approved', 'Obsolete', 'Donation', 9], ['Rejected', 'Obsolete', 'Disposal', 20]].forEach(([status, reason, method, ago], i) => {
        const a = onHold[i]; if (!a) { return; }
        const proposedAt = addDays(TODAY, -ago);
        const tail = status === 'Approved' ? [ev(addDays(proposedAt, 1), 'Approved', 'Adrian Mendoza')] : status === 'Rejected' ? [ev(addDays(proposedAt, 2), 'Rejected', 'Adrian Mendoza', 'Still useful as a spare unit.')] : [];
        retirements.push({ id: rtrNo(), assetId: a.id, reason, method, proposedBy: 'EMP-000002', proposedAt, status, approvedBy: status === 'Approved' ? 'EMP-000001' : null, approvedAt: status === 'Approved' ? addDays(proposedAt, 1) : null, completedAt: null, dataWiped: null, certificateRef: '', notes: '', bookValue: bookValue(a),
            events: [ev(proposedAt, 'Proposed', 'Joshua Garcia', reason)].concat(tail) });
    });

    // Lost equipment: resolved loss incidents
    assets.filter((a) => a.status === 'Lost').forEach((a, i) => {
        const closed = assignments.find((x) => x.assetId === a.id && x.status === 'closed'), reporter = employees.find((e) => e.id === (closed ? closed.holderId : 'EMP-000003'));
        const reportedAt = addDays(TODAY, -(42 + i * 3)), resolvedAt = addDays(TODAY, -35);
        incidents.push({ id: incNo(), assetId: a.id, reportedBy: reporter.id, reportedAt, type: 'Loss', severity: 'High', description: 'Equipment could not be found after an office move.', status: 'Resolved', assignedTo: 'EMP-000002', resolution: 'Declared lost after a search', resolvedAt, repairId: null,
            events: [ev(reportedAt, 'Reported', reporter.name, 'Equipment could not be found after an office move.'), ev(resolvedAt, 'Resolved', 'Joshua Garcia', 'Declared lost after a search')] });
    });

    // Incidents on equipment that is currently in use
    const inc = [
        ['Damage', 'High', 'Open', 'Cracked screen after the laptop fell off a desk.'], ['Fault', 'Medium', 'Open', 'Wi-Fi keeps disconnecting every few minutes.'], ['Software issue', 'Low', 'Open', 'Operating system updates fail with an error.'],
        ['Fault', 'Critical', 'In Progress', 'Will not start; a burning smell was reported.'], ['Performance', 'Medium', 'In Progress', 'Very slow, even right after a restart.'],
        ['Accessory missing', 'Low', 'Resolved', 'Charger was not returned with the laptop.'], ['Fault', 'Medium', 'Resolved', 'Trackpad stopped responding.'], ['Software issue', 'Low', 'Resolved', 'Cannot sign in to the company VPN.'],
    ];
    inc.forEach(([type, severity, status, description], i) => {
        const x = activeAsn[14 + i]; if (!x) { return; }
        const holder = x.holderType === 'employee' ? employees.find((e) => e.id === x.holderId) : employees.find((e) => e.id === x.contactId);
        const reportedAt = addDays(TODAY, -(severity === 'Critical' ? 1 : 2 + i * 3)), tech = techs[i % 2];
        const ev2 = [ev(reportedAt, 'Reported', holder.name, description)];
        let resolvedAt = null, resolution = '';
        if (status !== 'Open') { ev2.push(ev(addDays(reportedAt, 1), 'In Progress', nameOf(tech), 'Assigned for diagnosis')); }
        if (status === 'Resolved') { resolvedAt = addDays(reportedAt, 3); resolution = ['Replacement charger issued', 'Trackpad driver reinstalled', 'VPN profile reset'][i - 5]; ev2.push(ev(resolvedAt, 'Resolved', nameOf(tech), resolution)); }
        incidents.push({ id: incNo(), assetId: x.assetId, reportedBy: holder.id, reportedAt, type, severity, description, status, assignedTo: status === 'Open' ? null : tech, resolution, resolvedAt, repairId: null, events: ev2 });
    });

    // ---- IT clearance (offboarding checklists) ----
    const CLEARANCE_ITEMS = [['equipment', 'Return or account for all assigned equipment', true], ['supplies', 'Return unused consumables and supplies', false], ['accounts', 'Disable system accounts and e-mail', false], ['data', 'Back up and hand over work data', false], ['access', 'Collect ID badge and access cards', false], ['signoff', 'IT manager sign-off', false]];
    const newItems = () => CLEARANCE_ITEMS.map(([key, label, auto]) => ({ key, label, auto, status: 'Pending', doneAt: null, doneBy: null, note: '' }));
    const clearances = [];
    const clrNo = () => 'CLR-' + pad(clearances.length + 1);
    const done = (items, keys, date) => items.forEach((it) => { if (keys.includes(it.key)) { Object.assign(it, { status: 'Done', doneAt: date, doneBy: 'EMP-000002' }); } });
    employees.filter((e) => e.status === 'inactive').forEach((e, i) => {
        const lastDay = addDays(TODAY, -(20 + i * 12)), items = newItems();
        done(items, i === 0 ? ['supplies', 'accounts', 'data'] : ['accounts'], addDays(lastDay, 1));
        clearances.push({ id: clrNo(), employeeId: e.id, reason: i === 0 ? 'Resignation' : 'Termination', lastDay, status: 'In Progress', startedAt: addDays(lastDay, -3), startedBy: 'EMP-000001', completedAt: null, items,
            events: [ev(addDays(lastDay, -3), 'Started', 'Adrian Mendoza', 'Clearance opened'), ev(addDays(lastDay, 1), 'Checklist', 'Joshua Garcia', i === 0 ? 'Supplies, accounts and data done' : 'Accounts disabled')] });
    });
    const leaver = activeEmp[20], withdrawn = activeEmp[25];
    clearances.push({ id: clrNo(), employeeId: leaver.id, reason: 'Resignation', lastDay: addDays(TODAY, 14), status: 'Pending', startedAt: addDays(TODAY, -2), startedBy: 'EMP-000001', completedAt: null, items: newItems(), events: [ev(addDays(TODAY, -2), 'Scheduled', 'Adrian Mendoza', 'Last working day ' + addDays(TODAY, 14))] });
    clearances.push({ id: clrNo(), employeeId: withdrawn.id, reason: 'Resignation', lastDay: addDays(TODAY, -5), status: 'Cancelled', startedAt: addDays(TODAY, -25), startedBy: 'EMP-000001', completedAt: null, items: newItems(), events: [ev(addDays(TODAY, -25), 'Scheduled', 'Adrian Mendoza'), ev(addDays(TODAY, -8), 'Cancelled', 'Adrian Mendoza', 'Resignation was withdrawn.')] });

    const base = { revision: SEED_REVISION, today: TODAY, departments, locations, employees, categories, suppliers, products, assets, assignments, supplyBalances, stockMovements, receipts, physicalCounts, issuances, transfers, returns, incidents, repairs, retirements, clearances, receiptDrafts: [], audit: [] };
    return { ...base, ...buildPortalData(base, addDays) };
}
