import { objectTypes, type ObjectType } from '../constants';
import { getUacsOptions } from './subprojectBudgetSchedules';

export type ProgramUacsReferences = Record<string, Record<string, Record<string, string>>>;
export interface ProgramUacsSelection {
    objectType: ObjectType;
    expenseParticular: string;
    uacsCode: string;
}

export const programUacsOptions = (references: ProgramUacsReferences, value: ProgramUacsSelection) =>
    getUacsOptions({ particularTypes: {}, uacsCodes: references }, value.objectType, value.expenseParticular);

// Office and Other Expenses store only the raw code; retain their existing lookup order.
export const resolveProgramUacsSelection = (code: string | null | undefined, references: ProgramUacsReferences): ProgramUacsSelection => {
    for (const objectType of objectTypes) {
        for (const [expenseParticular, codes] of Object.entries(references[objectType] || {})) {
            if (code && Object.prototype.hasOwnProperty.call(codes, code)) return { objectType, expenseParticular, uacsCode: code };
        }
    }
    return { objectType: 'MOOE', expenseParticular: '', uacsCode: code || '' };
};

export const sameProgramUacsSelection = (value: ProgramUacsSelection, original?: ProgramUacsSelection) => !!original &&
    value.objectType === original.objectType && (value.expenseParticular || '') === (original.expenseParticular || '') &&
    (value.uacsCode || '') === (original.uacsCode || '');

export const validateProgramUacsSelection = (references: ProgramUacsReferences, value: ProgramUacsSelection, original?: ProgramUacsSelection): string | null => {
    if (sameProgramUacsSelection(value, original)) return null;
    const codes = references[value.objectType]?.[value.expenseParticular];
    return value.uacsCode && codes && Object.prototype.hasOwnProperty.call(codes, value.uacsCode)
        ? null : 'Please select a valid Particular and UACS Code from the listed choices.';
};
