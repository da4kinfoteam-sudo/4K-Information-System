import React, { useId } from 'react';
import { objectTypes, type ObjectType } from '../../constants';
import { programUacsOptions, type ProgramUacsReferences, type ProgramUacsSelection } from '../../lib/programUacsSelection';
import { ReferenceCombobox } from '../ui/ReferenceCombobox';

export const ProgramUacsFields: React.FC<{
    references: ProgramUacsReferences;
    value: ProgramUacsSelection;
    onChange: (value: ProgramUacsSelection) => void;
}> = ({ references, value, onChange }) => {
    const objectTypeId = useId();
    const options = programUacsOptions(references, value);
    return <div className="program-form-grid program-uacs-fields">
        <div>
            <label className="form-label" htmlFor={objectTypeId}>Object Type</label>
                <select id={objectTypeId} className="form-control form-control--compact" value={value.objectType} onChange={event => {
                    const objectType = event.target.value as ObjectType;
                    if (objectType !== value.objectType) onChange({ objectType, expenseParticular: '', uacsCode: '' });
                }}>{objectTypes.map(type => <option key={type} value={type}>{type}</option>)}</select>
        </div>
        <ReferenceCombobox key={`particular:${value.objectType}`} label="Particular" value={value.expenseParticular}
            fallbackLabel={value.expenseParticular}
            options={Object.keys(references[value.objectType] || {}).sort((a, b) => a.localeCompare(b)).map(particular => ({ value: particular, label: particular }))}
            onChange={expenseParticular => {
                if (expenseParticular !== value.expenseParticular) onChange({ ...value, expenseParticular, uacsCode: '' });
            }} />
        <ReferenceCombobox key={`uacs:${value.objectType}:${value.expenseParticular}`} label="UACS Code"
            value={value.uacsCode ? JSON.stringify([value.objectType, value.expenseParticular, value.uacsCode]) : ''}
            fallbackLabel={value.uacsCode} options={options}
            onChange={selected => {
                if (!selected) { onChange({ ...value, uacsCode: '' }); return; }
                const option = options.find(option => option.value === selected);
                if (!option) return;
                const [objectType, expenseParticular, uacsCode] = JSON.parse(option.value);
                onChange({ objectType, expenseParticular, uacsCode });
            }} />
    </div>;
};
