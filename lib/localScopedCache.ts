import { openDB, DBSchema, IDBPDatabase } from 'idb';
import { DataScope, getDataScopeKey, ScopedAppData } from './scopedDataFetch';
import type { Activity, IPO, Subproject } from '../constants';
import type { SubprojectConfirmedFinancial } from './subprojectAccomplishmentPersistence';
import { reconcileSubprojectFinancialRows } from './subprojectAccomplishmentPersistence';

const DB_NAME = '4kis-local-cache';
const DB_VERSION = 1;
export const LOCAL_CACHE_SCHEMA_VERSION = 4;

export const SCOPED_CACHE_TABLES = [
  'subprojects',
  'ipos',
  'activities',
  'marketingPartners',
  'officeReqs',
  'staffingReqs',
  'otherProgramExpenses',
  'financialObligations',
  'financialDisbursements',
  'referenceUacsList',
  'referenceParticularList',
  'refCommodities',
  'refLivestock',
  'refEquipment',
  'refInputs',
  'refInfrastructure',
  'refTrainings',
  'fundSources',
  'referenceActivities',
  'deadlines',
  'budgetCeilings',
  'gidaAreas',
  'elcacAreas',
  'activityMonitoringReports',
  'activityMonitoringActions',
  'budgetItemAdjustmentHistory',
] as const;

export type ScopedCacheTable = typeof SCOPED_CACHE_TABLES[number];

export interface CacheMeta {
  scopeKey: string;
  userId: string;
  savedAt: string;
  schemaVersion: number;
  rowCounts: Record<string, number>;
  status: 'complete';
}

interface CachedRecord {
  key: string;
  scopeKey: string;
  userId: string;
  tableName: ScopedCacheTable;
  recordId: string;
  value: any;
}

interface LocalCacheDb extends DBSchema {
  scope_meta: {
    key: string;
    value: CacheMeta;
    indexes: {
      userId: string;
      savedAt: string;
    };
  };
  records: {
    key: string;
    value: CachedRecord;
    indexes: {
      scopeKey: string;
      userId: string;
      tableName: ScopedCacheTable;
    };
  };
}

const isBrowserCacheAvailable = () =>
  typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';

let dbPromise: Promise<IDBPDatabase<LocalCacheDb>> | null = null;

const getDb = async () => {
  if (!isBrowserCacheAvailable()) return null;
  if (!dbPromise) {
    dbPromise = openDB<LocalCacheDb>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('scope_meta')) {
          const scopeMeta = db.createObjectStore('scope_meta', { keyPath: 'scopeKey' });
          scopeMeta.createIndex('userId', 'userId');
          scopeMeta.createIndex('savedAt', 'savedAt');
        }

        if (!db.objectStoreNames.contains('records')) {
          const records = db.createObjectStore('records', { keyPath: 'key' });
          records.createIndex('scopeKey', 'scopeKey');
          records.createIndex('userId', 'userId');
          records.createIndex('tableName', 'tableName');
        }
      },
    });
  }
  return dbPromise;
};

const getUserId = (scope: DataScope) => String(scope.requestedBy || 'anonymous');

const makeRecordKey = (scopeKey: string, tableName: ScopedCacheTable, recordId: string) =>
  `${scopeKey}::${tableName}::${recordId}`;

const getRecordId = (row: any, index: number) => {
  if (row?.id !== undefined && row?.id !== null) return String(row.id);
  if (row?.uid) return String(row.uid);
  return `row-${index}`;
};

const emptyScopedData = (): ScopedAppData => ({
  subprojects: [],
  ipos: [],
  activities: [],
  marketingPartners: [],
  officeReqs: [],
  staffingReqs: [],
  otherProgramExpenses: [],
  financialObligations: [],
  financialDisbursements: [],
  referenceUacsList: [],
  referenceParticularList: [],
  refCommodities: [],
  refLivestock: [],
  refEquipment: [],
  refInputs: [],
  refInfrastructure: [],
  refTrainings: [],
  fundSources: [],
  referenceActivities: [],
  deadlines: [],
  budgetCeilings: [],
  gidaAreas: [],
  elcacAreas: [],
  activityMonitoringReports: [],
  activityMonitoringActions: [],
  budgetItemAdjustmentHistory: [],
});

export const getScopeCacheMeta = async (scope: DataScope): Promise<CacheMeta | null> => {
  const db = await getDb();
  if (!db) return null;
  const scopeKey = getDataScopeKey(scope);
  const meta = await db.get('scope_meta', scopeKey);
  if (!meta || meta.schemaVersion !== LOCAL_CACHE_SCHEMA_VERSION) return null;
  return meta;
};

export const readScopedCache = async (scope: DataScope): Promise<ScopedAppData | null> => {
  const db = await getDb();
  if (!db) return null;
  const meta = await getScopeCacheMeta(scope);
  if (!meta) return null;

  const rows = await db.getAllFromIndex('records', 'scopeKey', meta.scopeKey);
  const next = emptyScopedData();
  rows.forEach(row => {
    (next[row.tableName] as any[]).push(row.value);
  });
  return next;
};

export const writeScopedCache = async (scope: DataScope, data: ScopedAppData): Promise<CacheMeta | null> => {
  const db = await getDb();
  if (!db) return null;

  const scopeKey = getDataScopeKey(scope);
  const userId = getUserId(scope);
  const savedAt = new Date().toISOString();
  const rowCounts: Record<string, number> = {};
  const tx = db.transaction(['scope_meta', 'records'], 'readwrite');

  const existing = await tx.objectStore('records').index('scopeKey').getAllKeys(scopeKey);
  await Promise.all(existing.map(key => tx.objectStore('records').delete(key)));

  for (const tableName of SCOPED_CACHE_TABLES) {
    const rows = ((data as any)[tableName] || []) as any[];
    rowCounts[tableName] = rows.length;
    rows.forEach((row, index) => {
      const recordId = getRecordId(row, index);
      tx.objectStore('records').put({
        key: makeRecordKey(scopeKey, tableName, recordId),
        scopeKey,
        userId,
        tableName,
        recordId,
        value: row,
      });
    });
  }

  const meta: CacheMeta = {
    scopeKey,
    userId,
    savedAt,
    schemaVersion: LOCAL_CACHE_SCHEMA_VERSION,
    rowCounts,
    status: 'complete',
  };
  tx.objectStore('scope_meta').put(meta);
  await tx.done;
  return meta;
};

export const updateCachedIpos = async (userId: string | number, ipos: IPO[]): Promise<void> => {
  if (!ipos.length) return;
  const db = await getDb();
  if (!db) return;
  const tx = db.transaction(['scope_meta', 'records'], 'readwrite');
  const rows = (await tx.objectStore('records').index('tableName').getAll('ipos')).filter(row => row.userId === String(userId));
  const confirmed = new Map(ipos.map(ipo => [Number(ipo.id), ipo]));
  const cachedIds = new Set(rows.map(row => Number(row.value.id)));
  let invalidate = ipos.some(ipo => !cachedIds.has(Number(ipo.id)));
  for (const row of rows) {
    const ipo = confirmed.get(Number(row.value.id));
    if (!ipo) continue;
    if (row.value.region !== ipo.region || row.value.workflow_status !== ipo.workflow_status) invalidate = true;
    else await tx.objectStore('records').put({ ...row, value: ipo });
  }
  // New or moved IPOs can change membership of cached geographic cohorts.
  if (invalidate) {
    for (const key of await tx.objectStore('scope_meta').index('userId').getAllKeys(String(userId))) {
      await tx.objectStore('scope_meta').delete(key);
    }
  }
  await tx.done;
};

export const updateCachedActivity = async (userId: string | number, activity: Activity): Promise<void> => {
  const db = await getDb();
  if (!db) return;
  const tx = db.transaction(['scope_meta', 'records'], 'readwrite');
  const rows = await tx.objectStore('records').index('tableName').getAll('activities');
  const scopeFields: (keyof Activity)[] = ['operatingUnit', 'fundingYear', 'fundType', 'tier', 'fundSourceUid', 'fundSource', 'workflow_status', 'type'];
  for (const row of rows) {
    if (row.userId !== String(userId) || Number(row.value.id) !== Number(activity.id)) continue;
    if (scopeFields.some(field => row.value[field] !== activity[field])) {
      // Invalidate an existing scope instead of inserting a record into a now-incompatible cohort.
      await tx.objectStore('scope_meta').delete(row.scopeKey);
    } else {
      await tx.objectStore('records').put({ ...row, value: activity });
    }
  }
  await tx.done;
};

export const updateCachedSubproject = async (userId: string | number, subproject: Subproject, confirmations: SubprojectConfirmedFinancial[] = []): Promise<void> => {
  const db = await getDb();
  if (!db) return;
  const tx = db.transaction(['scope_meta', 'records'], 'readwrite');
  const rows = await tx.objectStore('records').index('tableName').getAll('subprojects');
  const scopeFields: (keyof Subproject)[] = ['operatingUnit', 'fundingYear', 'fundType', 'tier', 'fundSourceUid', 'fundSource', 'workflow_status'];
  const affectedScopes = new Set<string>();
  for (const row of rows) {
    if (row.userId !== String(userId) || Number(row.value.id) !== Number(subproject.id)) continue;
    if (scopeFields.some(field => row.value[field] !== subproject[field])) await tx.objectStore('scope_meta').delete(row.scopeKey);
    else { await tx.objectStore('records').put({ ...row, value: subproject }); affectedScopes.add(row.scopeKey); }
  }
  for (const scopeKey of affectedScopes) {
    if (!confirmations.length) continue;
    const records = await tx.objectStore('records').index('scopeKey').getAll(scopeKey);
    const meta = await tx.objectStore('scope_meta').get(scopeKey);
    for (const [stage, tableName] of [['obligation', 'financialObligations'], ['disbursement', 'financialDisbursements']] as const) {
      if (!confirmations.some(change => change.stage === stage)) continue;
      const old = records.filter(row => row.tableName === tableName);
      const next = reconcileSubprojectFinancialRows(old.map(row => row.value), subproject.id, confirmations, stage);
      for (const row of old) await tx.objectStore('records').delete(row.key);
      for (const value of next) {
        const recordId = String(value.id);
        await tx.objectStore('records').put({ key: makeRecordKey(scopeKey, tableName, recordId), scopeKey, userId: String(userId), tableName, recordId, value });
      }
      if (meta) meta.rowCounts[tableName] = next.length;
    }
    if (meta) await tx.objectStore('scope_meta').put(meta);
  }
  await tx.done;
};

export const clearUserCache = async (userId: string | number): Promise<void> => {
  const db = await getDb();
  if (!db) return;
  const normalizedUserId = String(userId || 'anonymous');
  const tx = db.transaction(['scope_meta', 'records'], 'readwrite');
  const metaKeys = await tx.objectStore('scope_meta').index('userId').getAllKeys(normalizedUserId);
  const recordKeys = await tx.objectStore('records').index('userId').getAllKeys(normalizedUserId);
  await Promise.all([
    ...metaKeys.map(key => tx.objectStore('scope_meta').delete(key)),
    ...recordKeys.map(key => tx.objectStore('records').delete(key)),
  ]);
  await tx.done;
};

export async function updateCachedDcfVersion(userId: string | number, entityType: string, record: any, financial?: { obligations: any[]; disbursements: any[] }) {
  const names: Record<string, [ScopedCacheTable, string]> = {
    activities: ['activities', 'activity_expense'], subprojects: ['subprojects', 'subproject_detail'],
    office_requirements: ['officeReqs', 'office_requirement'], staffing_requirements: ['staffingReqs', 'staffing_expense'],
    other_program_expenses: ['otherProgramExpenses', 'other_program_expense'],
  };
  const identity = names[entityType];
  if (!identity || !record?.id) throw new Error('Invalid confirmed DCF cache identity.');
  const db = await getDb();
  if (!db) return;
  const tx = db.transaction(['scope_meta', 'records'], 'readwrite');
  const saved = await tx.objectStore('records').index('tableName').getAll(identity[0]);
  for (const cached of saved) {
    if (cached.userId !== String(userId) || Number(cached.value.id) !== Number(record.id)) continue;
    const scopeChanged = ['operatingUnit', 'fundingYear', 'fundYear', 'fundType', 'tier', 'fundSourceUid', 'fundSource', 'workflow_status', 'type'].some(key => cached.value[key] !== record[key]);
    if (scopeChanged) { await tx.objectStore('scope_meta').delete(cached.scopeKey); continue; }
    await tx.objectStore('records').put({ ...cached, value: record });
    if (!financial) continue;
    const all = await tx.objectStore('records').index('scopeKey').getAll(cached.scopeKey);
    const meta = await tx.objectStore('scope_meta').get(cached.scopeKey);
    for (const [tableName, entries] of [['financialObligations', financial.obligations], ['financialDisbursements', financial.disbursements]] as const) {
      const previous = all.filter(row => row.tableName === tableName);
      const touched = previous.filter(row => row.value.entity_type === identity[1] && Number(row.value.parent_id) === Number(record.id));
      for (const row of touched) await tx.objectStore('records').delete(row.key);
      const confirmed = entries.filter(row => row.entity_type === identity[1] && Number(row.parent_id) === Number(record.id));
      for (const value of confirmed) {
        const recordId = String(value.id);
        await tx.objectStore('records').put({ key: makeRecordKey(cached.scopeKey, tableName, recordId), scopeKey: cached.scopeKey, userId: String(userId), tableName, recordId, value });
      }
      if (meta) meta.rowCounts[tableName] = previous.length - touched.length + confirmed.length;
    }
    if (meta) await tx.objectStore('scope_meta').put(meta);
  }
  await tx.done;
}

export async function removeCachedActivities(userId: string | number, ids: number[]): Promise<void> {
  const deleted = new Set(ids.map(Number));
  if (!deleted.size) return;
  const db = await getDb();
  if (!db) return;
  const tx = db.transaction(['scope_meta', 'records'], 'readwrite');
  const records = await tx.objectStore('records').index('userId').getAll(String(userId));
  for (const cached of records) {
    const parent = cached.tableName === 'activities' && deleted.has(Number(cached.value.id));
    const financial = (cached.tableName === 'financialObligations' || cached.tableName === 'financialDisbursements')
      && cached.value.entity_type === 'activity_expense' && deleted.has(Number(cached.value.parent_id));
    if (!parent && !financial) continue;
    await tx.objectStore('records').delete(cached.key);
    // Other linked tables in this scope must be refreshed rather than replayed.
    await tx.objectStore('scope_meta').delete(cached.scopeKey);
  }
  await tx.done;
}

export const clearAllCache = async (): Promise<void> => {
  const db = await getDb();
  if (!db) return;
  const tx = db.transaction(['scope_meta', 'records'], 'readwrite');
  tx.objectStore('scope_meta').clear();
  tx.objectStore('records').clear();
  await tx.done;
};
