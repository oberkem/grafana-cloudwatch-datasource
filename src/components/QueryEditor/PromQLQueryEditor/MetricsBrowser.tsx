import { css } from '@emotion/css';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { DataSourceApi, GrafanaTheme2, SelectableValue } from '@grafana/data';
import { getBackendSrv } from '@grafana/runtime';
import { Button, Input, Label, Select, useStyles2 } from '@grafana/ui';

async function fetchPromResource(datasource: DataSourceApi | undefined, path: string): Promise<any> {
  if (!datasource) { return []; }
  const uid = (datasource as any).uid || (datasource as any).instanceSettings?.uid;
  if (!uid) { return []; }
  try {
    const json = await getBackendSrv().get(`/api/datasources/uid/${uid}/resources${path}`);
    return json?.data ?? [];
  } catch {
    return [];
  }
}

interface Props {
  datasource?: DataSourceApi;
  onInsert: (selector: string) => void;
  onClose: () => void;
}

export const MetricsBrowser = ({ datasource, onInsert, onClose }: Props) => {
  const styles = useStyles2(getStyles);
  const [metrics, setMetrics] = useState<string[]>([]);
  const [labels, setLabels] = useState<string[]>([]);
  const [selectedMetric, setSelectedMetric] = useState<string>('');
  const [selectedLabels, setSelectedLabels] = useState<Record<string, string>>({});
  const [labelValues, setLabelValues] = useState<Record<string, string[]>>({});
  const [metricSearch, setMetricSearch] = useState('');
  const [labelSearch, setLabelSearch] = useState('');

  useEffect(() => {
    fetchPromResource(datasource, '/api/v1/label/__name__/values').then((m: string[]) => setMetrics(m || []));
    fetchPromResource(datasource, '/api/v1/labels').then((l: string[]) => setLabels((l || []).filter((n) => n !== '__name__')));
  }, [datasource]);

  const loadValues = useCallback(async (label: string) => {
    if (labelValues[label]) { return; }
    const vals: string[] = await fetchPromResource(datasource, `/api/v1/label/${encodeURIComponent(label)}/values`);
    setLabelValues((prev) => ({ ...prev, [label]: vals || [] }));
  }, [datasource, labelValues]);

  const filteredMetrics = useMemo(() => {
    if (!metricSearch) { return metrics.slice(0, 100); }
    const lower = metricSearch.toLowerCase();
    return metrics.filter((m) => m.toLowerCase().includes(lower)).slice(0, 100);
  }, [metrics, metricSearch]);

  const filteredLabels = useMemo(() => {
    if (!labelSearch) { return labels; }
    const lower = labelSearch.toLowerCase();
    return labels.filter((l) => l.toLowerCase().includes(lower));
  }, [labels, labelSearch]);

  const buildSelector = useCallback(() => {
    const parts: string[] = [];
    for (const [k, v] of Object.entries(selectedLabels)) {
      if (v) {
        const needsQuote = !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(k);
        const name = needsQuote ? `"${k}"` : k;
        parts.push(`${name}="${v}"`);
      }
    }
    const labelStr = parts.length > 0 ? `{${parts.join(', ')}}` : '';
    return `${selectedMetric}${labelStr}`;
  }, [selectedMetric, selectedLabels]);

  const onClickUse = () => {
    const sel = buildSelector();
    if (sel) { onInsert(sel); }
  };

  return (
    <div className={styles.wrapper}>
      <div className={styles.header}>
        <span className={styles.title}>Metrics browser</span>
        <Button variant="secondary" size="sm" icon="times" onClick={onClose} fill="text" />
      </div>
      <div className={styles.body}>
        {/* Step 1: Metric */}
        <div className={styles.section}>
          <Label description="Select a metric to start building your query.">1. Select a metric</Label>
          <Input placeholder="Search metrics..." value={metricSearch} onChange={(e) => setMetricSearch(e.currentTarget.value)} />
          <div className={styles.list}>
            {filteredMetrics.map((m) => (
              <button key={m} className={`${styles.listItem} ${m === selectedMetric ? styles.listItemSelected : ''}`}
                onClick={() => setSelectedMetric(m)} type="button">{m}</button>
            ))}
          </div>
        </div>

        {/* Step 2: Labels */}
        <div className={styles.section}>
          <Label description="Select labels and values to narrow your query.">2. Select labels</Label>
          <Input placeholder="Search labels..." value={labelSearch} onChange={(e) => setLabelSearch(e.currentTarget.value)} />
          <div className={styles.labelGrid}>
            {filteredLabels.slice(0, 50).map((l) => (
              <div key={l} className={styles.labelRow}>
                <button type="button" className={styles.labelName} onClick={() => { loadValues(l); }}>
                  {l}
                </button>
                {labelValues[l] && (
                  <Select
                    value={selectedLabels[l] ? { label: selectedLabels[l], value: selectedLabels[l] } : null}
                    options={(labelValues[l] || []).map((v) => ({ label: v, value: v }))}
                    onChange={(v) => setSelectedLabels((prev) => ({ ...prev, [l]: v?.value || '' }))}
                    isClearable
                    placeholder="value"
                    width={20}
                    allowCustomValue
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Preview + actions */}
      <div className={styles.footer}>
        <code className={styles.preview}>{buildSelector() || 'No metric selected'}</code>
        <div className={styles.actions}>
          <Button variant="secondary" size="sm" onClick={onClose}>Close</Button>
          <Button variant="primary" size="sm" onClick={onClickUse} disabled={!selectedMetric}>Use query</Button>
          <Button variant="secondary" size="sm" onClick={() => {
            const sel = buildSelector();
            if (sel) { onInsert(`rate(${sel}[$__rate_interval])`); }
          }} disabled={!selectedMetric}>Use as rate query</Button>
        </div>
      </div>
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  wrapper: css({ border: `1px solid ${theme.colors.border.medium}`, borderRadius: theme.shape.radius.default, background: theme.colors.background.primary, marginBottom: theme.spacing(1) }),
  header: css({ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: `${theme.spacing(1)} ${theme.spacing(1.5)}`, borderBottom: `1px solid ${theme.colors.border.weak}` }),
  title: css({ fontWeight: theme.typography.fontWeightMedium, fontSize: theme.typography.size.md }),
  body: css({ display: 'flex', gap: theme.spacing(2), padding: theme.spacing(1.5), maxHeight: '400px', overflow: 'auto' }),
  section: css({ flex: 1, display: 'flex', flexDirection: 'column', gap: theme.spacing(0.5) }),
  list: css({ maxHeight: '250px', overflow: 'auto', border: `1px solid ${theme.colors.border.weak}`, borderRadius: theme.shape.radius.default }),
  listItem: css({ display: 'block', width: '100%', textAlign: 'left', padding: `2px ${theme.spacing(1)}`, border: 'none', background: 'none', cursor: 'pointer', fontSize: theme.typography.size.sm, fontFamily: theme.typography.fontFamilyMonospace, '&:hover': { background: theme.colors.action.hover } }),
  listItemSelected: css({ background: theme.colors.action.selected, fontWeight: theme.typography.fontWeightMedium }),
  labelGrid: css({ maxHeight: '250px', overflow: 'auto', display: 'flex', flexDirection: 'column', gap: theme.spacing(0.5) }),
  labelRow: css({ display: 'flex', alignItems: 'center', gap: theme.spacing(1) }),
  labelName: css({ border: 'none', background: 'none', cursor: 'pointer', fontFamily: theme.typography.fontFamilyMonospace, fontSize: theme.typography.size.sm, color: theme.colors.text.secondary, '&:hover': { color: theme.colors.text.primary } }),
  footer: css({ padding: theme.spacing(1.5), borderTop: `1px solid ${theme.colors.border.weak}`, display: 'flex', flexDirection: 'column', gap: theme.spacing(1) }),
  preview: css({ display: 'block', padding: theme.spacing(0.5), background: theme.colors.background.secondary, borderRadius: theme.shape.radius.default, fontFamily: theme.typography.fontFamilyMonospace, fontSize: theme.typography.size.sm, wordBreak: 'break-all' }),
  actions: css({ display: 'flex', gap: theme.spacing(1) }),
});
