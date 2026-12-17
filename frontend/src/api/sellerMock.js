// In-memory seller fixtures. Loaded only after the development-only opt-in.
const initial = {
  storageSites: [
    { yardId: '1', yardName: 'Cairo Customs Central Yard', location: 'Nasr City, Cairo' },
    { yardId: '2', yardName: 'Alexandria Port Gate 14 Yard', location: 'Alexandria' },
  ],
  governmentBodies: [
    { bodyId: '1', bodyName: 'Egyptian Customs Authority', contactInformation: 'Cairo' },
    { bodyId: '2', bodyName: 'Ministry of Finance — General Authority for Government Services', contactInformation: 'Cairo' },
  ],
  lots: [
    { lotId: '101', lotType: 'SINGLE', lotStatus: 'AVAILABLE', storageSite: { yardId: '1', yardName: 'Cairo Customs Central Yard', location: 'Nasr City, Cairo' }, items: [{ itemId: '1001', lotId: '101', itemType: 'CAR', itemStatus: 'IN_YARD', description: '2020 Toyota Corolla, white', chassisNumber: 'JTDBR32E202010001', engineCc: 1600, condition: 'Good', bodyId: '1' }] },
    { lotId: '102', lotType: 'BULK', lotStatus: 'AVAILABLE', storageSite: { yardId: '2', yardName: 'Alexandria Port Gate 14 Yard', location: 'Alexandria' }, items: [{ itemId: '1002', lotId: '102', itemType: 'CAR', itemStatus: 'IN_YARD', description: '2018 Hyundai Elantra, silver', chassisNumber: 'KMHD841CBJU000102', engineCc: 1600, condition: 'Fair' }, { itemId: '1003', lotId: '102', itemType: 'CAR', itemStatus: 'IN_YARD', description: '2017 Kia Cerato, blue', chassisNumber: 'KNAFK412BH500103', engineCc: 1600, condition: 'Fair' }] },
    { lotId: '103', lotType: 'SCRAP', lotStatus: 'AVAILABLE', storageSite: { yardId: '1', yardName: 'Cairo Customs Central Yard', location: 'Nasr City, Cairo' }, items: [{ itemId: '1004', lotId: '103', itemType: 'SCRAP', itemStatus: 'IN_YARD', description: 'Mixed vehicle body scrap', materialType: 'Steel', estimatedWeight: '1250.50' }] },
    { lotId: '104', lotType: 'SINGLE', lotStatus: 'LISTED', storageSite: { yardId: '1', yardName: 'Cairo Customs Central Yard', location: 'Nasr City, Cairo' }, items: [{ itemId: '1005', lotId: '104', itemType: 'CAR', itemStatus: 'IN_YARD', description: '2019 Nissan Sunny, white', chassisNumber: 'NISSAN2019100104', engineCc: 1500 }] },
    { lotId: '105', lotType: 'SINGLE', lotStatus: 'LISTED', storageSite: { yardId: '1', yardName: 'Cairo Customs Central Yard', location: 'Nasr City, Cairo' }, items: [{ itemId: '1006', lotId: '105', itemType: 'CAR', itemStatus: 'IN_YARD', description: '2021 Chevrolet Optra, grey', chassisNumber: 'CHEV2021100105', engineCc: 1500 }] },
    { lotId: '106', lotType: 'SINGLE', lotStatus: 'LISTED', storageSite: { yardId: '2', yardName: 'Alexandria Port Gate 14 Yard', location: 'Alexandria' }, items: [{ itemId: '1007', lotId: '106', itemType: 'CAR', itemStatus: 'IN_YARD', description: '2018 Renault Logan, red', chassisNumber: 'RENAULT201810106', engineCc: 1600 }] },
    { lotId: '107', lotType: 'SINGLE', lotStatus: 'SOLD', storageSite: { yardId: '1', yardName: 'Cairo Customs Central Yard', location: 'Nasr City, Cairo' }, items: [{ itemId: '1008', lotId: '107', itemType: 'CAR', itemStatus: 'IN_YARD', description: '2016 Peugeot 301, black', chassisNumber: 'PEUGEOT201610107', engineCc: 1600 }] },
    { lotId: '108', lotType: 'SINGLE', lotStatus: 'SOLD', storageSite: { yardId: '2', yardName: 'Alexandria Port Gate 14 Yard', location: 'Alexandria' }, items: [{ itemId: '1009', lotId: '108', itemType: 'CAR', itemStatus: 'RELEASED', description: '2017 Skoda Octavia, blue', chassisNumber: 'SKODA201710108', engineCc: 1400 }] },
  ],
  sessions: [
    { sessionId: '201', sessionType: 'SINGLE_VEHICLES', sessionStatus: 'DRAFT', startTime: future(14), endTime: future(15), depositAmount: '5000', listings: [{ listingId: '301', sessionId: '201', lotId: '104', lotType: 'SINGLE', startingPrice: '180000', minBidIncrement: '5000', listingStatus: 'SCHEDULED' }] },
    { sessionId: '202', sessionType: 'SINGLE_VEHICLES', sessionStatus: 'CLOSED', startTime: future(-4), endTime: future(-3), depositAmount: '5000', listings: [
      { listingId: '302', sessionId: '202', lotId: '105', lotType: 'SINGLE', startingPrice: '210000', minBidIncrement: '5000', listingStatus: 'PENDING_APPROVAL', winningPrice: '235000', winDate: future(-3), approvalStatus: 'PENDING', winnerBidderId: 'B-0041' },
      { listingId: '303', sessionId: '202', lotId: '106', lotType: 'SINGLE', startingPrice: '160000', minBidIncrement: '5000', listingStatus: 'PENDING_APPROVAL', winningPrice: '185000', winDate: future(-3), approvalStatus: 'PENDING', winnerBidderId: 'B-0088' },
      { listingId: '304', sessionId: '202', lotId: '107', lotType: 'SINGLE', startingPrice: '120000', minBidIncrement: '2500', listingStatus: 'PAID', winningPrice: '145000', winDate: future(-3), approvalStatus: 'APPROVED', winnerBidderId: 'B-0027' },
      { listingId: '305', sessionId: '202', lotId: '108', lotType: 'SINGLE', startingPrice: '230000', minBidIncrement: '5000', listingStatus: 'PAID', winningPrice: '260000', winDate: future(-3), approvalStatus: 'APPROVED', winnerBidderId: 'B-0064' },
    ] },
  ], passes: [{ releasePassId: '401', releasePassCode: 'RP-A1B2C3D4E5F6', releaseStatus: 'ISSUED', listingId: '305', sessionId: '202', lotId: '108', lotType: 'SINGLE', winnerBidderId: 'B-0064', winningPrice: 260000, issueDate: future(-2), lot: null }],
};
function future(days) { return new Date(Date.now() + days * 86400000).toISOString(); }
let state;
let nextLot; let nextItem; let nextSession; let nextListing; let nextPass;
export function resetSellerMock() {
  state = structuredClone(initial);
  state.passes[0].lot = structuredClone(state.lots.find((l) => l.lotId === '108'));
  nextLot = 109; nextItem = 1010; nextSession = 203; nextListing = 306; nextPass = 402;
}
resetSellerMock();
function fail(message, status = 400) { const error = new Error(message); error.status = status; throw error; }
function lot(id) { const found = state.lots.find((l) => l.lotId === String(id)); if (!found) fail('Lot not found.', 404); return found; }
function session(id) { const found = state.sessions.find((s) => s.sessionId === String(id)); if (!found) fail('Session not found.', 404); return found; }
function listing(id) { for (const s of state.sessions) { const found = s.listings.find((l) => l.listingId === String(id)); if (found) return { session: s, listing: found }; } fail('Listing not found.', 404); }
function assertUniqueChassis(chassisNumber, excludeItemId = null) {
  const normalized = String(chassisNumber || '').trim().toLowerCase();
  if (!normalized) fail('Chassis number is required.');
  const conflict = state.lots.some((existingLot) => existingLot.items.some((item) =>
    String(item.itemId) !== String(excludeItemId) &&
    item.itemType === 'CAR' &&
    String(item.chassisNumber || '').trim().toLowerCase() === normalized));
  if (conflict) fail('Chassis number must be unique across all lots.', 409);
}
function validateMoneyString(value) {
  const normalized = String(value ?? '').trim();
  return /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(normalized) && /[1-9]/.test(normalized);
}
export async function fetchStorageSites() { return structuredClone(state.storageSites); }
export async function fetchGovernmentBodies() { return structuredClone(state.governmentBodies); }
export async function fetchSellerLots(filters = {}) {
  const q = String(filters.search || '').toLowerCase();
  const rows = state.lots.filter((l) => {
    const matchesType = filters.lotType === 'ALL' || l.lotType === filters.lotType;
    const matchesStatus = filters.lotStatus === 'ALL' || l.lotStatus === filters.lotStatus;
    const matchesYard = !filters.yardId || l.storageSite?.yardId === String(filters.yardId);
    const searchable = [l.lotId, l.lotType, l.storageSite?.yardName, ...l.items.flatMap((i) => [i.description, i.chassisNumber, i.materialType])];
    const matchesSearch = !q || searchable.some((v) => String(v || '').toLowerCase().includes(q));
    return matchesType && matchesStatus && matchesYard && matchesSearch;
  });
  return structuredClone(rows);
}
export async function createSellerLot(payload) {
  if (!['SINGLE', 'BULK', 'SCRAP'].includes(payload.lotType)) fail('Invalid lot type.');
  const items = payload.items || []; const countOk = payload.lotType === 'SINGLE' ? items.length === 1 : payload.lotType === 'BULK' ? items.length >= 2 : items.length >= 1;
  if (!countOk) fail('The number of items does not meet the lot type requirements.');
  const chassis = new Set();
  const clean = items.map((item) => {
    const type = payload.lotType === 'SCRAP' ? 'SCRAP' : 'CAR';
    if (!item.description?.trim()) fail('Item description is required.');
    if (type === 'CAR') { const key = String(item.chassisNumber || '').trim().toLowerCase(); if (!key || chassis.has(key)) fail('Chassis number is required and must be unique.'); chassis.add(key); }
    else if (!item.materialType || !(Number(item.estimatedWeight) > 0) || !/^\d+(\.\d{1,2})?$/.test(String(item.estimatedWeight))) fail('Valid scrap material and weight are required.');
    if (item.itemType !== type) fail(`Lot items must use itemType ${type}.`);
    if (type === 'CAR') assertUniqueChassis(item.chassisNumber);
    return { ...item, itemId: String(nextItem++), lotId: null, yardId: String(payload.yardId), itemType: type, itemStatus: 'IN_YARD' };
  });
  const site = state.storageSites.find((s) => s.yardId === String(payload.yardId)); if (!site) fail('Storage site not found.');
  const made = { lotId: String(nextLot++), lotType: payload.lotType, lotStatus: 'AVAILABLE', storageSite: structuredClone(site), items: clean };
  made.items.forEach((item) => { item.lotId = made.lotId; });
  state.lots.push(made); return structuredClone(made);
}
export async function updateSellerLotYard(id, yardId) { const l = lot(id); if (l.lotStatus !== 'AVAILABLE') fail('Only AVAILABLE lots can be moved.'); const site = state.storageSites.find((s) => s.yardId === String(yardId)); if (!site) fail('Storage site not found.'); l.storageSite = structuredClone(site); l.items.forEach((item) => { item.yardId = site.yardId; }); return structuredClone(l); }
export async function deleteSellerLot(id) { const l = lot(id); if (l.lotStatus !== 'AVAILABLE' || state.sessions.some((s) => s.listings.some((x) => x.lotId === l.lotId))) fail('Only AVAILABLE lots with no listing history can be deleted.'); state.lots = state.lots.filter((x) => x !== l); }
export async function addItemToSellerLot(id, payload) { const l = lot(id); if (l.lotStatus !== 'AVAILABLE') fail('Lot must be AVAILABLE.'); if (l.lotType === 'SINGLE') fail('SINGLE lots must contain exactly one item.'); const type = l.lotType === 'SCRAP' ? 'SCRAP' : 'CAR'; if (payload.itemType !== type) fail(`Lot items must use itemType ${type}.`); if (type === 'CAR') assertUniqueChassis(payload.chassisNumber); const item = { ...payload, itemId: String(nextItem++), lotId: l.lotId, yardId: l.storageSite.yardId, itemType: type, itemStatus: 'IN_YARD' }; l.items.push(item); return structuredClone(item); }
export async function updateSellerItem(id, payload) { const found = state.lots.flatMap((l) => l.items.map((i) => ({ l, i }))).find(({ i }) => i.itemId === String(id)); if (!found) fail('Item not found.', 404); if (found.l.lotStatus !== 'AVAILABLE') fail('Lot must be AVAILABLE.'); const car = ['chassisNumber', 'engineCc', 'condition'].some((k) => k in payload); const scrap = ['materialType', 'estimatedWeight'].some((k) => k in payload); if (found.i.itemType === 'CAR' && scrap) fail('Scrap fields cannot be updated on a CAR item.'); if (found.i.itemType === 'SCRAP' && car) fail('Car fields cannot be updated on a SCRAP item.'); if (found.i.itemType === 'CAR' && payload.chassisNumber !== undefined) assertUniqueChassis(payload.chassisNumber, found.i.itemId); Object.assign(found.i, payload); return structuredClone(found.i); }
export async function deleteSellerItem(id) { for (const l of state.lots) { const i = l.items.find((x) => x.itemId === String(id)); if (i) { if (l.lotStatus !== 'AVAILABLE') fail('Lot must be AVAILABLE.'); const minimum = l.lotType === 'SINGLE' ? 1 : l.lotType === 'BULK' ? 2 : 1; if (l.items.length - 1 < minimum) fail(`${l.lotType} lots cannot contain fewer than ${minimum} item${minimum === 1 ? '' : 's'}.`); l.items = l.items.filter((x) => x !== i); return; } } fail('Item not found.', 404); }
export async function fetchManagedSessions({ status = 'ALL', search = '' } = {}) { const q = search.toLowerCase(); return structuredClone(state.sessions.filter((s) => (status === 'ALL' || s.sessionStatus === status) && (!q || [s.sessionId, s.sessionType, s.sessionStatus, ...s.listings.map((l) => l.lotId)].some((x) => String(x).toLowerCase().includes(q))))); }
export async function createSellerSession(payload) { const s = { ...payload, sessionId: String(nextSession++), sessionStatus: 'DRAFT', depositAmount: String(payload.depositAmount), listings: [] }; state.sessions.push(s); return structuredClone(s); }
export async function updateSellerSession(id, payload) { const s = session(id); if (s.sessionStatus !== 'DRAFT') fail('Only DRAFT sessions can be edited.'); Object.assign(s, payload); return structuredClone(s); }
export async function deleteSellerSession(id) { const s = session(id); if (s.sessionStatus !== 'DRAFT') fail('Only DRAFT sessions can be deleted.'); for (const x of s.listings) lot(x.lotId).lotStatus = 'AVAILABLE'; state.sessions = state.sessions.filter((x) => x !== s); }
export async function submitSellerSession(id) { const s = session(id); if (s.sessionStatus !== 'DRAFT' || new Date(s.startTime) <= Date.now() || !s.listings.length) fail('A DRAFT session needs a future start time and at least one listing.'); s.sessionStatus = 'PENDING_APPROVAL'; return structuredClone(s); }
export async function attachLotToSession(id, payload) { const s = session(id); const l = lot(payload.lotId); if (s.sessionStatus !== 'DRAFT' || l.lotStatus !== 'AVAILABLE') fail('A DRAFT session and AVAILABLE lot are required.'); if ((s.sessionType === 'SINGLE_VEHICLES' && l.lotType !== 'SINGLE') || (s.sessionType === 'BULK_AND_SCRAP' && !['BULK', 'SCRAP'].includes(l.lotType))) fail('Lot type is incompatible with this session.'); if (!(Number(payload.startingPrice) > Number(s.depositAmount))) fail('Starting price must exceed the session deposit.'); const x = { ...payload, listingId: String(nextListing++), sessionId: s.sessionId, lotId: l.lotId, lotType: l.lotType, startingPrice: String(payload.startingPrice), minBidIncrement: String(payload.minBidIncrement), listingStatus: 'SCHEDULED' }; s.listings.push(x); l.lotStatus = 'LISTED'; return structuredClone(x); }
export async function updateDraftListing(id, listingId, payload) { const s = session(id); if (s.sessionStatus !== 'DRAFT') fail('Session must be DRAFT.'); const x = s.listings.find((l) => l.listingId === String(listingId)); if (!x) fail('Listing not found.', 404); const startingPrice = payload.startingPrice ?? x.startingPrice; const increment = payload.minBidIncrement ?? x.minBidIncrement; if (!validateMoneyString(startingPrice)) fail('Starting price must be positive with at most two decimals.'); if (!validateMoneyString(increment)) fail('Minimum bid increment must be positive with at most two decimals.'); if (Number(startingPrice) <= Number(s.depositAmount)) fail('Starting price must exceed the session deposit.'); Object.assign(x, payload); return structuredClone(x); }
export async function removeLotFromSession(id, listingId) { const s = session(id); if (s.sessionStatus !== 'DRAFT') fail('Session must be DRAFT.'); const x = s.listings.find((l) => l.listingId === String(listingId)); if (!x) fail('Listing not found.', 404); lot(x.lotId).lotStatus = 'AVAILABLE'; s.listings = s.listings.filter((l) => l !== x); }
export async function approveListingWinner(id) { const { listing: x } = listing(id); if (x.listingStatus !== 'PENDING_APPROVAL' || x.approvalStatus !== 'PENDING') fail('Winner is not pending approval.'); x.listingStatus = 'AWAITING_DOWN_PAYMENT'; x.approvalStatus = 'APPROVED'; x.approvalDate = new Date().toISOString(); return { listing: structuredClone(x), payments: [] }; }
export async function rejectListingWinner(id) { const { listing: x } = listing(id); if (x.listingStatus !== 'PENDING_APPROVAL' || x.approvalStatus !== 'PENDING') fail('Winner is not pending approval.'); x.listingStatus = 'REJECTED'; x.approvalStatus = 'REJECTED'; lot(x.lotId).lotStatus = 'AVAILABLE'; return structuredClone(x); }
export async function fetchListingReleasePass(id) { const pass = state.passes.find((p) => p.listingId === String(id)); return pass ? structuredClone(pass) : null; }
export async function issueListingReleasePass(id) { const { listing: x, session: s } = listing(id); if (x.listingStatus !== 'PAID') fail('Release passes can only be issued for PAID listings.'); if (state.passes.some((p) => p.listingId === x.listingId)) fail('Release pass already issued.', 409); const l = lot(x.lotId); l.items.forEach((i) => { i.itemStatus = 'RELEASED'; }); const pass = { releasePassId: String(nextPass++), releasePassCode: `RP-${Math.random().toString(16).slice(2, 14).toUpperCase().padEnd(12, '0')}`, releaseStatus: 'ISSUED', listingId: x.listingId, sessionId: s.sessionId, lotId: l.lotId, lotType: l.lotType, winnerBidderId: x.winnerBidderId, winningPrice: Number(x.winningPrice), issueDate: new Date().toISOString(), lot: structuredClone(l) }; state.passes.push(pass); return { releasePass: structuredClone(pass) }; }
export async function verifyReleasePassCode(code) { const pass = state.passes.find((p) => p.releasePassCode === code); if (!pass) fail('Release pass not found.', 404); return { releasePass: structuredClone(pass) }; }
