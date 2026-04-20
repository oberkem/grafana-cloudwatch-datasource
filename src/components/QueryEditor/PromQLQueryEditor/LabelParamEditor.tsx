import { useEffect, useState } from 'react';

import { DataSourceApi, SelectableValue } from '@grafana/data';
import { QueryBuilderOperationParamEditorProps } from '@grafana/experimental';
import { getBackendSrv } from '@grafana/runtime';
import { Select } from '@grafana/ui';

async function fetchLabels(datasource: DataSourceApi): Promise<string[]> {
  const uid = (datasource as any).uid || (datasource as any).instanceSettings?.uid;
  if (!uid) { return []; }
  try {
    const json = await getBackendSrv().get(`/api/datasources/uid/${uid}/resources/api/v1/labels`);
    return (json?.data ?? []).filter((n: string) => n !== '__name__');
  } catch {
    return [];
  }
}

let cachedLabels: Array<SelectableValue<string>> | null = null;

export function LabelParamEditor({ value, index, onChange, datasource }: QueryBuilderOperationParamEditorProps) {
  const [options, setOptions] = useState<Array<SelectableValue<string>>>(cachedLabels || []);

  useEffect(() => {
    if (cachedLabels) { return; }
    fetchLabels(datasource).then((labels) => {
      const opts = labels.map((l) => ({ label: l, value: l }));
      cachedLabels = opts;
      setOptions(opts);
    });
  }, [datasource]);

  return (
    <Select
      value={value ? { label: String(value), value: String(value) } : null}
      options={options}
      allowCustomValue
      onChange={(v) => onChange(index, v.value ?? '')}
      onCreateOption={(v) => onChange(index, v)}
      placeholder="Select label"
      width={20}
      isClearable
    />
  );
}
